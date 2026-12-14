"""Module E: hidden-target detection from spaceborne LiDAR (RQ3).

Question: what is the smallest object under tree canopy (or under a
camouflage net) that the 3D data can reveal, for a given footprint size and
point spacing, and how well can a detector or a trained classifier find it?

Scene model (one square tile, heights relative to the pre-event bare-earth DEM)
-----------------------------------------------------------------------------
* Ground: a plane. Its height in the reference DEM is off by a per-shot bias
  b ~ N(0, prior_dem_error_m) (the DEM accuracy from RQ2 feeds in here).
* Canopy: a fraction ``canopy_cover`` of the light is stopped in the crowns,
  between ``crown_base_m`` and ``canopy_height_m``.
* Understory: of the light that gets below the crowns, a fraction
  u_i = understory_fraction * G_i (G_i ~ Gamma(shape, 1/shape), so it varies
  from shot to shot) hits shrubs and trunks, spread evenly up to
  ``understory_height_m``. This is the clutter a detector must beat.
* Target: a box ``length x width x height`` sitting on the ground, at a random
  place in the tile. Camouflage paint changes its reflectance
  (``reflectance_ratio``); a net does not change its shape.

Sensor model (one shot)
-----------------------
* Gaussian footprint: 1/e^2 diameter D, i.e. sigma = D / 4. The fraction of the
  energy that lands on an axis-aligned box is a product of two normal-CDF
  differences (exact for a Gaussian beam).
* Mean detected signal photo-electrons on open ground: ``photons_per_shot``.
  Each photon's height has 1-sigma noise ``range_noise_m``; ground photons
  also spread by roughness and by slope across the footprint.
* Background and dark counts: ``noise_rate_hz`` spread evenly in time.
* Counted: photons whose height above the reference lies in the detection band
  [band_low_m, crown_base_m - band_top_gap_m]. The count is Poisson.

Detectors
---------
* CFAR detector: shots are binned into cells; each cell's excess count over
  the clutter expected from the model gives a z-score; the tile statistic is the
  largest z. The threshold is set from target-free tiles to give the chosen
  false-alarm probability per tile (as a real constant-false-alarm-rate
  detector is calibrated). A detection counts only if the flagged cell is
  near the target.
* AI classifier: logistic regression on four point-cloud features of the
  tile, trained on simulated tiles and tested on new ones. It stands in for
  the CNN of the DSJ 2026 work, which needs real data to train.

Everything is a stated assumption and a parameter. The browser version
(``simulator/web/core.js``) implements the same model.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field, replace

import numpy as np

from .constants import C_LIGHT


# ------------------------------------------------------------------ inputs

@dataclass(frozen=True)
class HiddenScene:
    tile_m: float = 60.0
    canopy_cover: float = 0.7
    canopy_height_m: float = 15.0
    crown_base_m: float = 6.0
    understory_fraction: float = 0.1
    understory_height_m: float = 2.0
    clutter_shape: float = 4.0          # Gamma shape of shot-to-shot understory variation
    ground_roughness_m: float = 0.15
    slope_deg: float = 0.0
    prior_dem_error_m: float = 0.15     # 1-sigma error of the pre-event DEM


@dataclass(frozen=True)
class HiddenTarget:
    length_m: float = 6.0
    width_m: float = 2.5
    height_m: float = 2.5
    reflectance_ratio: float = 1.0      # target / ground reflectance at the laser wavelength


@dataclass(frozen=True)
class Sampling:
    footprint_m: float = 10.0           # 1/e^2 diameter
    spacing_m: float = 10.0             # shot spacing, both directions
    passes: int = 1                     # independent passes, each with a random grid offset
    photons_per_shot: float = 1500.0    # mean detected signal photo-electrons, open ground
    range_noise_m: float = 0.3          # per-photon height noise, 1 sigma
    noise_rate_hz: float = 1e3          # background + dark count rate
    band_low_m: float = 1.0
    band_top_gap_m: float = 0.5
    cell_m: float | None = None         # detection cell; None = max(footprint, spacing, 2 m)


# ------------------------------------------------------------------ helpers

def erf(x):
    """Abramowitz & Stegun 7.1.26 (|error| < 1.5e-7); same formula as the web version."""
    x = np.asarray(x, dtype=float)
    s = np.sign(x)
    a = np.abs(x)
    t = 1 / (1 + 0.3275911 * a)
    y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t
             + 0.254829592) * t * np.exp(-a * a)
    return s * y


def norm_cdf(x):
    return 0.5 * (1 + erf(np.asarray(x) / math.sqrt(2)))


def _uniform_in_band(a, b, lo, hi):
    """Fraction of U[a, b] (arrays allowed) lying in [lo, hi]."""
    return np.clip(np.minimum(b, hi) - np.maximum(a, lo), 0, None) / np.maximum(b - a, 1e-12)


def band(scene: HiddenScene, s: Sampling):
    return s.band_low_m, scene.crown_base_m - s.band_top_gap_m


def cell_size(s: Sampling) -> float:
    return s.cell_m if s.cell_m else max(s.footprint_m, s.spacing_m, 2.0)


def shot_positions(scene: HiddenScene, s: Sampling, rng) -> np.ndarray:
    """(n, 2) shot centres: one regular grid per pass, each with a random offset."""
    pts = []
    for _ in range(s.passes):
        ox, oy = rng.uniform(0, s.spacing_m, 2)
        xs = np.arange(ox, scene.tile_m, s.spacing_m)
        ys = np.arange(oy, scene.tile_m, s.spacing_m)
        gx, gy = np.meshgrid(xs, ys)
        pts.append(np.column_stack([gx.ravel(), gy.ravel()]))
    return np.vstack(pts) if pts else np.empty((0, 2))


def target_fraction(xy: np.ndarray, centre, target: HiddenTarget, footprint_m: float) -> np.ndarray:
    """Fraction of each Gaussian footprint's energy that lands on the target box."""
    sig = footprint_m / 4
    x0, x1 = centre[0] - target.length_m / 2, centre[0] + target.length_m / 2
    y0, y1 = centre[1] - target.width_m / 2, centre[1] + target.width_m / 2
    fx = norm_cdf((x1 - xy[:, 0]) / sig) - norm_cdf((x0 - xy[:, 0]) / sig)
    fy = norm_cdf((y1 - xy[:, 1]) / sig) - norm_cdf((y0 - xy[:, 1]) / sig)
    return fx * fy


def expected_band_counts(scene: HiddenScene, s: Sampling, f_target, *, understory=None,
                         bias=None, target: HiddenTarget | None = None) -> np.ndarray:
    """Mean number of counts in the detection band for each shot.

    ``f_target``: fraction of the footprint on the target (0 for no target).
    ``understory``: per-shot understory fraction (default: the scene mean).
    ``bias``: per-shot ground-minus-reference error (default 0).
    """
    f_target = np.asarray(f_target, dtype=float)
    n = f_target.shape
    u = np.full(n, scene.understory_fraction) if understory is None else understory
    b = np.zeros(n) if bias is None else bias
    lo, hi = band(scene, s)
    big_n = s.photons_per_shot
    c = scene.canopy_cover
    sig_r = s.range_noise_m
    slope_spread = s.footprint_m / 4 * math.tan(math.radians(scene.slope_deg))
    sig_g = math.sqrt(scene.ground_roughness_m**2 + sig_r**2 + slope_spread**2)
    p_crown = _uniform_in_band(scene.crown_base_m + b, scene.canopy_height_m + b, lo, hi)
    p_under = _uniform_in_band(b, scene.understory_height_m + b, lo, hi)
    p_ground = norm_cdf((hi - b) / sig_g) - norm_cdf((lo - b) / sig_g)
    if target is not None:
        ht = target.height_m + b
        p_target = norm_cdf((hi - ht) / sig_r) - norm_cdf((lo - ht) / sig_r)
        rr = target.reflectance_ratio
    else:
        p_target, rr = 0.0, 1.0
    below = big_n * (1 - c)
    mu = (big_n * c * p_crown
          + below * (u * p_under + (1 - u) * (f_target * rr * p_target + (1 - f_target) * p_ground)))
    noise = s.noise_rate_hz * 2 * (hi - lo) / C_LIGHT
    return mu + noise


def clutter_sd(scene: HiddenScene, s: Sampling) -> float:
    """Shot-to-shot standard deviation of the band count caused by uneven understory."""
    if not np.isfinite(scene.clutter_shape):
        return 0.0
    lo, hi = band(scene, s)
    slope_spread = s.footprint_m / 4 * math.tan(math.radians(scene.slope_deg))
    sig_g = math.sqrt(scene.ground_roughness_m**2 + s.range_noise_m**2 + slope_spread**2)
    p_under = float(_uniform_in_band(0.0, scene.understory_height_m, lo, hi))
    p_ground = float(norm_cdf(hi / sig_g) - norm_cdf(lo / sig_g))
    swing = s.photons_per_shot * (1 - scene.canopy_cover) * scene.understory_fraction * (p_under - p_ground)
    return abs(swing) / math.sqrt(scene.clutter_shape)


# ------------------------------------------------------------------ one tile

@dataclass
class Tile:
    xy: np.ndarray            # shot centres
    counts: np.ndarray        # counts in the detection band per shot
    expected: np.ndarray      # clutter-only expectation per shot (detector's model)
    variance: np.ndarray      # clutter-only variance per shot (Poisson + uneven understory)
    centre: tuple | None      # target centre, or None
    cell_m: float
    stats: dict = field(default_factory=dict)


def simulate_tile(scene: HiddenScene, s: Sampling, target: HiddenTarget | None, rng) -> Tile:
    xy = shot_positions(scene, s, rng)
    n = len(xy)
    if target is not None:
        half = max(target.length_m, target.width_m) / 2
        lo_c, hi_c = min(half, scene.tile_m / 2), max(scene.tile_m - half, scene.tile_m / 2)
        centre = tuple(rng.uniform(lo_c, hi_c, 2))
        f = target_fraction(xy, centre, target, s.footprint_m)
    else:
        centre, f = None, np.zeros(n)
    k = scene.clutter_shape
    u = np.minimum(1.0, scene.understory_fraction * rng.gamma(k, 1 / k, n)) if np.isfinite(k) else None
    bias = rng.normal(0, scene.prior_dem_error_m, n) if scene.prior_dem_error_m > 0 else None
    mu = expected_band_counts(scene, s, f, understory=u, bias=bias, target=target)
    counts = rng.poisson(mu)
    expected = expected_band_counts(scene, s, np.zeros(n))
    variance = expected + clutter_sd(scene, s) ** 2
    tile = Tile(xy, counts, expected, variance, centre, cell_size(s))
    tile.stats = tile_statistics(scene, tile)
    return tile


def tile_statistics(scene: HiddenScene, tile: Tile) -> dict:
    """Cell z-scores and the four classifier features."""
    nc = max(1, int(scene.tile_m // tile.cell_m))
    cm = scene.tile_m / nc
    ix = np.clip((tile.xy[:, 0] // cm).astype(int), 0, nc - 1)
    iy = np.clip((tile.xy[:, 1] // cm).astype(int), 0, nc - 1)
    idx = iy * nc + ix
    k_cell = np.bincount(idx, weights=tile.counts, minlength=nc * nc)
    m_cell = np.bincount(idx, weights=tile.expected, minlength=nc * nc)
    v_cell = np.bincount(idx, weights=tile.variance, minlength=nc * nc)
    used = m_cell > 0
    z = np.full(nc * nc, -np.inf)
    z[used] = (k_cell[used] - m_cell[used]) / np.sqrt(v_cell[used] + 1.0)
    order = np.argsort(z)[::-1]
    best = int(order[0])
    second = z[order[1]] if nc * nc > 1 and np.isfinite(z[order[1]]) else 0.0
    zt = z[used]
    total = (k_cell.sum() - m_cell.sum()) / math.sqrt(v_cell.sum() + 1.0)
    return {
        "z_max": float(z[best]),
        "z_second": float(second),
        "n_hot": float((zt > 3).sum()),
        "z_total": float(total),
        "best_cell_centre": ((best % nc + 0.5) * cm, (best // nc + 0.5) * cm),
        "cell_m": cm,
    }


def features(tile: Tile) -> np.ndarray:
    st = tile.stats
    return np.array([st["z_max"], st["z_second"], st["n_hot"], st["z_total"]])


def located(tile: Tile, target: HiddenTarget, s: Sampling) -> bool:
    """Is the strongest cell close enough to the target to count as finding it?"""
    if tile.centre is None:
        return False
    cx, cy = tile.stats["best_cell_centre"]
    d = math.hypot(cx - tile.centre[0], cy - tile.centre[1])
    return d <= (tile.stats["cell_m"] / math.sqrt(2) + s.footprint_m / 2
                 + math.hypot(target.length_m, target.width_m) / 2)


# ------------------------------------------------------------------ detection studies

def cfar_threshold(scene: HiddenScene, s: Sampling, p_fa: float, *, n_tiles: int | None = None,
                   rng=None) -> float:
    """z threshold giving false-alarm probability ``p_fa`` per target-free tile."""
    rng = rng or np.random.default_rng(1)
    n_tiles = n_tiles or int(max(400, 20 / p_fa))
    zs = np.array([simulate_tile(scene, s, None, rng).stats["z_max"] for _ in range(n_tiles)])
    return float(np.quantile(zs, 1 - p_fa))


def detection_probability(scene: HiddenScene, s: Sampling, target: HiddenTarget, threshold: float,
                          *, n_tiles: int = 200, rng=None) -> float:
    """Fraction of tiles where the target is flagged in the right place."""
    rng = rng or np.random.default_rng(2)
    hits = 0
    for _ in range(n_tiles):
        t = simulate_tile(scene, s, target, rng)
        hits += t.stats["z_max"] > threshold and located(t, target, s)
    return hits / n_tiles


DEFAULT_SIZES = (0.5, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30)


def smallest_detectable(scene: HiddenScene, s: Sampling, *, height_m: float = 2.5,
                        reflectance_ratio: float = 1.0, p_fa: float = 0.01, p_d: float = 0.9,
                        sizes=DEFAULT_SIZES, n_tiles: int = 200, seed: int = 1):
    """Smallest square target side [m] detected with probability >= p_d.

    Returns (side or None, threshold, {side: Pd}) using a bisection over ``sizes``
    (Pd rises with size).
    """
    rng = np.random.default_rng(seed)
    thr = cfar_threshold(scene, s, p_fa, rng=rng)
    sizes = [x for x in sizes if x <= scene.tile_m / 2]
    pd = {}

    def ok(i):
        side = sizes[i]
        if side not in pd:
            tgt = HiddenTarget(side, side, height_m, reflectance_ratio)
            pd[side] = detection_probability(scene, s, tgt, thr, n_tiles=n_tiles, rng=rng)
        return pd[side] >= p_d

    lo, hi = 0, len(sizes) - 1
    if not ok(hi):
        return None, thr, pd
    while lo < hi:
        mid = (lo + hi) // 2
        if ok(mid):
            hi = mid
        else:
            lo = mid + 1
    return sizes[lo], thr, pd


# ------------------------------------------------------------------ AI classifier

def _sigmoid(x):
    return 1 / (1 + np.exp(-np.clip(x, -40, 40)))


def train_logistic(x: np.ndarray, y: np.ndarray, *, iters: int = 800, lr: float = 0.5, l2: float = 1e-3):
    """Logistic regression by gradient descent on standardised features."""
    mean, std = x.mean(0), x.std(0) + 1e-9
    xs = (x - mean) / std
    w = np.zeros(x.shape[1])
    b = 0.0
    for _ in range(iters):
        p = _sigmoid(xs @ w + b)
        g = p - y
        w -= lr * (xs.T @ g / len(y) + l2 * w)
        b -= lr * g.mean()
    return {"w": w, "b": b, "mean": mean, "std": std}


def predict_logistic(model, x):
    return _sigmoid(((x - model["mean"]) / model["std"]) @ model["w"] + model["b"])


def scores(y_true, y_pred) -> dict:
    y_true = np.asarray(y_true, bool)
    y_pred = np.asarray(y_pred, bool)
    tp = int((y_true & y_pred).sum())
    tn = int((~y_true & ~y_pred).sum())
    fp = int((~y_true & y_pred).sum())
    fn = int((y_true & ~y_pred).sum())
    prec = tp / (tp + fp) if tp + fp else 0.0
    rec = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * prec * rec / (prec + rec) if prec + rec else 0.0
    return {"accuracy": (tp + tn) / len(y_true), "precision": prec, "recall": rec, "f1": f1,
            "tp": tp, "tn": tn, "fp": fp, "fn": fn}


def classifier_study(scene: HiddenScene, s: Sampling, target: HiddenTarget, *, p_fa: float = 0.01,
                     n_train: int = 400, n_test: int = 400, seed: int = 5) -> dict:
    """Train the classifier and compare it with the CFAR detector on the same test tiles.

    Half the tiles hold a target. A detection by either method counts as
    correct on a target tile only if it is in the right place.
    """
    rng = np.random.default_rng(seed)
    thr = cfar_threshold(scene, s, p_fa, rng=rng)

    def make(n):
        tiles, y = [], []
        for i in range(n):
            has = i % 2 == 0
            tiles.append(simulate_tile(scene, s, target if has else None, rng))
            y.append(has)
        return tiles, np.array(y)

    tr, ytr = make(n_train)
    te, yte = make(n_test)
    model = train_logistic(np.array([features(t) for t in tr]), ytr.astype(float))
    p = predict_logistic(model, np.array([features(t) for t in te]))
    loc = np.array([located(t, target, s) if t.centre is not None else True for t in te])
    ai_pred = (p >= 0.5) & loc
    cfar_pred = np.array([t.stats["z_max"] > thr for t in te]) & loc
    return {"threshold": thr, "ai": scores(yte, ai_pred), "cfar": scores(yte, cfar_pred), "model": model}


__all__ = [
    "HiddenScene", "HiddenTarget", "Sampling", "simulate_tile", "expected_band_counts",
    "target_fraction", "cfar_threshold", "detection_probability", "smallest_detectable",
    "classifier_study", "train_logistic", "predict_logistic", "scores", "replace",
]
