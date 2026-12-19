"""Module A: constellation sizing (analytic and numerical) and regional sizing."""
import math

import numpy as np
import pytest

from bhunetra import hancock as H
from bhunetra import orbit as O
from bhunetra import regional as RG

YEAR = 3.154e7


# ---------------------------------------------------- Hancock et al. (2021)

def test_table3_reproduced_exactly():
    got = H.table3()
    wrong = {k: (got[k].total, v) for k, v in H.HANCOCK_TABLE3.items() if got[k].total != v}
    assert not wrong, wrong


def test_best_inclination_is_about_45_degrees():
    # Paper: "decrease as the inclination of the inclined satellites approaches 45 deg"
    for c in H.table3().values():
        assert 40 <= c.inclination_deg <= 50


def test_energy_swath_and_min_resolution_match_paper():
    p = H.LidarPlatform()
    assert H.energy_per_shot(p) == pytest.approx(5.0e-3, rel=0.01)       # GEDI 5 mJ coverage beam
    assert H.swath_width(p, 30) == pytest.approx(300, rel=0.01)          # "swath width of 300 m"
    assert H.min_resolution(p) == pytest.approx(3.0, rel=0.02)           # "finest resolution of 3 m"
    assert H.swath_width(H.HANCOCK_REFERENCE, 30) == pytest.approx(299.5, abs=0.1)


def test_cloud_free_overpasses():
    assert H.overpasses_needed(0.8, 0.55) == pytest.approx(2.7, abs=0.01)   # "at least 2.7 overpasses"
    assert H.overpasses_needed_random(0.8, 0.55) == pytest.approx(3.58, abs=0.01)


def test_latitude_circumference_and_period():
    assert H.latitude_circumference(0) == pytest.approx(2 * math.pi * 6378e3)
    assert H.latitude_circumference(90) == pytest.approx(0, abs=1e-6)
    assert H.orbit_period(405e3) == pytest.approx(5551, abs=2)


# ---------------------------------------------------- orbit simulation

def test_time_below_latitude_matches_analytic():
    o = O.CircularOrbit(405e3, 45)
    lat, _ = o.ground_track(np.arange(0, 10 * 86400, 5.0))
    for phi in (10, 30, 44):
        expected = 2 / math.pi * math.asin(math.sin(math.radians(phi)) / math.sin(math.radians(45)))
        assert (np.abs(lat) < phi).mean() == pytest.approx(expected, abs=0.005)


def test_sun_synchronous_inclination():
    assert O.sun_synchronous_inclination(405e3) == pytest.approx(97.0, abs=0.1)


def test_single_satellite_coverage_is_unbiased():
    o = O.CircularOrbit(405e3, 45)
    m = O.latitude_multiplicity([o], 0, 300, YEAR, which="ascending")
    passes = YEAR / o.period
    expected = passes * (300 / math.sin(math.radians(45))) / (2 * math.pi * 6371e3)
    assert m.mean() == pytest.approx(expected, rel=0.002)


def test_overlap_follows_random_model():
    """Real orbits overlap roughly at random: P_clear ~ 1 - exp(-lambda (1 - c))."""
    lam, p_sim = 0.0, 0.0
    for _ in range(6):
        m = O.latitude_multiplicity(O.random_constellation(12, 405e3, 45), 0, 300, 3 * YEAR, which="ascending")
        lam += m.mean() / 6
        p_sim += O.cloud_free_probability(m, 0.55).mean() / 6
    assert p_sim == pytest.approx(1 - math.exp(-lam * 0.45), abs=0.04)
    assert p_sim < 1 - 0.55 ** lam          # the no-overlap formula is optimistic


def test_hancock_design_misses_target_on_real_orbits():
    """The 12-satellite design (5 yr, 30 m) gives < 80 % cloud-free at the equator."""
    rng = np.random.default_rng()
    vals = []
    for _ in range(6):
        sats = O.random_constellation(9, 405e3, 90, rng) + O.random_constellation(3, 405e3, 45, rng)
        m = O.latitude_multiplicity(sats, 0, 299.5, 5 * YEAR, which="ascending")
        vals.append(O.cloud_free_probability(m, 0.55).mean())
    assert np.mean(vals) < 0.78


# ---------------------------------------------------- regional (India)

def test_india_regional_sizing_regression():
    r = RG.size_region(H.HANCOCK_REFERENCE, 30, 1, overlap="random", inclinations=range(38, 61, 2))
    assert (r.satellites, r.inclination_deg) == (51, 38)


def test_india_regional_sizing_meets_target_in_simulation():
    r = RG.size_region(H.HANCOCK_REFERENCE, 30, 1, overlap="random", inclinations=[38])
    rng = np.random.default_rng()
    vals = []
    for _ in range(6):
        sats = O.random_constellation(r.satellites, 405e3, 38, rng)
        m = O.latitude_multiplicity(sats, 8.0, r.swath_m, YEAR, which="ascending")
        vals.append(O.cloud_free_probability(m, 0.55).mean())
    assert np.mean(vals) >= 0.79


def test_duty_fraction_india():
    f = RG.duty_fraction(RG.INDIA_BOX, 405e3, 38)
    assert 0.02 < f < 0.04


def test_duty_fraction_analytic_matches_simulation():
    for inc in (38, 50, 70):
        a = RG.duty_fraction(RG.INDIA_BOX, 405e3, inc)
        m = RG.duty_fraction_simulated(RG.INDIA_BOX, 405e3, inc)
        assert abs(a - m) / a < 0.05
