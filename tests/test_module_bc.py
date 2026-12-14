"""Module B (link budget) and Module C (geolocation) checks."""
import math

import numpy as np
import pytest

from bhunetra import geolocation as G
from bhunetra import hancock as H
from bhunetra import linkbudget as L


# ---------------------------------------------------- Module B

def test_table2_photon_count():
    # Hancock Table 2: 0.281 fJ = 1505 photons at 1064 nm
    assert L.photons(0.281e-15, 1064e-9) == pytest.approx(1505, abs=1)


def test_lidar_equation_matches_hancock_eq_2_1():
    p = H.LidarPlatform()
    sensor = L.LidarSensor(shot_energy_j=H.energy_per_shot(p), optics_transmission=1.0)
    scene = L.Scene(reflectance=0.4, transmittance=0.8)
    n = L.signal_photons(sensor, scene, geometry_factor=2 * math.pi)
    assert n == pytest.approx(L.photons(p.detected_energy_j, 1064e-9), rel=1e-6)


def test_footprint_is_gedi_like():
    assert L.footprint_diameter(L.LidarSensor()) == pytest.approx(22.7, abs=0.2)


def test_night_beats_day():
    s = L.LidarSensor()
    night = L.link_budget(s, L.Scene())
    day = L.link_budget(s, L.Scene(sun_zenith_deg=30))
    assert night.noise_rate_hz == pytest.approx(s.dark_count_hz)
    assert day.noise_rate_hz > 100 * night.noise_rate_hz
    assert night.detection_probability >= day.detection_probability
    assert night.false_alarm_per_gate <= 0.01 and day.false_alarm_per_gate <= 0.01


def test_slope_degrades_range_precision():
    s = L.LidarSensor()
    flat = L.link_budget(s, L.Scene(slope_deg=0)).range_precision_m
    steep = L.link_budget(s, L.Scene(slope_deg=20)).range_precision_m
    assert flat < 0.1 and steep > 1.0


# ---------------------------------------------------- Module C (deck's worked example)

def test_worked_example_numbers():
    assert float(G.time_from_range(500e3)) == pytest.approx(3.336e-3, rel=1e-3)   # 3.3 ms
    assert float(G.range_from_time(1e-9)) == pytest.approx(0.15, rel=0.01)        # 15 cm
    assert 500e3 * G.ARCSEC == pytest.approx(2.42, abs=0.01)                      # 2.4 m


def test_ecef_roundtrip():
    lat, lon, h = 26.85, 80.95, 123.4
    back = G.ecef_to_geodetic(G.geodetic_to_ecef(lat, lon, h))
    assert np.allclose(back, (lat, lon, h), atol=(1e-9, 1e-9, 1e-3))


def test_geolocate_nadir():
    e, n, u = G.local_enu_basis(20.0, 78.0)
    ground = G.geodetic_to_ecef(20.0, 78.0, 0.0)
    sat = ground + 500e3 * u
    p = G.geolocate(sat, -u, 500e3)
    assert np.allclose(p, ground, atol=1e-6)


@pytest.mark.parametrize("slope", [0.0, 10.0])
def test_monte_carlo_matches_error_budget(slope):
    kw = dict(sigma_time_s=1e-9, sigma_pointing_rad=G.ARCSEC, sigma_position_m=0.05)
    east, north, up = G.monte_carlo_errors(20.0, 78.0, 500e3, slope_deg=slope, **kw)
    budget = G.error_budget(500e3, float(G.range_from_time(1e-9)), G.ARCSEC, 0.05, slope)
    assert north.std() == pytest.approx(budget.horizontal_m, rel=0.05)
    assert up.std() == pytest.approx(budget.vertical_m, rel=0.08)


def test_beam_sensitivity_is_lower_by_day():
    s = L.LidarSensor()
    night = L.beam_sensitivity(s, L.Scene())
    day = L.beam_sensitivity(s, L.Scene(sun_zenith_deg=30))
    assert 0.95 < day < night < 1.0


def test_cloud_optical_depth_attenuates_two_way():
    from bhunetra.linkbudget import LidarSensor, Scene, signal_photons
    clear = signal_photons(LidarSensor(), Scene())
    hazy = signal_photons(LidarSensor(), Scene(cloud_optical_depth=1.0))
    assert abs(hazy / clear - math.exp(-2)) < 1e-12
