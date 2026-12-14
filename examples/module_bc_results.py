"""Module B (link budget) and Module C (geolocation) results.

Writes CSV tables and PNG figures to ../results/.
Run:  python examples/module_bc_results.py
"""
import csv
import pathlib
import sys

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from bhunetra import geolocation as G, linkbudget as L  # noqa: E402

import matplotlib  # noqa: E402
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

OUT = pathlib.Path(__file__).resolve().parents[1] / "results"
OUT.mkdir(exist_ok=True)
TEAL, ORANGE, GREY = "#0E7C86", "#C2611F", "#5B6770"
plt.rcParams.update({"font.size": 11, "axes.spines.top": False, "axes.spines.right": False})


def link_budget_table():
    sensor = L.LidarSensor()
    scenes = {
        "night, bare ground": L.Scene(),
        "day (sun 30 deg), bare ground": L.Scene(sun_zenith_deg=30),
        "night, 95% canopy": L.Scene(canopy_cover=0.95),
        "day, 95% canopy": L.Scene(sun_zenith_deg=30, canopy_cover=0.95),
        "night, 20 deg slope": L.Scene(slope_deg=20),
        "day, dark ground (rho=0.1)": L.Scene(sun_zenith_deg=30, reflectance=0.1),
    }
    with open(OUT / "link_budget.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["scene", "footprint_m", "signal_photons", "ground_photons", "noise_rate_hz",
                    "threshold", "p_detect_ground", "false_alarms_per_gate", "range_precision_m"])
        for name, sc in scenes.items():
            b = L.link_budget(sensor, sc)
            w.writerow([name, round(b.footprint_m, 1), round(b.signal_photons, 1), round(b.ground_photons, 1),
                        f"{b.noise_rate_hz:.3g}", b.threshold, round(b.detection_probability, 4),
                        f"{b.false_alarm_per_gate:.2g}", round(b.range_precision_m, 3)])
            print(f"{name:32s} ground photons {b.ground_photons:7.1f}  P(detect) {b.detection_probability:.3f}"
                  f"  range sigma {b.range_precision_m:.3f} m")


def beam_sensitivity_figure():
    energies = np.linspace(0.2e-3, 10e-3, 30)
    fig, ax = plt.subplots(figsize=(6, 4))
    for label, scene, col in (("night", L.Scene(), TEAL), ("day (sun 30°)", L.Scene(sun_zenith_deg=30), ORANGE)):
        bs = [L.beam_sensitivity(L.LidarSensor(shot_energy_j=e), scene) * 100 for e in energies]
        ax.plot(energies * 1e3, bs, color=col, lw=2, label=label)
    ax.set(xlabel="Laser energy per shot (mJ)", ylabel="Beam sensitivity (%)",
           title="Densest canopy through which the ground is still found\n(90 % detection, idealised photon counting)")
    ax.legend(frameon=False)
    fig.tight_layout()
    fig.savefig(OUT / "fig_b1_beam_sensitivity.png", dpi=150)
    plt.close(fig)


def geolocation_figure():
    slopes = np.arange(0, 31, 5)
    kw = dict(sigma_time_s=1e-9, sigma_pointing_rad=G.ARCSEC, sigma_position_m=0.05)
    mc_h, mc_v, an_h, an_v = [], [], [], []
    for s in slopes:
        e, n, u = G.monte_carlo_errors(20.0, 78.0, 500e3, slope_deg=float(s), **kw)
        mc_h.append(n.std()); mc_v.append(u.std())
        b = G.error_budget(500e3, float(G.range_from_time(1e-9)), G.ARCSEC, 0.05, float(s))
        an_h.append(b.horizontal_m); an_v.append(b.vertical_m)
    fig, ax = plt.subplots(figsize=(6, 4))
    ax.plot(slopes, an_h, color=GREY, lw=2, label="horizontal (budget)")
    ax.plot(slopes, an_v, color=ORANGE, lw=2, label="vertical (budget)")
    ax.scatter(slopes, mc_h, color=GREY, s=20, zorder=3, label="horizontal (Monte Carlo)")
    ax.scatter(slopes, mc_v, color=ORANGE, s=20, zorder=3, label="vertical (Monte Carlo)")
    ax.set(xlabel="Terrain slope (degrees)", ylabel="1-sigma error (m)",
           title="500 km orbit: 1 ns timing, 1 arc-second pointing, 5 cm orbit")
    ax.legend(frameon=False, fontsize=9)
    fig.tight_layout()
    fig.savefig(OUT / "fig_c1_geolocation_error_vs_slope.png", dpi=150)
    plt.close(fig)
    print(f"Geolocation: flat ground horizontal {an_h[0]:.2f} m, vertical {an_v[0]:.2f} m; "
          f"at 30 deg slope vertical {an_v[-1]:.2f} m")


if __name__ == "__main__":
    link_budget_table()
    beam_sensitivity_figure()
    geolocation_figure()
    print("written to", OUT)
