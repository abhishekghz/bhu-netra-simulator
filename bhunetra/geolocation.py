"""Module C (core): from a timed laser return to a geo-referenced 3D point.

    range       R = c * dt / 2
    3D point    P = P_sat + R * d_hat        (ECEF, metres)
    geodetic    (lat, lon, height) on WGS84

plus an error budget for how timing, pointing and orbit-position errors turn
into horizontal and vertical errors on the ground, checked by Monte Carlo.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from .constants import C_LIGHT

WGS84_A = 6_378_137.0
WGS84_F = 1 / 298.257_223_563
WGS84_E2 = WGS84_F * (2 - WGS84_F)
ARCSEC = math.pi / (180 * 3600)


def range_from_time(dt_s):
    """One-way range [m] from round-trip time [s]."""
    return C_LIGHT * np.asarray(dt_s) / 2


def time_from_range(range_m):
    """Round-trip time [s] for a one-way range [m]."""
    return 2 * np.asarray(range_m) / C_LIGHT


def geodetic_to_ecef(lat_deg, lon_deg, h_m):
    lat, lon = np.radians(lat_deg), np.radians(lon_deg)
    n = WGS84_A / np.sqrt(1 - WGS84_E2 * np.sin(lat) ** 2)
    x = (n + h_m) * np.cos(lat) * np.cos(lon)
    y = (n + h_m) * np.cos(lat) * np.sin(lon)
    z = (n * (1 - WGS84_E2) + h_m) * np.sin(lat)
    return np.stack([x, y, z], axis=-1)


def ecef_to_geodetic(xyz):
    """ECEF [m] -> (lat_deg, lon_deg, h_m), iterative (converges to < 1 mm)."""
    xyz = np.asarray(xyz, dtype=float)
    x, y, z = xyz[..., 0], xyz[..., 1], xyz[..., 2]
    lon = np.arctan2(y, x)
    p = np.hypot(x, y)
    lat = np.arctan2(z, p * (1 - WGS84_E2))
    for _ in range(8):
        n = WGS84_A / np.sqrt(1 - WGS84_E2 * np.sin(lat) ** 2)
        h = p / np.cos(lat) - n
        lat = np.arctan2(z, p * (1 - WGS84_E2 * n / (n + h)))
    n = WGS84_A / np.sqrt(1 - WGS84_E2 * np.sin(lat) ** 2)
    h = p / np.cos(lat) - n
    return np.degrees(lat), np.degrees(lon), h


def local_enu_basis(lat_deg, lon_deg):
    """Unit East, North, Up vectors (ECEF) at a geodetic location."""
    lat, lon = math.radians(lat_deg), math.radians(lon_deg)
    e = np.array([-math.sin(lon), math.cos(lon), 0.0])
    n = np.array([-math.sin(lat) * math.cos(lon), -math.sin(lat) * math.sin(lon), math.cos(lat)])
    u = np.array([math.cos(lat) * math.cos(lon), math.cos(lat) * math.sin(lon), math.sin(lat)])
    return e, n, u


def geolocate(sat_ecef, pointing_unit, range_m):
    """P = P_sat + R * d_hat. Works on single points or arrays."""
    d = np.asarray(pointing_unit, dtype=float)
    d = d / np.linalg.norm(d, axis=-1, keepdims=True)
    return np.asarray(sat_ecef, dtype=float) + np.asarray(range_m)[..., None] * d


@dataclass(frozen=True)
class GeolocationError:
    horizontal_m: float   # 1-sigma, per horizontal axis (East or North)
    vertical_m: float     # 1-sigma height error


def error_budget(range_m: float, sigma_range_m: float, sigma_pointing_rad: float,
                 sigma_position_m: float, slope_deg: float = 0.0) -> GeolocationError:
    """1-sigma error of a near-nadir point, per horizontal axis and vertical.

    Pointing error moves the point sideways by R * sigma_theta. On flat ground
    that is a horizontal error only; on a slope it becomes a height error of
    (horizontal error) * tan(slope). Orbit-position error enters directly in
    every axis.
    """
    horiz = math.hypot(range_m * sigma_pointing_rad, sigma_position_m)
    vert = math.sqrt(sigma_range_m**2 + sigma_position_m**2
                     + (horiz * math.tan(math.radians(slope_deg))) ** 2)
    return GeolocationError(horiz, vert)


def monte_carlo_errors(lat_deg: float, lon_deg: float, altitude_m: float, *,
                       sigma_time_s: float, sigma_pointing_rad: float,
                       sigma_position_m: float, slope_deg: float = 0.0,
                       n: int = 20_000, seed: int = 1):
    """Simulate noisy measurements of one ground point; return (east, north, up) errors.

    The ground is a plane through the true point, tilted by ``slope_deg``
    (rising towards the East). Each trial perturbs the satellite position,
    the pointing direction and the timing, then intersects the noisy ray with
    the true ground, as the real instrument would: the measured point is
    P_sat' + R' d', with R' from the noisy round-trip time.
    """
    rng = np.random.default_rng(seed)
    e, nn, u = local_enu_basis(lat_deg, lon_deg)
    ground = geodetic_to_ecef(lat_deg, lon_deg, 0.0)
    sat = ground + altitude_m * u
    s = math.tan(math.radians(slope_deg))
    normal = u - s * e
    normal /= np.linalg.norm(normal)

    # true geometry (assumed by the processor) vs what happens
    sat_true = sat + rng.normal(0, sigma_position_m, (n, 3))     # where the sat really is
    d_known = -u                                                  # commanded pointing
    tilt = rng.normal(0, sigma_pointing_rad, (n, 2))
    d_true = d_known + tilt[:, :1] * e + tilt[:, 1:] * nn          # where the beam really goes
    d_true /= np.linalg.norm(d_true, axis=1, keepdims=True)
    # true range to the tilted ground plane
    r_true = ((ground - sat_true) @ normal) / (d_true @ normal)
    r_meas = range_from_time(time_from_range(r_true) + rng.normal(0, sigma_time_s, n))
    p_meas = geolocate(sat, d_known, r_meas)                       # processor uses nominal sat & pointing
    p_true = sat_true + r_true[:, None] * d_true                   # where the laser actually hit
    diff = p_meas - p_true
    east, north = diff @ e, diff @ nn                              # where the point is reported vs where it was
    # height error: reported height minus the true terrain height at the reported location
    rel = p_meas - ground
    up = rel @ u - s * (rel @ e)
    return east, north, up
