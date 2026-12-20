"""Mission simulation: satellites over a rotating Earth looking at sites (the Simulate button).

The same model as web/simulate.js and the MATLAB ``bhunetra.simulate``:

* spherical Earth turning at a constant rate; circular orbits;
* a designed constellation is spread evenly in planes (Walker delta, phasing 1), or real
  satellites come from two-line elements (``bhunetra.data.read_tle``);
* a *look* starts when a site comes within the sensor's reach of the point below a satellite;
  a radar look finds the target with chance ``pd_radar``, a LiDAR look may first be blocked by
  cloud and then finds it with ``pd_lidar``;
* looks are sent down when the satellite next sees a ground station above its mask.

A set-up (``scenario``) is a plain dict, the same shape the web Workbench exports, so a design
saved in the browser runs here unchanged.
"""
from __future__ import annotations

import json
import math

import numpy as np

from . import radar as R
from .constants import MU_EARTH, OMEGA_EARTH, R_EARTH_MEAN

RE = R_EARTH_MEAN / 1e3
MU = MU_EARTH / 1e9

STATIONS_INDIA = [dict(name="Ground station, Bengaluru", lat=13.03, lon=77.51, mask=5.0),
                  dict(name="Ground station, Lucknow", lat=26.85, lon=80.95, mask=5.0)]
REGIONS = {
    "india": dict(name="India (study box)", lat=[8.0, 37.1], lon=[68.1, 97.4]),
    "ganga": dict(name="Ganga basin", lat=[21.5, 31.5], lon=[73.5, 89.0]),
    "brahmaputra": dict(name="Assam and Brahmaputra valley", lat=[24.0, 28.5], lon=[89.5, 96.5]),
}
SITES_INDIA = [("Kosi floodplain, Darbhanga", 26.15, 85.90), ("Thar desert, Jaisalmer", 26.92, 70.90),
               ("Majuli, Brahmaputra", 26.95, 94.17), ("Western Ghats forest", 14.10, 74.80),
               ("Leh, Ladakh", 34.15, 77.58)]
SITES_BORDER = [("Rann of Kutch", 23.90, 69.90), ("Barmer", 25.75, 71.40), ("Jaisalmer", 26.92, 70.90),
                ("Attari, Amritsar", 31.60, 74.60), ("Leh, Ladakh", 34.15, 77.58),
                ("Nathu La, Sikkim", 27.39, 88.83), ("Tawang", 27.59, 91.86)]


# ------------------------------------------------------------------ set-ups

def radar_pd(h_km=550.0, band="L", depth=10.0, rcs=20.0, coherence=0.9, pfa=1e-4, change=True):
    """Chance one radar look finds a vehicle of ``rcs`` dBsm under ``depth`` m of crown."""
    p = dict(R.SAR_BANDS[band])
    s = R.sar(h_km * 1e3, **p)
    inc = s.get("incidence_deg", 35.0)
    loss = R.foliage_loss_two_way(p["freq_ghz"], depth, inc)
    s0 = p["forest_sigma0_db"] + (10 * math.log10(max(1e-6, 2 * (1 - coherence))) if change else 0)
    scr = R.target_to_clutter(rcs, loss, s0, s["nesz_db"], s["ground_res_m"] * s["azimuth_res_m"])
    return R.detection_cfar(scr, pfa)


def scenario(name, sites, *, N=24, h=550.0, inc=45.0, eta=30.0, sensor="radar", band="L",
             region="india", stations=None, pd=None, cloud=0.0, sats=None, depth=10.0, rcs=20.0):
    """A set-up with one constellation.

    sites     list of (name, lat, lon)
    N, h, inc designed constellation (h in km, angles in deg), or
    sats      satellites from ``data.read_tle`` (then N, h, inc are taken from them)
    eta       how far off nadir the sensor may point (deg); sets the reach
    pd        chance one look finds the target; for radar it defaults to the radar model,
              or pass the value measured with your own detector (``detector.evaluate``)
    """
    if sats:
        N, h, inc = len(sats), float(np.mean([s["h"] for s in sats])), float(np.mean([s["inc"] for s in sats]))
    reach = R.ground_distance(h * 1e3, eta) / 1e3
    if pd is None and sensor == "radar":
        pd = radar_pd(h, band, depth, rcs)
    con = dict(name="Imported satellites" if sats else "Radar satellites" if sensor == "radar" else "Satellites",
               N=int(N), h=h, inc=inc, sensor=sensor, reach=reach, how=f"pointing up to {eta:g} deg off nadir",
               swath=2 * reach, passes=2)
    if sats:
        con["sats"] = [dict(name=s["name"], h=s["h"], inc=s["inc"], raan=s["raan"], u0=s["u0"]) for s in sats]
    return dict(name=name, cons=[con], sites=[dict(name=n, lat=la, lon=lo) for n, la, lo in sites],
                stations=list(STATIONS_INDIA if stations is None else stations),
                regions=[REGIONS[region]] if region else [], notes=[], cloud=cloud, pobs=0.8,
                pdRadar=pd if sensor == "radar" else None, pdLidar=pd if sensor == "lidar" else None)


def india_watch(**kw):
    """24 L-band radar satellites at 550 km watching five sites across India."""
    return scenario("India: radar watch over five sites", SITES_INDIA, **kw)


def border_watch(**kw):
    """36 radar satellites watching seven points along India's land frontier."""
    kw = {"N": 36, "eta": 35.0, **kw}
    return scenario("India: border watch", SITES_BORDER, **kw)


def load_scenario(path):
    """A set-up saved from the Workbench (``scenario`` part of 'Send to MATLAB' / export JSON)."""
    d = json.loads(open(path).read())
    return d.get("scenario", d)


# ------------------------------------------------------------------ formulas

def predict(sc):
    """Per site: mean revisit (s), mean time to the first find (s), chance of a find in 24 h."""
    out = []
    for q in sc["sites"]:
        look = find = 0.0
        for c in sc["cons"]:
            pd = sc.get("pdRadar") if c["sensor"] == "radar" else (
                sc["pdLidar"] * (1 - sc.get("cloud", 0)) if c["sensor"] == "lidar" and sc.get("pdLidar") is not None else None)
            orbits = c.get("sats") or [dict(h=c["h"], inc=c["inc"])] * int(c["N"])
            L = sum(R.looks_per_second(o["h"] * 1e3, o["inc"], q["lat"], 2 * c["reach"] * 1e3, 2) for o in orbits)
            look += L
            if pd:
                find += L * pd
        out.append(dict(revisit=1 / look if look else math.inf, find=1 / find if find else math.inf,
                        p24=1 - math.exp(-find * 86400)))
    return out


# ------------------------------------------------------------------ flying

def _unit(lat, lon):
    lat, lon = np.atleast_1d(lat), np.atleast_1d(lon)
    return np.stack([np.cos(lat) * np.cos(lon), np.cos(lat) * np.sin(lon), np.sin(lat)], -1)


def _elements(sc):
    rows = []
    for ci, c in enumerate(sc["cons"]):
        if c.get("sats"):
            for s in c["sats"]:
                rows.append((ci, RE + s["h"], math.radians(s["inc"]), math.radians(s["raan"]), math.radians(s["u0"])))
            continue
        N = int(round(c["N"]))
        P = N if N <= 3 else max(1, round(math.sqrt(N)))
        S = math.ceil(N / P)
        for k in range(N):
            p, s = divmod(k, S)
            rows.append((ci, RE + c["h"], math.radians(c["inc"]), 2 * math.pi * p / P,
                         2 * math.pi * s / S + 2 * math.pi * p / (P * S)))
    a = np.array(rows, float)
    el = dict(con=a[:, 0].astype(int), r=a[:, 1], i=a[:, 2], raan=a[:, 3], u0=a[:, 4])
    el["n"] = np.sqrt(MU / el["r"] ** 3)
    el["reach"] = np.array([sc["cons"][c]["reach"] for c in el["con"]]) / RE
    el["sensor"] = np.array([sc["cons"][c]["sensor"] for c in el["con"]])
    return el


def position(el, t):
    u = el["u0"] + el["n"] * t
    lat = np.arcsin(np.sin(el["i"]) * np.sin(u))
    lon = el["raan"] + np.arctan2(np.cos(el["i"]) * np.sin(u), np.cos(u)) - OMEGA_EARTH * t
    lon = (lon + np.pi) % (2 * np.pi) - np.pi
    return lat, lon, _unit(lat, lon)


def _arc_min(A, B, q):
    """Smallest angle between q and each great-circle arc A[i] -> B[i]."""
    ang = lambda X, Y: np.arccos(np.clip((X * Y).sum(-1), -1, 1))
    m = np.minimum(ang(A, q), ang(B, q))
    n = np.cross(A, B)
    nl = np.linalg.norm(n, axis=1)
    ok = nl > 1e-12
    if ok.any():
        nn = n[ok] / nl[ok, None]
        d = nn @ q
        c = q - nn * d[:, None]
        c /= np.linalg.norm(c, axis=1)[:, None]
        on = ang(A[ok], c) + ang(c, B[ok]) <= ang(A[ok], B[ok]) + 1e-9
        mo = m[ok]
        mo[on] = np.minimum(mo[on], np.abs(np.arcsin(np.clip(d[on], -1, 1))))
        m[ok] = mo
    return m


def simulate(sc, days, step=20.0, track_every=60.0, rng=None):
    """Flies the set-up for ``days``. Returns a dict with per-site results, events and tracks."""
    rng = rng or np.random.default_rng()
    el = _elements(sc)
    ns, sites, sts = len(el["r"]), sc["sites"], sc["stations"]
    Q = _unit(np.radians([s["lat"] for s in sites]), np.radians([s["lon"] for s in sites])) if sites else np.zeros((0, 3))
    G = _unit(np.radians([s["lat"] for s in sts]), np.radians([s["lon"] for s in sts])) if sts else np.zeros((0, 3))
    in_view = np.zeros((ns, len(sites)), bool)
    pending = np.zeros(ns, int)
    looks, found, clouded = (np.zeros(len(sites), int) for _ in range(3))
    first = np.full(len(sites), np.nan)
    events, downlinks = [], 0
    T = days * 86400.0
    track_t = np.arange(0, T + 1e-9, track_every)
    track_lat, track_lon = np.full((len(track_t), ns), np.nan), np.full((len(track_t), ns), np.nan)
    la, lo, A = position(el, 0.0)
    track_lat[0], track_lon[0] = np.degrees(la), np.degrees(lo)
    nxt, t = 1, 0.0
    cloud = sc.get("cloud", 0.0)
    while t < T - 1e-9:
        t1 = min(t + step, T)
        la, lo, B = position(el, t1)
        for k in range(len(sites)):
            now = _arc_min(A, B, Q[k]) <= el["reach"]
            for s in np.flatnonzero(now & ~in_view[:, k]):
                psi = math.acos(min(1, max(-1, B[s] @ Q[k])))
                rng_km = math.sqrt(RE**2 + el["r"][s] ** 2 - 2 * RE * el["r"][s] * math.cos(psi))
                e = dict(t=t1, kind="look", sat=int(s), site=k, range_km=rng_km,
                         elevation_deg=math.degrees(math.atan2(math.cos(psi) - RE / el["r"][s], math.sin(psi))),
                         offnadir_deg=math.degrees(math.asin(RE * math.sin(psi) / rng_km)), found=None, cloud=False)
                looks[k] += 1
                if el["sensor"][s] == "lidar" and rng.random() < cloud:
                    e["cloud"] = True
                    clouded[k] += 1
                else:
                    pd = sc.get("pdRadar") if el["sensor"][s] == "radar" else sc.get("pdLidar")
                    if pd is not None:
                        e["found"] = bool(rng.random() < pd)
                        if e["found"]:
                            found[k] += 1
                            if np.isnan(first[k]):
                                first[k] = t1
                    pending[s] += 1
                events.append(e)
            in_view[:, k] = now
        for k, st in enumerate(sts):
            psi = np.arccos(np.clip(B @ G[k], -1, 1))
            elev = np.degrees(np.arctan2(np.cos(psi) - RE / el["r"], np.sin(psi)))
            for s in np.flatnonzero((elev >= st["mask"]) & (pending > 0)):
                events.append(dict(t=t1, kind="downlink", sat=int(s), station=k, sent=int(pending[s]),
                                   range_km=float(np.sqrt(RE**2 + el["r"][s] ** 2 - 2 * RE * el["r"][s] * np.cos(psi[s]))),
                                   elevation_deg=float(elev[s])))
                downlinks += 1
                pending[s] = 0
        if nxt < len(track_t) and t1 >= track_t[nxt] - 1e-9:
            track_lat[nxt], track_lon[nxt] = np.degrees(la), np.degrees(lo)
            nxt += 1
        A, t = B, t1
    pr = predict(sc)
    with np.errstate(divide="ignore"):
        flown = days * 24 / looks
    return dict(scenario=sc, days=days, sites=[s["name"] for s in sites], looks=looks, found=found,
                clouded=clouded, first_found_h=first / 3600, revisit_flown_h=flown,
                revisit_formula_h=np.array([p["revisit"] for p in pr]) / 3600,
                find_formula_h=np.array([p["find"] for p in pr]) / 3600, p24=np.array([p["p24"] for p in pr]),
                downlinks=downlinks, events=events, track=dict(t=track_t, lat=track_lat, lon=track_lon), satellites=el)


def report(res, out=print):
    """Per-site table: flown against the formulas."""
    sc = res["scenario"]
    out(f"\n{sc['name']}, {res['days']:g} days flown, {len(res['satellites']['r'])} satellites")
    out(f"{'Site':28s} {'Looks':>5s} {'Rev flown':>9s} {'Rev form':>9s} {'Found':>5s} {'First':>7s} {'Find form':>9s} {'24 h':>6s}")
    for k, name in enumerate(res["sites"]):
        out(f"{name[:28]:28s} {res['looks'][k]:5d} {res['revisit_flown_h'][k]:8.2f}h {res['revisit_formula_h'][k]:8.2f}h "
            f"{res['found'][k]:5d} {res['first_found_h'][k]:6.1f}h {res['find_formula_h'][k]:8.2f}h {100 * res['p24'][k]:5.1f}%")
    pd = sc.get("pdRadar") if sc.get("pdRadar") is not None else sc.get("pdLidar")
    out(f"Downlinks: {res['downlinks']}; chance one look finds the target: " + ("-" if pd is None else f"{100 * pd:.1f} %") + "\n")


def satellites_for_revisit(hours, lat, h=550.0, inc=45.0, eta=30.0):
    """Satellites needed for a mean revisit of ``hours`` at latitude ``lat``."""
    w = 2 * R.ground_distance(h * 1e3, eta)
    return R.satellites_for_revisit(hours, h * 1e3, inc, lat, w)
