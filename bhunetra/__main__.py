"""Command line: python -m bhunetra <command> ...   (python -m bhunetra -h lists them)

  simulate   fly satellites over sites: an example (india, border), a Workbench export, or real
             satellites from a TLE file
  detect     run a detector (your model or the baseline) on LiDAR points or an image,
             and score it against known targets
  mission    detect on your data, then fly the constellation with the P_d measured there
  distance   satellite-to-ground distance for an altitude and elevation (or off-nadir angle)
  revisit    mean revisit at a latitude for N satellites; or satellites needed for a revisit
  demo       write demo inputs (LiDAR points, targets, TLE, sites) to a folder
"""
from __future__ import annotations

import argparse
import csv
import json
import math
import sys
from pathlib import Path

import numpy as np

from . import data as D
from . import detector as Det
from . import mission as M
from . import radar as R


def _sites(path):
    out = []
    with open(path, newline="") as fh:
        for row in csv.reader(fh):
            try:
                out.append((row[0].strip(), float(row[1]), float(row[2])))
            except (ValueError, IndexError):
                continue
    if not out:
        raise SystemExit(f"no sites in {path} (expected rows: name, lat, lon)")
    return out


def _scenario(a, pd=None):
    kw = dict(h=a.h, inc=a.inc, eta=a.eta, band=a.band, sensor=a.sensor, cloud=a.cloud)
    if a.N is not None:
        kw["N"] = a.N
    if pd is not None or a.pd is not None:
        kw["pd"] = pd if pd is not None else a.pd
    if a.tle:
        kw["sats"] = D.read_tle(a.tle)
    src = a.setup
    if src and src.endswith(".json"):
        sc = M.load_scenario(src)
        if "pd" in kw:
            sc["pdRadar" if sc["cons"][0]["sensor"] == "radar" else "pdLidar"] = kw["pd"]
        return sc
    if a.sites:
        return M.scenario(Path(a.sites).stem, _sites(a.sites), **kw)
    if src == "border":
        return M.border_watch(**kw)
    return M.india_watch(**kw)


def _save(res, path):
    keep = {k: (v.tolist() if isinstance(v, np.ndarray) else v) for k, v in res.items() if k not in ("track", "satellites")}
    Path(path).write_text(json.dumps(keep, indent=1, default=lambda o: o.tolist() if hasattr(o, "tolist") else str(o)))
    print(f"saved {path}")


def cmd_simulate(a):
    sc = _scenario(a)
    res = M.simulate(sc, a.days)
    M.report(res)
    if a.json:
        _save(res, a.json)


def _load_input(path):
    ext = Path(path).suffix.lower()
    if ext in (".las", ".laz", ".csv", ".txt", ".xyz", ".pts") or (ext == ".npy" and np.load(path).ndim == 2 and np.load(path).shape[1] in (3, 4)):
        P = D.read_points(path)
        area = (P["x"].max() - P["x"].min()) * (P["y"].max() - P["y"].min())
        print(f"{path}: {len(P['x']):,} points over {area / 1e4:.2f} ha, {len(P['x']) / max(area, 1):.1f} points per m²")
        return P, None, area
    img = D.read_raster(path)
    return None, img, None


def run_detect(a):
    det = Det.Detector.load(a.model)
    if a.threshold is not None:
        det.spec.threshold = a.threshold
    P, img, area = _load_input(a.data)
    if img is not None:
        stack = img.transpose(2, 0, 1) if img.ndim == 3 else img[None]
        pix = a.pixel or det.spec.cell
        dets = det.detect(stack=stack, info=dict(x0=0.0, y0=0.0, cell=pix))
        area = stack.shape[1] * stack.shape[2] * pix**2
    else:
        dets = det.detect(P)
    print(f"{det.name}: {len(dets)} detections above {det.spec.threshold:g}")
    ev = None
    if a.truth:
        truth = D.read_truth(a.truth)
        ev = Det.evaluate(dets, truth, area, radius=a.radius)
        print(f"targets {ev['targets']}, found {ev['tp']}, missed {ev['fn']}, false alarms {ev['fp']}"
              f"  ->  P_d = {100 * ev['pd']:.1f} %, {ev['far_per_km2']:.1f} false alarms per km², precision {100 * ev['precision']:.1f} %")
    if a.csv:
        with open(a.csv, "w", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(["x", "y", "score"])
            w.writerows([[d["x"], d["y"], d["score"]] for d in dets])
        print(f"saved {a.csv}")
    if getattr(a, "det_json", None):
        out = dict(kind="bhunetra-detector", model=det.name, data=Path(a.data).name, threshold=det.spec.threshold,
                   area_km2=area / 1e6, detections=dets[:5000])
        if ev:
            out.update({k: ev[k] for k in ("pd", "far_per_km2", "precision", "targets", "tp", "fp", "fn", "roc")})
        Path(a.det_json).write_text(json.dumps(out, indent=1, allow_nan=False))
        print(f"saved {a.det_json}  (open it in the Workbench with a 'Detector results' block)")
    return dets, ev


def cmd_mission(a):
    if not a.truth:
        raise SystemExit("mission needs --truth (where the targets really are) to measure P_d")
    _, ev = run_detect(a)
    pd = ev["pd"]
    sc = _scenario(a, pd=pd)
    print(f"\nFlying with P_d = {100 * pd:.1f} % per look (measured on {Path(a.data).name})")
    res = M.simulate(sc, a.days)
    M.report(res)
    lat = max(abs(s["lat"]) for s in sc["sites"])
    if pd > 0:
        need = M.satellites_for_revisit(a.find_within * pd, lat, sc["cons"][0]["h"], sc["cons"][0]["inc"], a.eta)
        print(f"Satellites for a find within {a.find_within:g} h on average at {lat:.1f}° (this P_d): {need}")
    if a.json:
        _save(res, a.json)


def cmd_distance(a):
    h = a.h * 1e3
    el = a.el if a.el is not None else R.elevation_from_off_nadir(h, a.eta)
    eta = R.off_nadir_from_elevation(h, el)
    r = R.slant_range(h, el)
    print(f"altitude {a.h:g} km, elevation {el:.2f}°, off nadir {eta:.2f}°, incidence {R.incidence_from_off_nadir(h, eta):.2f}°")
    print(f"distance {r / 1e3:.2f} km, ground distance {R.ground_distance(h, eta) / 1e3:.2f} km, round trip {2 * r / 299792.458:.3f} ms")


def cmd_revisit(a):
    w = 2 * R.ground_distance(a.h * 1e3, a.eta)
    if a.hours:
        n = R.satellites_for_revisit(a.hours, a.h * 1e3, a.inc, a.lat, w)
        print(f"{n} satellites for a {a.hours:g} h mean revisit at {a.lat:g}° ({a.h:g} km, {a.inc:g}°, pointing {a.eta:g}°)")
    else:
        hrs = R.revisit_hours(a.N or 24, a.h * 1e3, a.inc, a.lat, w)
        print(f"{a.N or 24} satellites: mean revisit {hrs:.2f} h at {a.lat:g}°; reach {w / 2e3:.0f} km each side")


def cmd_demo(a):
    from datetime import datetime, timezone
    from . import drone as Dr
    out = Path(a.folder)
    out.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng()
    sc = Dr.drone_scene(size=a.size, cover=0.5, objects=a.objects, nets=0.5, rng=rng)
    P = Dr.drone_points(sc, a.density, 0.8, rng=rng)
    x0, y0 = 500000.0, 2900000.0  # metres, in the style of a UTM zone
    P = dict(x=P["x"] + x0, y=P["y"] + y0, z=P["z"] + 60.0, cls=np.where(P["kind"] == 2, 5, np.where(P["kind"] == 1, 1, 2)))
    D.write_las(out / "points.las", P)
    with open(out / "truth.csv", "w", newline="") as fh:
        w = csv.writer(fh)
        w.writerow(["x", "y", "class"])
        w.writerows([[round(o["x"] + x0, 2), round(o["y"] + y0, 2), o["cls"]] for o in sc["objs"] if o["cls"] == "vehicle"])
    t = datetime.now(timezone.utc).replace(microsecond=0)
    N, P_ = 24, 5
    S = math.ceil(N / P_)
    sats = [dict(name=f"RADAR-{k + 1:02d}", h=550.0, inc=45.0, raan=360 * (k // S) / P_ + D._gmst_deg(t),
                 M=360 * (k % S) / S + 360 * (k // S) / (P_ * S)) for k in range(N)]
    (out / "satellites.tle").write_text(D.write_tle(sats, t))
    with open(out / "sites.csv", "w", newline="") as fh:
        csv.writer(fh).writerows([["name", "lat", "lon"]] + [list(s) for s in M.SITES_BORDER])
    print(f"wrote {out}/points.las ({len(P['x']):,} points, {a.size:g} m square), truth.csv "
          f"({sum(o['cls'] == 'vehicle' for o in sc['objs'])} vehicles), satellites.tle ({N}), sites.csv")


def main(argv=None):
    ap = argparse.ArgumentParser(prog="python -m bhunetra", description=__doc__.split("\n\n")[0],
                                 formatter_class=argparse.RawDescriptionHelpFormatter, epilog=__doc__.split("\n\n", 1)[1])
    sub = ap.add_subparsers(dest="cmd", required=True)

    def flight(p):
        p.add_argument("setup", nargs="?", default="india", help="india, border, or a Workbench JSON export")
        p.add_argument("--days", type=float, default=2)
        p.add_argument("--N", type=int, help="satellites")
        p.add_argument("--h", type=float, default=550, help="altitude, km")
        p.add_argument("--inc", type=float, default=45, help="inclination, deg")
        p.add_argument("--eta", type=float, default=30, help="pointing off nadir, deg")
        p.add_argument("--band", default="L", choices=["C", "L", "P"])
        p.add_argument("--sensor", default="radar", choices=["radar", "lidar"])
        p.add_argument("--cloud", type=float, default=0.0, help="cloud fraction (LiDAR), 0-1")
        p.add_argument("--pd", type=float, help="chance one look finds the target, 0-1")
        p.add_argument("--tle", help="real satellites from a TLE file")
        p.add_argument("--sites", help="CSV of sites: name, lat, lon")
        p.add_argument("--json", help="save the results")

    def detecting(p, json_ok=True):
        p.add_argument("data", help="LiDAR points (.las .laz .csv .xyz .txt) or an image (.npy .png .tif)")
        p.add_argument("--model", default="baseline", help="model file (.onnx .pt .keras .py) or baseline")
        p.add_argument("--truth", help="CSV of real target positions: x, y [, class]")
        p.add_argument("--radius", type=float, default=3.0, help="m between a detection and its target")
        p.add_argument("--threshold", type=float)
        p.add_argument("--pixel", type=float, help="pixel size of an image, m")
        p.add_argument("--csv", help="save the detections")
        if json_ok:
            p.add_argument("--json", dest="det_json", help="save detections and scores (for the Workbench)")

    p = sub.add_parser("simulate", help="fly satellites over sites")
    flight(p)
    p.set_defaults(fn=cmd_simulate)
    p = sub.add_parser("detect", help="run a detector on data")
    detecting(p)
    p.set_defaults(fn=lambda a: run_detect(a))
    p = sub.add_parser("mission", help="detect on your data, then fly with the measured P_d")
    detecting(p, json_ok=False)
    flight(p)
    p.add_argument("--find-within", type=float, default=24, help="hours, for the satellites-needed line")
    p.set_defaults(fn=cmd_mission)
    p = sub.add_parser("distance", help="satellite-to-ground distance")
    p.add_argument("--h", type=float, default=550, help="altitude, km")
    g = p.add_mutually_exclusive_group()
    g.add_argument("--el", type=float, help="elevation seen from the ground, deg")
    g.add_argument("--eta", type=float, default=30, help="off nadir at the satellite, deg")
    p.set_defaults(fn=cmd_distance)
    p = sub.add_parser("revisit", help="revisit, or satellites needed")
    for k, v in (("h", 550), ("inc", 45), ("lat", 26), ("eta", 30)):
        p.add_argument(f"--{k}", type=float, default=v)
    p.add_argument("--N", type=int)
    p.add_argument("--hours", type=float, help="wanted mean revisit; prints the satellites needed")
    p.set_defaults(fn=cmd_revisit)
    p = sub.add_parser("demo", help="write demo inputs")
    p.add_argument("folder")
    p.add_argument("--size", type=float, default=150, help="plot side, m")
    p.add_argument("--objects", type=int, default=60)
    p.add_argument("--density", type=float, default=20, help="points per m²")
    p.set_defaults(fn=cmd_demo)
    a = ap.parse_args(argv)
    a.fn(a)


if __name__ == "__main__":
    main(sys.argv[1:])
