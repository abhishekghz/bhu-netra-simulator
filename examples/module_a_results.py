"""Module A results: validation against Hancock et al. and the first new results.

Writes CSV tables and PNG figures to ../results/.
Run:  python examples/module_a_results.py
"""
import csv
import pathlib
import sys

import numpy as np

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from bhunetra import hancock as H, orbit as O, regional as RG  # noqa: E402

import matplotlib  # noqa: E402
matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

OUT = pathlib.Path(__file__).resolve().parents[1] / "results"
OUT.mkdir(exist_ok=True)
TEAL, ORANGE, GREY = "#0E7C86", "#C2611F", "#5B6770"
YEAR = 3.154e7
plt.rcParams.update({"font.size": 11, "axes.spines.top": False, "axes.spines.right": False})


def table3_reproduction():
    got = H.table3()
    with open(OUT / "table3_reproduction.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["years", "resolution_m", "published", "simulator", "polar", "inclined", "inclination_deg", "match"])
        for (y, r), pub in sorted(H.HANCOCK_TABLE3.items()):
            c = got[(y, r)]
            w.writerow([y, r, pub, c.total, c.n_polar, c.n_inclined, c.inclination_deg, c.total == pub])
    n_ok = sum(got[k].total == v for k, v in H.HANCOCK_TABLE3.items())
    print(f"Table 3: {n_ok}/20 cells reproduced exactly")


def swath_figure():
    res = np.linspace(3.05, 30, 200)
    p = H.LidarPlatform()
    fig, ax = plt.subplots(figsize=(6, 4))
    ax.plot(res, [H.swath_width(p, r) for r in res], color=TEAL, lw=2)
    ax.axvline(H.min_resolution(p), color=GREY, ls=":", lw=1)
    ax.text(H.min_resolution(p) + 0.4, 250, f"finest possible\nresolution ≈ {H.min_resolution(p):.1f} m", color=GREY, fontsize=9)
    ax.set(xlabel="Ground resolution (m)", ylabel="Swath width (m)",
           title="One 12 W lidar satellite at 405 km (reproduces Hancock Fig. 3)")
    fig.tight_layout()
    fig.savefig(OUT / "fig_a1_swath_vs_resolution.png", dpi=150)
    plt.close(fig)


def overlap_figure():
    """Measured cloud-free probability vs mean looks, against the two models."""
    rng = np.random.default_rng(11)
    lam, p_sim = [], []
    for n in range(1, 25):
        for _ in range(3):
            sats = O.random_constellation(n, 405e3, 45, rng)
            m = O.latitude_multiplicity(sats, 0.0, 299.5, 5 * YEAR, which="ascending")
            lam.append(m.mean())
            p_sim.append(O.cloud_free_probability(m, 0.55).mean())
    x = np.linspace(0, max(lam), 200)
    fig, ax = plt.subplots(figsize=(6.4, 4.2))
    ax.plot(x, 1 - 0.55 ** x, color=GREY, ls="--", lw=1.5, label="Hancock: no overlap (1 − cᴺ)")
    ax.plot(x, 1 - np.exp(-x * 0.45), color=ORANGE, lw=2, label="Random overlap: 1 − exp(−N(1 − c))")
    ax.scatter(lam, p_sim, s=14, color=TEAL, zorder=3, label="Orbit simulation")
    ax.axhline(0.8, color=GREY, lw=0.8)
    ax.text(0.1, 0.81, "target 80 %", color=GREY, fontsize=9)
    ax.set(xlabel="Mean number of looks per point, N", ylabel="Mean P(≥ 1 cloud-free look)",
           title="Real orbits overlap: Hancock's count is optimistic (cloud 55 %)", ylim=(0, 1))
    ax.legend(frameon=False, fontsize=9, loc="lower right")
    fig.tight_layout()
    fig.savefig(OUT / "fig_a2_overlap_penalty.png", dpi=150)
    plt.close(fig)
    print(f"Overlap: looks needed for 80 % = {H.overpasses_needed():.2f} (no overlap) "
          f"vs {H.overpasses_needed_random():.2f} (random) -> x{H.overpasses_needed_random() / H.overpasses_needed():.2f} satellites")


def india_tables():
    p = H.HANCOCK_REFERENCE
    rows = []
    for overlap in ("hancock", "random"):
        for boost in (1, 5):
            for r in (5, 10, 20, 30):
                for y in (0.5, 1, 2, 5):
                    res = RG.size_region(p, r, y, overlap=overlap, peak_power_ratio=boost,
                                         inclinations=range(38, 61, 1))
                    rows.append(dict(overlap=overlap, peak_power_ratio=boost, resolution_m=r, years=y,
                                     satellites=res.satellites, inclination_deg=res.inclination_deg,
                                     swath_m=round(res.swath_m, 1), duty_fraction=round(res.duty_fraction, 4)))
    with open(OUT / "india_regional_sizing.csv", "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0]))
        w.writeheader()
        w.writerows(rows)

    # figure: yearly map, satellites vs resolution
    res_list = [5, 10, 20, 30]
    glob_nov = [H.table3()[(1, r)].total for r in res_list]
    glob_rand = [H.best_constellation(H.swath_width(H.HANCOCK_REFERENCE, r), 1, passes_per_orbit=1,
                                      overlap="random").total for r in res_list]
    pick = lambda ov, b: [next(x["satellites"] for x in rows if x["overlap"] == ov and x["peak_power_ratio"] == b
                               and x["resolution_m"] == r and x["years"] == 1) for r in res_list]
    series = [("Globe, Hancock (no overlap)", glob_nov, GREY, "--"),
              ("Globe, random overlap", glob_rand, GREY, "-"),
              ("India, random overlap", pick("random", 1), TEAL, "-"),
              ("India, random overlap, 5× peak laser power", pick("random", 5), ORANGE, "-")]
    fig, ax = plt.subplots(figsize=(6.6, 4.4))
    offsets = [(6, 2), (6, -3), (6, -10), (6, -3)]
    for (label, ys, col, ls), off in zip(series, offsets):
        ax.plot(res_list, ys, marker="o", color=col, ls=ls, lw=2, label=label)
        ax.annotate(str(ys[-1]), (res_list[-1], ys[-1]), textcoords="offset points", xytext=off, fontsize=9, color=col)
    ax.set_yscale("log")
    ax.set(xlabel="Map resolution (m)", ylabel="Satellites needed (log scale)", xticks=res_list,
           title="A new map every year: India vs the whole globe")
    ax.legend(frameon=False, fontsize=9)
    fig.tight_layout()
    fig.savefig(OUT / "fig_a3_india_vs_global.png", dpi=150)
    plt.close(fig)
    for label, ys, *_ in series:
        print(f"{label:45s} " + "  ".join(f"{r}m:{n}" for r, n in zip(res_list, ys)))


if __name__ == "__main__":
    table3_reproduction()
    swath_figure()
    overlap_figure()
    india_tables()
    print("written to", OUT)
