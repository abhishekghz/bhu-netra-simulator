"""Regional sizing: how many satellites to map one region (e.g. India), not the globe.

Hancock et al. size for global coverage and leave regional sizing as future
work (Research Gap 3). This module extends their method.

Model
-----
1. A single inclined shell at inclination i >= the region's highest latitude
   (no polar satellites are needed for a region that lies inside +/- i).
2. Passes are spread evenly in longitude over time, so covering a latitude
   band of the region takes as long as covering that whole circle of
   latitude. At latitude phi the swath covers s / cos(az) of the circle,
   with sin(az) = cos(i) / cos(phi). The hardest latitude is the region's
   lowest one (closest to the equator).
3. Duty-cycle boost: if the laser fires only over the region (a fraction f of
   the time), the same average power allows a higher output power while over
   it, up to a cap ``peak_power_ratio`` set by the laser. Swath scales with
   output power: s_region = s * min(1/f, peak_power_ratio).
4. Cloud: either Hancock's no-overlap count (eq. 2.7) or the random-overlap
   count (``overpasses_needed_random``), which real orbits follow.

All of these are stated assumptions; every one is a parameter.
"""
from __future__ import annotations

import math
from dataclasses import dataclass
from functools import lru_cache

import numpy as np

from . import hancock as H
from .orbit import CircularOrbit, fraction_of_time_in_box

# Study box around India (approximate; includes some neighbouring land and sea,
# which makes the duty-cycle estimate conservative). Not a political boundary.
INDIA_BOX = {"lat": (8.0, 37.1), "lon": (68.1, 97.4)}
NORTHERN_HEMISPHERE = {"lat": (0.0, 90.0), "lon": (-180.0, 180.0)}
TROPICS_30 = {"lat": (-30.0, 30.0), "lon": (-180.0, 180.0)}      # also half the Earth's area


def area_fraction(region: dict) -> float:
    """Share of the Earth's surface inside a latitude/longitude box (spherical Earth)."""
    lon_w = (region["lon"][1] - region["lon"][0]) % 360 or 360
    return ((math.sin(math.radians(region["lat"][1])) - math.sin(math.radians(region["lat"][0]))) / 2
            * lon_w / 360)


@dataclass(frozen=True)
class RegionalResult:
    satellites: int
    inclination_deg: float
    swath_m: float            # effective swath over the region
    duty_fraction: float      # fraction of time over the region
    boost: float              # swath multiplier from duty cycling
    overpasses: float         # mean looks required per point
    n_polar: int = 0          # > 0: a polar + inclined mix (regions reaching high latitudes)


def duty_fraction(region: dict, altitude_m: float, inclination_deg: float) -> float:
    """Long-run fraction of time a satellite spends over the region box (analytic).

    The argument of latitude u advances uniformly, and sin(lat) = sin(i) sin(u),
    so the time fraction with latitude in [a, b] is
    [asin(sin b / sin i) - asin(sin a / sin i)] / pi. Over many orbits the
    longitude is uniform and independent of latitude, which multiplies that
    by the box's longitude width / 360. ``duty_fraction_simulated`` checks
    this by flying the orbit. Altitude does not enter.
    """
    s_i = math.sin(math.radians(inclination_deg))

    def cum(lat):
        x = max(-1.0, min(1.0, math.sin(math.radians(lat)) / s_i))
        return math.asin(x)

    lat_lo, lat_hi = region["lat"]
    lon_lo, lon_hi = region["lon"]
    return (cum(lat_hi) - cum(lat_lo)) / math.pi * ((lon_hi - lon_lo) % 360 or 360) / 360


def duty_fraction_simulated(region: dict, altitude_m: float, inclination_deg: float, *,
                            days: float = 60, dt_s: float = 5.0, samples: int = 4) -> float:
    """Fraction of time over the region, measured by flying orbits spread evenly in node and phase (check)."""
    return _duty(tuple(region["lat"]), tuple(region["lon"]), altitude_m, inclination_deg, days, dt_s, samples)


@lru_cache(maxsize=None)
def _duty(lat, lon, altitude_m, inclination_deg, days, dt_s, samples) -> float:
    # evenly spaced nodes and phases (golden-ratio steps) stand in for random orbits
    vals = [fraction_of_time_in_box(CircularOrbit(altitude_m, inclination_deg,
                                                  360.0 * k / samples, (360.0 * 0.6180339887 * k) % 360.0),
                                    lat, lon, duration_s=days * 86400, dt_s=dt_s)
            for k in range(samples)]
    return float(np.mean(vals))


def satellites_for_latitude(lat_deg: float, inclination_deg: float, swath_m: float,
                            years: float, overpasses: float, altitude_m: float,
                            passes_per_orbit: int) -> float:
    """Fractional number of satellites to give ``overpasses`` mean looks on the
    circle of latitude ``lat_deg`` within ``years``."""
    i, phi = math.radians(inclination_deg), math.radians(lat_deg)
    sin_az = math.cos(i) / math.cos(phi)
    if sin_az >= 1:
        return math.inf
    cos_az = math.sqrt(1 - sin_az**2)
    circ = H.latitude_circumference(lat_deg)
    py = H.passes_per_year(altitude_m, passes_per_orbit)
    return circ * cos_az * overpasses / (swath_m * py * years)


def size_region(platform: H.LidarPlatform, resolution_m: float, years: float, *,
                region: dict = INDIA_BOX, p_obs: float = 0.8, cloud_fraction: float = 0.55,
                overlap: str = "random", peak_power_ratio: float = 1.0,
                passes_per_orbit: int = 1, inclinations=None) -> RegionalResult:
    """Smallest inclined constellation that maps ``region`` in ``years``."""
    lat_lo, lat_hi = region["lat"]
    lat_check = min(abs(lat_lo), abs(lat_hi)) if lat_lo * lat_hi > 0 else 0.0
    i_min = min(90, math.ceil(max(abs(lat_lo), abs(lat_hi)) + 0.5))   # polar shell for regions reaching a pole
    if inclinations is None:
        inclinations = range(i_min, 91)
    n_o = (H.overpasses_needed_random if overlap == "random" else H.overpasses_needed)(p_obs, cloud_fraction)
    s0 = H.swath_width(platform, resolution_m)
    best = None
    for inc in inclinations:
        f = duty_fraction(region, platform.altitude_m, inc) if peak_power_ratio > 1 else 1.0
        boost = min(1 / f, peak_power_ratio) if peak_power_ratio > 1 else 1.0
        s = s0 * boost
        need = max(satellites_for_latitude(lat, inc, s, years, n_o, platform.altitude_m, passes_per_orbit)
                   for lat in (lat_check, lat_lo, lat_hi) if abs(lat) < inc)
        n = math.ceil(need - 1e-9)
        cand = RegionalResult(n, inc, s, f, boost, n_o)
        if best is None or n < best.satellites:
            best = cand
    if max(abs(lat_lo), abs(lat_hi)) >= 60:
        # Near the poles a polar + inclined mix (Hancock's global layout) can beat a
        # single shell. Its duty boost uses a polar orbit's time over the region
        # (exact for a whole hemisphere, approximate otherwise).
        f = duty_fraction(region, platform.altitude_m, 90) if peak_power_ratio > 1 else 1.0
        boost = min(1 / f, peak_power_ratio) if peak_power_ratio > 1 else 1.0
        mix = H.best_constellation(s0 * boost, years, altitude_m=platform.altitude_m, p_obs=p_obs,
                                   cloud_fraction=cloud_fraction, passes_per_orbit=passes_per_orbit,
                                   overlap="random" if overlap == "random" else "none")
        if mix.total < best.satellites:
            best = RegionalResult(mix.total, mix.inclination_deg, s0 * boost, f, boost, n_o, mix.n_polar)
    return best
