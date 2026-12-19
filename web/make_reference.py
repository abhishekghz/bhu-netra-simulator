"""Write web/reference.js: numbers from the Python package that the browser
version must reproduce (the Validation tab and `node web/check.js` compare them).

Run from the simulator folder:  python web/make_reference.py
"""
import json
import math
import pathlib
import sys

import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from bhunetra import drone as DR  # noqa: E402
from bhunetra import geolocation as G  # noqa: E402
from bhunetra import hancock as H  # noqa: E402
from bhunetra import hidden as E  # noqa: E402
from bhunetra import linkbudget as L  # noqa: E402
from bhunetra import orbit as O  # noqa: E402
from bhunetra import radar as RD  # noqa: E402
from bhunetra import regional as RG  # noqa: E402
from bhunetra import terrain as TR  # noqa: E402

YEAR = 365.25 * 86400
ref = {}

# --- Module A, analytic
p0, pr = H.LidarPlatform(), H.HANCOCK_REFERENCE
ref["hancock"] = {
    "energy_per_shot_eq21": H.energy_per_shot(p0),
    "swath": {str(r): H.swath_width(pr, r) for r in (5, 10, 20, 30)},
    "min_resolution": H.min_resolution(pr),
    "prr_30m": H.prr_single_track(30, 405e3),
    "overpasses": H.overpasses_needed(),
    "overpasses_random": H.overpasses_needed_random(),
    "passes_per_year_1": H.passes_per_year(405e3, 1),
    "lat_circ_0": H.latitude_circumference(0),
    "lat_circ_38": H.latitude_circumference(38),
    "table3": {f"{t},{r}": c.total for (t, r), c in H.table3().items()},
    "globe_random_1yr": {str(r): H.best_constellation(H.swath_width(pr, r), 1, passes_per_orbit=1,
                                                      overlap="random").total for r in (5, 10, 20, 30)},
}

# --- Module A, regional
cases = [dict(res=30, years=1, overlap="random", boost=1), dict(res=30, years=1, overlap="random", boost=5),
         dict(res=10, years=2, overlap="hancock", boost=1), dict(res=20, years=0.5, overlap="random", boost=5),
         dict(res=30, years=1, overlap="random", boost=1, region="north"),
         dict(res=30, years=1, overlap="random", boost=5, region="north"),
         dict(res=30, years=1, overlap="random", boost=5, region="band30")]
REGIONS = {"india": RG.INDIA_BOX, "north": RG.NORTHERN_HEMISPHERE, "band30": RG.TROPICS_30}
ref["regional"] = []
for c in cases:
    c.setdefault("region", "india")
    r = RG.size_region(pr, c["res"], c["years"], region=REGIONS[c["region"]], overlap=c["overlap"],
                       peak_power_ratio=c["boost"])
    ref["regional"].append(dict(c, satellites=r.satellites, inclination_deg=r.inclination_deg, swath_m=r.swath_m))
ref["duty_india_38"] = RG.duty_fraction(RG.INDIA_BOX, 405e3, 38)
ref["area_india"] = RG.area_fraction(RG.INDIA_BOX)

# --- Module A, orbits (deterministic: fixed Walker pattern)
o = O.CircularOrbit(405e3, 51.6, 30, 10)
ref["ground_track"] = [list(map(float, O.CircularOrbit.ground_track(o, t))) for t in (0, 1000, 5000, 86400)]
ref["sun_sync_405"] = O.sun_synchronous_inclination(405e3)
sats = O.walker(12, 4, 1, 405e3, 60)
m = O.latitude_multiplicity(sats, 20.0, 299.5, 30 * 86400)
ref["walker_multiplicity"] = {"mean": float(m.mean()), "p_clear": float(O.cloud_free_probability(m, 0.55).mean()),
                              "n_bins": int(m.size)}

# --- Module B
sen = L.LidarSensor()
scenes = {
    "night": L.Scene(),
    "day30": L.Scene(sun_zenith_deg=30),
    "canopy_slope": L.Scene(canopy_cover=0.6, slope_deg=10, sun_zenith_deg=60),
    "haze": L.Scene(cloud_optical_depth=0.5),
}
ref["link"] = {}
for k, sc in scenes.items():
    b = L.link_budget(sen, sc)
    ref["link"][k] = {f: getattr(b, f) for f in ("footprint_m", "signal_photons", "ground_photons", "noise_rate_hz",
                                                  "detection_probability", "threshold", "range_precision_m")}
ref["beam_sensitivity"] = {"night": L.beam_sensitivity(sen, L.Scene()),
                           "day30": L.beam_sensitivity(sen, L.Scene(sun_zenith_deg=30))}

# --- Module C
ref["error_budget"] = [dict(slope=s, **G.error_budget(500e3, 0.15, G.ARCSEC, 0.05, s).__dict__) for s in (0, 10, 30)]
e, n, u = G.monte_carlo_errors(20, 78, 500e3, sigma_time_s=1e-9, sigma_pointing_rad=G.ARCSEC,
                               sigma_position_m=0.05, slope_deg=10)
ref["monte_carlo_10deg"] = {"east": float(e.std()), "north": float(n.std()), "up": float(u.std())}

# --- Module E (deterministic parts, then statistics)
sc, s = E.HiddenScene(), E.Sampling()
xy = np.array([[30.0, 30.0], [33.0, 28.0], [40.0, 30.0]])
tgt = E.HiddenTarget()
f = E.target_fraction(xy, (30, 30), tgt, s.footprint_m)
ref["hidden"] = {
    "target_fraction": f.tolist(),
    "expected_with_target": E.expected_band_counts(sc, s, f, target=tgt).tolist(),
    "expected_clutter": float(E.expected_band_counts(sc, s, np.zeros(1))[0]),
    "clutter_sd": E.clutter_sd(sc, s),
}
side, thr, pd = E.smallest_detectable(sc, s, n_tiles=300)
ref["hidden"]["smallest_default"] = side
ref["hidden"]["pd_default"] = {str(k): v for k, v in pd.items()}
ref["hidden"]["threshold_default"] = thr

# --- Modules C and D: flood map from the real ground of each site
ref["flood"] = {}
for key in ("darbhanga", "bahraich", "majuli"):
    site = TR.load_site(key)
    h = TR.hand(site["ground"], site["res"])
    ref["flood"][key] = {"cells": [int(TR.flood_map(h, st).sum()) for st in (1, 2, 3)],
                         "channel": int(h["channel"].sum()), "mean_hand": float(h["hand"].mean())}

# --- Tier-2 drone recognition, default settings (statistics: different random numbers)
runs = [DR.run_atr() for _ in range(5)]
ref["drone"] = {"accuracy": float(np.mean([r["accuracy"] for r in runs])),
                "found": float(np.mean([r["found"] for r in runs]))}

# --- Radar and revisit (deterministic)
ref["radar"] = {
    "sar": {k: RD.sar(550e3, incidence_deg=35, **RD.SAR_BANDS[k]) for k in RD.SAR_BANDS},
    "foliage_two_way": {k: RD.foliage_loss_two_way(RD.SAR_BANDS[k]["freq_ghz"], 10, 35) for k in RD.SAR_BANDS},
    "revisit_h": [RD.revisit_hours(n, 550e3, 45, 26, RD.access_width(550e3, 30)) for n in (1, 10, 50)],
    "slant_range_m": [RD.slant_range(550e3, e) for e in (10, 45, 90)],
}

(HERE / "reference.js").write_text(
    "// Generated by web/make_reference.py from the Python package. Do not edit.\n"
    "globalThis.BHU_REF = " + json.dumps(ref, indent=1, default=float) + ";\n")
print("wrote", HERE / "reference.js")
