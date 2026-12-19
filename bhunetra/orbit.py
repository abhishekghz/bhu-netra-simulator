"""Module A (numerical): orbits, ground tracks and measured coverage.

Hancock et al.'s sizing assumes swaths never overlap. This module checks that
by flying real (circular, J2-perturbed) orbits and counting how many times
each point on a circle of latitude is actually covered.

Model
-----
* Circular orbits; secular J2 drift of the node, perigee and mean anomaly.
* Earth rotates at a constant rate; spherical Earth for ground tracks.
* A swath of width s (perpendicular to the track) covers s / |cos(az)| of a
  circle of latitude, where az is the track azimuth at that latitude.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from .constants import J2, MU_EARTH, OMEGA_EARTH, R_EARTH_EQ, R_EARTH_MEAN


@dataclass(frozen=True)
class CircularOrbit:
    altitude_m: float
    inclination_deg: float
    raan_deg: float = 0.0        # right ascension of the ascending node at t=0
    u0_deg: float = 0.0          # argument of latitude at t=0

    @property
    def a(self) -> float:
        return R_EARTH_MEAN + self.altitude_m

    @property
    def n(self) -> float:
        return math.sqrt(MU_EARTH / self.a**3)

    @property
    def _j2k(self) -> float:
        return 1.5 * J2 * (R_EARTH_EQ / self.a) ** 2

    @property
    def raan_rate(self) -> float:
        """Nodal precession [rad/s]."""
        return -self._j2k * self.n * math.cos(math.radians(self.inclination_deg))

    @property
    def u_rate(self) -> float:
        """Rate of the argument of latitude [rad/s] (mean motion + J2 terms)."""
        ci2 = math.cos(math.radians(self.inclination_deg)) ** 2
        return self.n * (1 + 0.5 * self._j2k * (5 * ci2 - 1) + 0.5 * self._j2k * (3 * ci2 - 1))

    @property
    def period(self) -> float:
        return 2 * math.pi / self.u_rate

    def ground_track(self, t):
        """Geocentric latitude and longitude [deg] at times t [s]."""
        t = np.asarray(t, dtype=float)
        i = math.radians(self.inclination_deg)
        u = math.radians(self.u0_deg) + self.u_rate * t
        raan = math.radians(self.raan_deg) + self.raan_rate * t
        lat = np.arcsin(np.sin(u) * math.sin(i))
        lon = raan + np.arctan2(math.cos(i) * np.sin(u), np.cos(u)) - OMEGA_EARTH * t
        return np.degrees(lat), (np.degrees(lon) + 180) % 360 - 180


def sun_synchronous_inclination(altitude_m: float) -> float:
    """Inclination [deg] whose node precesses once per year (sun-synchronous)."""
    target = 2 * math.pi / (365.2422 * 86400)
    a = R_EARTH_MEAN + altitude_m
    n = math.sqrt(MU_EARTH / a**3)
    cos_i = -target / (1.5 * J2 * (R_EARTH_EQ / a) ** 2 * n)
    return math.degrees(math.acos(cos_i))


def walker(total: int, planes: int, phasing: int, altitude_m: float,
           inclination_deg: float, raan_spread_deg: float = 360.0) -> list[CircularOrbit]:
    """Walker constellation i:t/p/f. Use raan_spread_deg=180 for a Walker-star (polar)."""
    per_plane = total // planes
    sats = []
    for p in range(planes):
        for k in range(per_plane):
            raan = raan_spread_deg * p / planes
            u0 = 360.0 * k / per_plane + 360.0 * phasing * p / total
            sats.append(CircularOrbit(altitude_m, inclination_deg, raan, u0))
    return sats


def latitude_crossings(orbit: CircularOrbit, lat_deg: float, duration_s: float,
                       which: str = "both"):
    """Times [s], longitudes [rad] and track azimuth cosines where the ground
    track crosses ``lat_deg`` within ``duration_s``.

    ``which`` = "both", "ascending" (northbound) or "descending".
    """
    i = math.radians(orbit.inclination_deg)
    phi = math.radians(lat_deg)
    if abs(math.sin(phi)) > math.sin(i):
        return np.empty(0), np.empty(0), np.empty(0)
    u_a = math.asin(math.sin(phi) / math.sin(i))          # ascending crossing
    branches = {"ascending": [u_a], "descending": [math.pi - u_a], "both": [u_a, math.pi - u_a]}[which]
    u0 = math.radians(orbit.u0_deg)
    times = []
    for ub in branches:
        first = ((ub - u0) % (2 * math.pi)) / orbit.u_rate
        times.append(np.arange(first, duration_s, 2 * math.pi / orbit.u_rate))
    t = np.sort(np.concatenate(times))
    u = u0 + orbit.u_rate * t
    raan = math.radians(orbit.raan_deg) + orbit.raan_rate * t
    lon = raan + np.arctan2(math.cos(i) * np.sin(u), np.cos(u)) - OMEGA_EARTH * t
    # azimuth of the ground track (inertial approximation): sin(az) = cos(i)/cos(phi)
    sin_az = min(1.0, math.cos(i) / math.cos(phi))
    cos_az = math.sqrt(max(1e-12, 1 - sin_az**2))
    return t, np.mod(lon, 2 * math.pi), np.full(t.shape, cos_az)


def latitude_multiplicity(orbits, lat_deg: float, swath_m: float, duration_s: float,
                          n_bins: int | None = None, which: str = "both") -> np.ndarray:
    """How many times each of ``n_bins`` equal cells on the latitude circle is covered.

    By default the cells are a tenth of the swath wide. Interval ends are
    rounded to the nearest cell edge, so the covered length is unbiased.
    """
    circ = 2 * math.pi * R_EARTH_MEAN * math.cos(math.radians(lat_deg))
    if n_bins is None:
        n_bins = int(min(2e8, math.ceil(circ / (swath_m / 10))))
    diff = np.zeros(n_bins + 1, dtype=np.int32)
    for o in orbits:
        _, lon, cos_az = latitude_crossings(o, lat_deg, duration_s, which)
        if lon.size == 0:
            continue
        half = (swath_m / cos_az / 2) / circ * n_bins     # half-width in bins
        centre = lon / (2 * math.pi) * n_bins
        start = np.rint(centre - half).astype(np.int64)
        stop = np.rint(centre + half).astype(np.int64)
        length = np.minimum(stop - start, n_bins)
        s0 = np.mod(start, n_bins)
        e0 = s0 + length
        wraps = e0 > n_bins
        np.add.at(diff, s0, 1)
        np.add.at(diff, np.where(wraps, n_bins, e0), -1)
        np.add.at(diff, np.zeros(int(wraps.sum()), dtype=np.int64), 1)   # wrapped part starts at 0
        np.add.at(diff, e0[wraps] - n_bins, -1)
    return np.cumsum(diff[:-1])


def cloud_free_probability(multiplicity: np.ndarray, cloud_fraction: float) -> np.ndarray:
    """P(at least one cloud-free look) for each cell, given its number of looks."""
    return 1.0 - cloud_fraction ** multiplicity


def fraction_of_time_in_box(orbit: CircularOrbit, lat_range, lon_range, *,
                            duration_s: float = 30 * 86400, dt_s: float = 10.0) -> float:
    """Fraction of time the sub-satellite point lies inside a lat/lon box."""
    t = np.arange(0, duration_s, dt_s)
    lat, lon = orbit.ground_track(t)
    inside = ((lat >= lat_range[0]) & (lat <= lat_range[1])
              & (lon >= lon_range[0]) & (lon <= lon_range[1]))
    return float(inside.mean())


def random_constellation(n: int, altitude_m: float, inclination_deg: float,
                         rng: np.random.Generator | None = None) -> list[CircularOrbit]:
    """``n`` satellites with random nodes and phases (no designed spacing).

    Averaging coverage over many such draws gives a geometry-independent
    estimate, free of the ground-track resonances a single regular pattern can hit.
    """
    rng = rng or np.random.default_rng()
    raan = rng.uniform(0, 360, n)
    u0 = rng.uniform(0, 360, n)
    return [CircularOrbit(altitude_m, inclination_deg, float(a), float(b)) for a, b in zip(raan, u0)]
