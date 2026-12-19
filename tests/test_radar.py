"""Viewing geometry, revisit and the spaceborne radar."""
import math

import numpy as np

from bhunetra import orbit as O
from bhunetra import radar as R
from bhunetra.constants import C_LIGHT, R_EARTH_MEAN


def test_geometry():
    h = 500e3
    assert abs(R.slant_range(h, 90) - h) < 1e-6
    assert abs(R.slant_range(h, 0) - math.sqrt((R_EARTH_MEAN + h) ** 2 - R_EARTH_MEAN ** 2)) < 1e-6
    for eta in (5, 20, 40):  # the angles round-trip
        e = R.elevation_from_off_nadir(h, eta)
        assert abs(R.off_nadir_from_elevation(h, e) - eta) < 1e-9
        assert abs(R.incidence_from_off_nadir(h, eta) + e - 90) < 1e-9


def test_sar_resolution_and_noise():
    s = R.sar(693e3, **R.SAR_BANDS["C"])
    assert abs(s["slant_res_m"] - C_LIGHT / (2 * 56e6)) < 1e-9
    assert abs(s["azimuth_res_m"] - 12.3 / 2) < 1e-12
    assert s["nesz_db"] < -22  # Sentinel-1 specification: NESZ better than -22 dB
    # double the power: 3 dB better
    s2 = R.sar(693e3, **{**R.SAR_BANDS["C"], "power_w": 720})
    assert abs(s["nesz_db"] - s2["nesz_db"] - db2()) < 1e-9


def db2():
    return 10 * math.log10(2)


def test_foliage_loss_lower_frequency_passes_more():
    loss = [R.foliage_loss_two_way(f, 10, 35) for f in (5.405, 1.257, 0.435)]
    assert loss[0] > loss[1] > loss[2] > 0
    # the two pieces of the Weissberger model meet at 14 m
    assert abs(R.foliage_loss_one_way(1, 14) - 1.33 * 14 ** 0.588) < 0.05


def test_cfar_detection_against_simulation():
    rng = np.random.default_rng()
    scr, pfa, n = 3.0, 1e-2, 200_000
    clutter = rng.exponential(1.0, n)
    thr = np.quantile(clutter, 1 - pfa)
    target = rng.exponential(1.0 + scr, n)  # Swerling 1 target plus clutter
    pd = (target > thr).mean()
    assert abs(pd - R.detection_cfar(scr, pfa)) < 0.01


def test_revisit_matches_flown_orbits():
    h, inc, lat, width, n, days = 550e3, 45.0, 26.0, 50e3, 12, 20
    sats = O.random_constellation(n, h, inc)
    m = O.latitude_multiplicity(sats, lat, width, days * 86400, which="both")
    looks = m.mean()
    expected = n * R.looks_per_second(h, inc, lat, width) * days * 86400
    assert abs(looks - expected) / expected < 0.05
