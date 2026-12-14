"""Module A (analytic): constellation sizing after Hancock et al. (2021).

Implements equations 2.1-2.13 of

    S. Hancock, C. McGrath, C. Lowe, I. Davenport, I. Woodhouse,
    "Requirements for a global lidar system: spaceborne lidar with
    wall-to-wall coverage", Royal Society Open Science 8:211166 (2021).

The chain is: detected energy needed -> energy per laser shot (2.1) ->
pulse rate for a continuous track (2.2, 2.3) -> power-limited swath (2.4, 2.5)
-> cloud-free overpasses needed (2.7) -> number of polar and inclined
spacecraft for full coverage in a given time (2.8-2.13).

Reproducing the paper's Table 3
-------------------------------
Equation 2.10 counts two passes of each latitude band per orbit (one going
north, one going south). Table 3 of the paper is reproduced exactly only if
one useful pass per orbit is counted, which is what a night-only lidar would
get (the paper sizes the system for its 98 % beam sensitivity *by night*).
``PASSES_PER_ORBIT_TABLE3 = 1`` captures that; the default for new studies is
left as an explicit argument so the assumption is always visible.

The second detail needed for an exact match is the shot energy. Equation 2.1
with the paper's GEDI values gives 5.03 mJ, but the published numbers use the
rounded GEDI "coverage beam" energy of exactly 5 mJ (a 299.5 m swath at 30 m
instead of 297.9 m). ``HANCOCK_REFERENCE`` fixes that value. With both
details, all 20 cells of Table 3 are reproduced exactly (see tests).
"""
from __future__ import annotations

import math
from dataclasses import dataclass, replace

from .constants import (
    FLATTENING, MU_EARTH, R_EARTH_EQ, R_EARTH_MEAN, SECONDS_PER_YEAR,
)

PASSES_PER_ORBIT_TABLE3 = 1


@dataclass(frozen=True)
class LidarPlatform:
    """One lidar satellite, with Hancock et al.'s reference values as defaults.

    Defaults: ICESat-2 output power (12 W), GEDI telescope, detector and
    altitude, and the detected energy for 98 % beam sensitivity by night.
    """
    output_power_w: float = 12.0          # P_pay * L_e [W]
    telescope_area_m2: float = 0.5        # A
    detector_efficiency: float = 0.45     # Q
    altitude_m: float = 405e3             # h
    reflectance: float = 0.4              # rho, bare-Earth
    transmittance: float = 0.8            # tau, one-way atmospheric
    detected_energy_j: float = 0.281e-15  # E_det, table 2 (98 % night / 96 % day)
    shot_energy_j: float | None = None    # override E_shot; None = compute from eq. 2.1

    def with_(self, **kw) -> "LidarPlatform":
        return replace(self, **kw)


# ---------------------------------------------------------------- eqs 2.1-2.6

def energy_per_shot(p: LidarPlatform) -> float:
    """Laser energy per shot E_shot [J] needed to detect E_det (eq. 2.1)."""
    if p.shot_energy_j is not None:
        return p.shot_energy_j
    h = p.altitude_m
    return (p.detected_energy_j * 2 * math.pi * h**2
            / (p.detector_efficiency * p.telescope_area_m2 * p.reflectance * p.transmittance**2))


def ground_speed(altitude_m: float) -> float:
    """Ground-track speed of a circular orbit [m/s] (the r*Psi_0 of eq. 2.2)."""
    return R_EARTH_MEAN * math.sqrt(MU_EARTH) / (R_EARTH_MEAN + altitude_m) ** 1.5


def prr_single_track(resolution_m: float, altitude_m: float) -> float:
    """Pulse rate Psi_0 [Hz] for one continuous track at resolution r (eq. 2.2)."""
    return ground_speed(altitude_m) / resolution_m


def swath_width(p: LidarPlatform, resolution_m: float) -> float:
    """Power-limited continuous swath s [m] at resolution r (eqs. 2.3-2.5)."""
    psi0 = prr_single_track(resolution_m, p.altitude_m)
    return p.output_power_w * resolution_m / (psi0 * energy_per_shot(p))


def min_resolution(p: LidarPlatform) -> float:
    """Finest resolution r_min [m] that still gives one continuous track (eq. 2.6)."""
    return energy_per_shot(p) * ground_speed(p.altitude_m) / p.output_power_w


# ---------------------------------------------------------------- eqs 2.7-2.13

def overpasses_needed(p_obs: float = 0.8, cloud_fraction: float = 0.55) -> float:
    """Overpasses N_o for probability p_obs of at least one cloud-free look (eq. 2.7)."""
    return math.log(1 - p_obs) / math.log(cloud_fraction)


def overpasses_needed_random(p_obs: float = 0.8, cloud_fraction: float = 0.55) -> float:
    """Mean overpasses needed when swaths land at random and may overlap.

    Eq. 2.7 assumes every point gets exactly N_o looks. With real orbits the
    number of looks K at a point is close to Poisson with mean lambda, so
    P(at least one clear look) = 1 - E[c^K] = 1 - exp(-lambda (1 - c)), giving
    lambda = -ln(1 - p_obs) / (1 - c). For c = 0.55 that is 3.58 instead of
    2.69, i.e. about 33 % more satellites. The orbit simulation in
    ``orbit.py`` confirms this (see tests and examples).
    """
    return -math.log(1 - p_obs) / (1 - cloud_fraction)


def latitude_circumference(lat_deg: float) -> float:
    """Length [m] of the circle of latitude on the WGS84 ellipsoid (eq. 2.8)."""
    lat = math.radians(lat_deg)
    k = 1 / (1 - FLATTENING) ** 2 - 1
    return 2 * math.pi * math.cos(lat) * math.sqrt(R_EARTH_EQ**2 / (1 + math.sin(lat) * k))


def orbit_period(altitude_m: float) -> float:
    """Circular orbit period T [s] (eq. 2.9)."""
    return 2 * math.pi * math.sqrt((R_EARTH_MEAN + altitude_m) ** 3 / MU_EARTH)


def passes_per_year(altitude_m: float, passes_per_orbit: int) -> float:
    """Passes of a latitude band per satellite per year, P_y (eq. 2.10).

    The paper's eq. 2.10 uses ``passes_per_orbit = 2``; its Table 3 matches 1.
    """
    return passes_per_orbit * SECONDS_PER_YEAR / orbit_period(altitude_m)


@dataclass(frozen=True)
class Constellation:
    n_polar: int
    n_inclined: int
    inclination_deg: float

    @property
    def total(self) -> int:
        return self.n_polar + self.n_inclined


def constellation(swath_m: float, years: float, inclination_deg: float, *,
                  altitude_m: float = 405e3, p_obs: float = 0.8,
                  cloud_fraction: float = 0.55, passes_per_orbit: int = 2,
                  overlap: str = "none") -> Constellation:
    """Polar + inclined spacecraft for global coverage in ``years`` (eqs. 2.11-2.13).

    Polar spacecraft cover every latitude above the inclined orbits' reach;
    inclined spacecraft fill the rest of the equator. ``overlap="none"`` is
    the paper's assumption (passes never overlap); ``overlap="random"`` uses
    the looks needed when passes land at random (``overpasses_needed_random``).
    """
    n_o = (overpasses_needed_random if overlap == "random" else overpasses_needed)(p_obs, cloud_fraction)
    py = passes_per_year(altitude_m, passes_per_orbit)
    per_sat = swath_m * py * years                      # metres of circle covered per satellite
    c_i = latitude_circumference(inclination_deg)
    n_p = math.ceil(c_i * n_o / per_sat - 1e-9)         # eq. 2.11
    c_p = n_p * per_sat / n_o                           # eq. 2.12
    w = swath_m / math.sin(math.radians(inclination_deg))
    remaining = max(0.0, latitude_circumference(0.0) - c_p)
    n_i = math.ceil(remaining * n_o / (w * py * years) - 1e-9)  # eq. 2.13
    return Constellation(n_p, n_i, inclination_deg)


def best_constellation(swath_m: float, years: float, *, inclinations=range(1, 90),
                       **kw) -> Constellation:
    """Smallest total over the given inclinations (the minimum of the paper's Fig. 5)."""
    return min((constellation(swath_m, years, i, **kw) for i in inclinations),
               key=lambda c: (c.total, abs(c.inclination_deg - 45)))


def table3(platform: LidarPlatform | None = None,
           resolutions=(5, 10, 20, 30), years=(1, 2, 3, 4, 5), *,
           passes_per_orbit: int = PASSES_PER_ORBIT_TABLE3, **kw) -> dict:
    """Recompute Table 3: {(years, resolution): Constellation}."""
    p = platform or HANCOCK_REFERENCE
    out = {}
    for r in resolutions:
        s = swath_width(p, r)
        for t in years:
            out[(t, r)] = best_constellation(s, t, altitude_m=p.altitude_m,
                                             passes_per_orbit=passes_per_orbit, **kw)
    return out


# The platform behind the paper's published numbers (5 mJ GEDI coverage beam).
HANCOCK_REFERENCE = LidarPlatform(shot_energy_j=5e-3)

# Published Table 3 of Hancock et al. (2021): {(years, resolution_m): satellites}
HANCOCK_TABLE3 = {
    (1, 5): 2086, (1, 10): 522, (1, 20): 131, (1, 30): 58,
    (2, 5): 1043, (2, 10): 261, (2, 20): 66, (2, 30): 29,
    (3, 5): 696, (3, 10): 174, (3, 20): 44, (3, 30): 20,
    (4, 5): 522, (4, 10): 131, (4, 20): 33, (4, 30): 15,
    (5, 5): 418, (5, 10): 105, (5, 20): 27, (5, 30): 12,
}
