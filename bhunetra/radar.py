"""Viewing geometry, revisit and a spaceborne radar (SAR); the same equations as web/radar.js.

Spherical Earth of mean radius. Angles in degrees, distances in metres.

* Geometry: slant range, off-nadir, incidence and elevation angles, access width.
* Revisit: mean time between looks at a site for n satellites in random phase.
* SAR: resolution, swath, antenna gain and noise-equivalent sigma zero (NESZ).
* Foliage: two-way loss through a tree canopy (Weissberger 1982).
* Detection: a target under trees against forest clutter (CFAR, Swerling 1 in exponential clutter).
"""
from __future__ import annotations

import math

from .constants import C_LIGHT, MU_EARTH, R_EARTH_MEAN as RE
from .hancock import latitude_circumference, orbit_period

K_BOLTZ = 1.380649e-23


def db(x):
    return 10 * math.log10(x)


def lin(d):
    return 10 ** (d / 10)


# ---------------------------------------------------------------- geometry
def orbital_velocity(h):
    return math.sqrt(MU_EARTH / (RE + h))


def slant_range(h, elev_deg):
    e = math.radians(elev_deg)
    return math.sqrt((RE + h) ** 2 - (RE * math.cos(e)) ** 2) - RE * math.sin(e)


def off_nadir_from_elevation(h, elev_deg):
    return math.degrees(math.asin(RE * math.cos(math.radians(elev_deg)) / (RE + h)))


def elevation_from_off_nadir(h, eta_deg):
    return math.degrees(math.acos(min(1.0, (RE + h) * math.sin(math.radians(eta_deg)) / RE)))


def incidence_from_off_nadir(h, eta_deg):
    return math.degrees(math.asin(min(1.0, (RE + h) / RE * math.sin(math.radians(eta_deg)))))


def off_nadir_from_incidence(h, inc_deg):
    return math.degrees(math.asin(RE / (RE + h) * math.sin(math.radians(inc_deg))))


def ground_distance(h, eta_deg):
    return RE * math.radians(90 - elevation_from_off_nadir(h, eta_deg) - eta_deg)


def access_width(h, eta_deg):
    return 2 * ground_distance(h, eta_deg)


# ---------------------------------------------------------------- revisit
def looks_per_second(h, inc_deg, lat_deg, width, per_orbit=2):
    """Looks per second at a point on latitude ``lat_deg`` for one satellite that sees a strip
    ``width`` metres wide. ``per_orbit`` = 2 counts both passes of each orbit, 1 only one."""
    if abs(lat_deg) > min(inc_deg, 180 - inc_deg) + 1e-9:
        return 0.0
    cos_az = math.sqrt(max(1e-6, 1 - (math.cos(math.radians(inc_deg)) / math.cos(math.radians(lat_deg))) ** 2))
    share = min(1.0, width / cos_az / latitude_circumference(lat_deg))
    return per_orbit * share / orbit_period(h)


def revisit_hours(n, h, inc_deg, lat_deg, width, per_orbit=2):
    return 1 / (n * looks_per_second(h, inc_deg, lat_deg, width, per_orbit)) / 3600


def satellites_for_revisit(hours, h, inc_deg, lat_deg, width, per_orbit=2):
    return math.ceil(1 / (hours * 3600 * looks_per_second(h, inc_deg, lat_deg, width, per_orbit)))


def chance_of_look(hours, n, h, inc_deg, lat_deg, width, per_orbit=2):
    return 1 - math.exp(-n * looks_per_second(h, inc_deg, lat_deg, width, per_orbit) * hours * 3600)


# ---------------------------------------------------------------- SAR
SAR_BANDS = {
    "C": dict(freq_ghz=5.405, bandwidth_mhz=56, antenna_length_m=12.3, antenna_width_m=0.82, power_w=360, forest_sigma0_db=-7),
    "L": dict(freq_ghz=1.257, bandwidth_mhz=80, antenna_length_m=12, antenna_width_m=3, power_w=150, forest_sigma0_db=-9),
    "P": dict(freq_ghz=0.435, bandwidth_mhz=6, antenna_length_m=12, antenna_width_m=6, power_w=20, forest_sigma0_db=-10),
}
SAR_DEFAULT = dict(incidence_deg=35, noise_figure_db=3, losses_db=4, temperature_k=290, efficiency=0.6, **SAR_BANDS["L"])


def wavelength(f_ghz):
    return C_LIGHT / (f_ghz * 1e9)


def antenna_gain(length, width, lam, eff=0.6):
    return 4 * math.pi * eff * length * width / lam ** 2


def sar(h, **p):
    """Stripmap SAR at altitude ``h``: resolution, swath and NESZ (distributed targets),
    NESZ = 256 pi^3 R^3 k T F L B v sin(theta) / (P G^2 lambda^3 c)."""
    p = {**SAR_DEFAULT, **p}
    lam = wavelength(p["freq_ghz"])
    th = math.radians(p["incidence_deg"])
    bw = p["bandwidth_mhz"] * 1e6
    eta = off_nadir_from_incidence(h, p["incidence_deg"])
    R = slant_range(h, elevation_from_off_nadir(h, eta))
    v = orbital_velocity(h)
    G = antenna_gain(p["antenna_length_m"], p["antenna_width_m"], lam, p["efficiency"])
    nesz = (256 * math.pi ** 3 * R ** 3 * K_BOLTZ * p["temperature_k"] * lin(p["noise_figure_db"]) * lin(p["losses_db"])
            * bw * v * math.sin(th) / (p["power_w"] * G ** 2 * lam ** 3 * C_LIGHT))
    return dict(wavelength_m=lam, off_nadir_deg=eta, slant_range_m=R, velocity_ms=v, gain_db=db(G),
                slant_res_m=C_LIGHT / (2 * bw), ground_res_m=C_LIGHT / (2 * bw * math.sin(th)),
                azimuth_res_m=p["antenna_length_m"] / 2, swath_m=lam * R / (p["antenna_width_m"] * math.cos(th)),
                nesz_db=db(nesz))


# ---------------------------------------------------------------- foliage and detection
def foliage_loss_one_way(f_ghz, d):
    """Loss (dB) through ``d`` metres of trees at ``f_ghz`` (Weissberger 1982)."""
    return 0.45 * f_ghz ** 0.284 * d if d <= 14 else 1.33 * f_ghz ** 0.284 * d ** 0.588


def foliage_loss_two_way(f_ghz, depth, inc_deg):
    return 2 * foliage_loss_one_way(f_ghz, depth / math.cos(math.radians(inc_deg)))


def target_to_clutter(rcs_dbsm, foliage_loss_db, sigma0_db, nesz_db, cell_m2):
    return lin(rcs_dbsm - foliage_loss_db) / ((lin(sigma0_db) + lin(nesz_db)) * cell_m2)


def detection_cfar(scr, pfa):
    """One look, Swerling 1 target in exponential clutter: Pd = Pfa^(1 / (1 + SCR))."""
    return pfa ** (1 / (1 + scr))


def detection_after_looks(pd, k):
    return 1 - (1 - pd) ** k


def fuse(ps):
    out = 1.0
    for p in ps:
        out *= 1 - p
    return 1 - out
