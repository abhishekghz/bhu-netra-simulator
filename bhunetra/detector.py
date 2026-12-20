"""Hidden-target detection on outside data, with your own trained model.

Pipeline
--------
1. ``rasterize``: a LiDAR point cloud becomes image channels on a regular grid
   (height above ground, surface height, point density, share of returns under the crown).
   An image or radar chip (``data.read_raster``) is used as it is.
2. ``Detector``: slides a window over the channels and asks the model for a score per
   window (a classifier) or per pixel (a heat map). The model can be
   ONNX (``.onnx``, needs onnxruntime), TorchScript (``.pt``/``.pth``, needs torch),
   Keras (``.keras``/``.h5``, needs tensorflow), a Python file with ``predict(x)``,
   or ``baseline`` (no model: groups of points shaped like a vehicle).
   How the model wants its input is written in a small JSON file next to it
   (``model.json``, see ``ModelSpec``), so no code has to change for a new model.
3. ``evaluate``: matches detections with the known targets -> chance of finding a target
   (P_d), false alarms per km^2, and the curve of both against the threshold.

P_d from step 3 is what one look of the sensor achieves; ``mission.scenario(pd=...)`` then
gives looks, revisit and time to find for a constellation, and how many satellites it needs.
"""
from __future__ import annotations

import importlib.util
import json
import math
from dataclasses import asdict, dataclass, field
from pathlib import Path

import numpy as np
from scipy import ndimage

CHANNELS = ("hag", "dsm", "density", "under")


# ------------------------------------------------------------------ raster from points

def ground_grid(P, x0, y0, nx, ny, cell=2.0, radius=4, slope=0.1, tol=0.25):
    """Ground height on a coarse grid: lowest return per cell, cells standing above their
    neighbours by more than the slope allows are dropped, and gaps take the nearest ground."""
    ci = np.clip(((P["x"] - x0) // cell).astype(int), 0, nx - 1)
    cj = np.clip(((P["y"] - y0) // cell).astype(int), 0, ny - 1)
    mn = np.full((ny, nx), np.inf)
    np.minimum.at(mn, (cj, ci), P["z"])
    lim = np.full_like(mn, np.inf)
    pad = np.pad(mn, radius, constant_values=np.inf)
    for b in range(-radius, radius + 1):
        for a in range(-radius, radius + 1):
            if a or b:
                lim = np.minimum(lim, pad[radius + b:radius + b + ny, radius + a:radius + a + nx] + slope * cell * math.hypot(a, b))
    ok = np.isfinite(mn) & (mn <= lim + tol)
    if not ok.any():
        raise ValueError("no ground found in the point cloud")
    _, (jj, ii) = ndimage.distance_transform_edt(~ok, return_indices=True)
    return ndimage.uniform_filter(mn[jj, ii], 3, mode="nearest")


def rasterize(P, cell=0.5, ground_cell=2.0):
    """Channels on a grid of ``cell`` m: hag (highest point under 4 m above ground, the
    layer where vehicles and tents sit), dsm (highest point above ground), density
    (returns per m^2), under (share of returns between 0.25 and 4 m).
    Returns (stack [channels, rows, cols], dict with x0, y0, cell)."""
    x0, y0 = math.floor(P["x"].min()), math.floor(P["y"].min())
    w, h = P["x"].max() - x0, P["y"].max() - y0
    gx, gy = max(1, math.ceil(w / ground_cell + 1e-9)), max(1, math.ceil(h / ground_cell + 1e-9))
    gz = ground_grid(P, x0, y0, gx, gy, ground_cell)
    hag = P["z"] - gz[np.clip(((P["y"] - y0) // ground_cell).astype(int), 0, gy - 1),
                      np.clip(((P["x"] - x0) // ground_cell).astype(int), 0, gx - 1)]
    nx, ny = max(1, math.ceil(w / cell + 1e-9)), max(1, math.ceil(h / cell + 1e-9))
    ci = np.clip(((P["x"] - x0) // cell).astype(int), 0, nx - 1)
    cj = np.clip(((P["y"] - y0) // cell).astype(int), 0, ny - 1)
    low = (hag > 0.25) & (hag < 4.0)
    H = np.zeros((ny, nx))
    np.maximum.at(H, (cj[low], ci[low]), hag[low])
    D = np.zeros((ny, nx))
    np.maximum.at(D, (cj, ci), np.maximum(hag, 0))
    n = np.zeros((ny, nx))
    np.add.at(n, (cj, ci), 1)
    u = np.zeros((ny, nx))
    np.add.at(u, (cj[low], ci[low]), 1)
    stack = np.stack([H, D, n / cell**2, np.divide(u, n, out=np.zeros_like(u), where=n > 0)])
    return stack, dict(x0=x0, y0=y0, cell=cell, hag=hag)


# ------------------------------------------------------------------ model

@dataclass
class ModelSpec:
    """How a model wants its input. Saved as JSON next to the model file (``<model>.json``).

    channels   names from CHANNELS for point clouds, or "bands" for an image (all bands)
    cell       grid size in m (point clouds) or pixel size in m (images)
    chip       window size in pixels; stride: step between windows
    layout     "NCHW" (PyTorch, ONNX from PyTorch) or "NHWC" (Keras)
    scale, offset  per channel: x' = (x - offset) * scale
    output     "score" (one number per window), "logits2" (two classes, softmax, take
               class_index), or "heatmap" (one map the size of the window)
    threshold  score above which a window is a detection; min_gap: m between two detections
    """
    channels: list = field(default_factory=lambda: ["hag"])
    cell: float = 0.5
    chip: int = 16
    stride: int = 4
    layout: str = "NCHW"
    scale: list = field(default_factory=list)
    offset: list = field(default_factory=list)
    output: str = "score"
    class_index: int = 1
    threshold: float = 0.5
    min_gap: float = 4.0
    batch: int = 256

    @classmethod
    def load(cls, path):
        d = json.loads(Path(path).read_text())
        return cls(**{k: v for k, v in d.items() if k in cls.__dataclass_fields__})

    def save(self, path):
        Path(path).write_text(json.dumps(asdict(self), indent=2))


class Detector:
    """A trained model (or the built-in baseline) with its input spec."""

    def __init__(self, run, spec: ModelSpec, name="model"):
        self.run, self.spec, self.name = run, spec, name

    @classmethod
    def load(cls, path, spec=None):
        """``path``: .onnx, .pt/.pth (TorchScript), .keras/.h5, .py with predict(x), or "baseline"."""
        if str(path) == "baseline":
            return cls(None, spec or ModelSpec(threshold=0.3), "baseline")
        path = Path(path)
        if spec is None:
            side = path.with_suffix(".json")
            spec = ModelSpec.load(side) if side.exists() else ModelSpec()
        ext = path.suffix.lower()
        if ext == ".onnx":
            import onnxruntime as ort
            sess = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
            name = sess.get_inputs()[0].name
            run = lambda x: sess.run(None, {name: x.astype(np.float32)})[0]
        elif ext in (".pt", ".pth"):
            import torch
            net = torch.jit.load(str(path), map_location="cpu").eval()

            def run(x):
                with torch.no_grad():
                    return net(torch.from_numpy(x.astype(np.float32))).numpy()
        elif ext in (".keras", ".h5"):
            import tensorflow as tf
            net = tf.keras.models.load_model(path, compile=False)
            run = lambda x: np.asarray(net.predict(x.astype(np.float32), verbose=0))
        elif ext == ".py":
            mod_spec = importlib.util.spec_from_file_location(path.stem, path)
            mod = importlib.util.module_from_spec(mod_spec)
            mod_spec.loader.exec_module(mod)
            run = mod.predict
        else:
            raise ValueError(f"unknown model type: {path.name}")
        return cls(run, spec, path.name)

    # -------------------------------------------------------------- scoring
    def _prepare(self, stack):
        s = self.spec
        x = stack.astype(np.float32)
        for k in range(x.shape[0]):
            if k < len(s.offset):
                x[k] -= s.offset[k]
            if k < len(s.scale):
                x[k] *= s.scale[k]
        return x

    def score_map(self, stack):
        """Score for every window position: returns (scores [rows, cols], centre offsets)."""
        s = self.spec
        x = self._prepare(stack)
        C, H, W = x.shape
        if H < s.chip or W < s.chip:
            x = np.pad(x, ((0, 0), (0, max(0, s.chip - H)), (0, max(0, s.chip - W))))
            C, H, W = x.shape
        js = list(range(0, H - s.chip + 1, s.stride))
        is_ = list(range(0, W - s.chip + 1, s.stride))
        out = np.zeros((len(js), len(is_)), np.float32)
        heat = np.zeros((H, W), np.float32) if s.output == "heatmap" else None
        pos = [(a, b) for a in range(len(js)) for b in range(len(is_))]
        for k in range(0, len(pos), s.batch):
            part = pos[k:k + s.batch]
            chips = np.stack([x[:, js[a]:js[a] + s.chip, is_[b]:is_[b] + s.chip] for a, b in part])
            if s.layout.upper() == "NHWC":
                chips = chips.transpose(0, 2, 3, 1)
            y = np.asarray(self.run(chips), np.float32)
            if s.output == "heatmap":
                y = y.reshape(len(part), s.chip, s.chip)
                for (a, b), m in zip(part, y):
                    sl = (slice(js[a], js[a] + s.chip), slice(is_[b], is_[b] + s.chip))
                    heat[sl] = np.maximum(heat[sl], m)
                continue
            if s.output == "logits2":
                y = y.reshape(len(part), -1)
                e = np.exp(y - y.max(1, keepdims=True))
                y = e[:, s.class_index] / e.sum(1)
            for (a, b), v in zip(part, y.reshape(len(part), -1)[:, 0] if s.output != "logits2" else y):
                out[a, b] = v
        if heat is not None:
            return heat, (0, 0, 1)
        return out, (s.chip / 2, s.chip / 2, s.stride)

    def detect(self, P=None, stack=None, info=None):
        """Detections (list of dicts x, y, score) on a point cloud ``P`` or on a ready
        ``stack`` of channels [channels, rows, cols] with ``info`` = dict(x0, y0, cell)."""
        if self.name == "baseline":
            return baseline_detect(P, self.spec)
        s = self.spec
        if stack is None:
            full, info = rasterize(P, s.cell)
            names = s.channels if s.channels != ["bands"] else list(CHANNELS)
            stack = full[[CHANNELS.index(c) for c in names]]
        if stack.ndim == 2:
            stack = stack[None]
        info = info or dict(x0=0.0, y0=0.0, cell=s.cell)
        sc, (oy, ox, step) = self.score_map(stack)
        return peaks(sc, s.threshold, max(1, int(round(s.min_gap / (s.cell * step)))),
                     lambda j, i: (info["x0"] + (i * step + ox) * info["cell"], info["y0"] + (j * step + oy) * info["cell"]))


def peaks(score, threshold, gap, to_xy):
    """Local maxima above ``threshold``; the best first, then any other at least ``gap``
    cells from every one kept (flat tops give one detection, not several)."""
    mx = ndimage.maximum_filter(score, size=2 * gap + 1, mode="constant", cval=-np.inf)
    jj, ii = np.nonzero((score >= mx) & (score > threshold))
    order = np.argsort(-score[jj, ii], kind="stable")
    kept, out = [], []
    for k in order:
        if any((jj[k] - a) ** 2 + (ii[k] - b) ** 2 < gap**2 for a, b in kept):
            continue
        kept.append((jj[k], ii[k]))
        x, y = to_xy(jj[k], ii[k])
        out.append(dict(x=float(x), y=float(y), score=float(score[jj[k], ii[k]])))
    return out


def baseline_detect(P, spec):
    """No trained model: groups of low points (0.25 to 4 m above ground) scored by how much
    they look like a vehicle (about 5 x 2.2 m, 1 to 3.5 m tall)."""
    from . import drone as Dr
    stack, info = rasterize(P, 0.5)
    hag = info["hag"]
    Q = dict(x=P["x"] - info["x0"], y=P["y"] - info["y0"], z=P["z"])
    W = max(Q["x"].max(), Q["y"].max()) + 1e-6
    out = []
    for g in Dr.find_objects(Q, hag, W):
        s = math.exp(-((g["len"] - 5) / 2.0) ** 2) * math.exp(-((g["wid"] - 2.2) / 1.0) ** 2) * (1.0 if 1.0 <= g["top"] <= 3.5 else 0.2)
        if s > spec.threshold:
            out.append(dict(x=g["x"] + info["x0"], y=g["y"] + info["y0"], score=s))
    return sorted(out, key=lambda d: -d["score"])


# ------------------------------------------------------------------ scoring against truth

def evaluate(dets, truth, area_m2, radius=3.0, threshold=None):
    """Matches detections (best score first) with targets within ``radius`` m.

    Returns P_d (share of targets found), false alarms per km^2, precision, the counts, and
    the curve of P_d and false alarms over thresholds (the ROC of this data)."""
    tx, ty = np.asarray(truth["x"], float), np.asarray(truth["y"], float)
    d = sorted(dets, key=lambda e: -e["score"])
    used = np.zeros(len(tx), bool)
    hit = []
    for e in d:
        k = -1
        if len(tx):
            dist = np.hypot(tx - e["x"], ty - e["y"])
            dist[used] = np.inf
            k = int(np.argmin(dist))
            if dist[k] > radius:
                k = -1
        if k >= 0:
            used[k] = True
        hit.append(k >= 0)
    hit = np.array(hit, bool)
    scores = np.array([e["score"] for e in d])
    km2 = area_m2 / 1e6
    curve = [dict(threshold=None, pd=0.0, far_per_km2=0.0)]  # nothing kept
    for thr in np.unique(scores)[::-1]:
        keep = scores >= thr
        curve.append(dict(threshold=float(thr), pd=float(hit[keep].sum() / max(1, len(tx))),
                          far_per_km2=float((~hit[keep]).sum() / km2)))
    keep = scores >= (threshold if threshold is not None else -np.inf)
    tp, fp = int(hit[keep].sum()), int((~hit[keep]).sum())
    return dict(targets=len(tx), detections=int(keep.sum()), tp=tp, fp=fp, fn=len(tx) - tp,
                pd=tp / max(1, len(tx)), far_per_km2=fp / km2, precision=tp / max(1, tp + fp),
                area_km2=km2, roc=curve)
