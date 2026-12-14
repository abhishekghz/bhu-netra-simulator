"""Module E: hidden-target detection (RQ3)."""
import math

import numpy as np

from bhunetra import hidden as E


def test_erf_approximation():
    for x in np.linspace(-4, 4, 81):
        assert abs(float(E.erf(x)) - math.erf(x)) < 2e-7


def test_target_fraction_limits_and_exact_value():
    xy = np.array([[30.0, 30.0]])
    big = E.HiddenTarget(200, 200, 2)
    assert E.target_fraction(xy, (30, 30), big, 10)[0] > 0.9999
    tiny = E.HiddenTarget(1e-6, 1e-6, 2)
    assert E.target_fraction(xy, (30, 30), tiny, 10)[0] < 1e-10
    # centred square of side 2.5 m under a 10 m footprint (sigma = 2.5 m): (2 Phi(0.5) - 1)^2
    sq = E.HiddenTarget(2.5, 2.5, 2)
    expect = math.erf(0.5 / math.sqrt(2)) ** 2
    assert abs(E.target_fraction(xy, (30, 30), sq, 10)[0] - expect) < 1e-6


def test_expected_counts_bookkeeping():
    scene = E.HiddenScene(canopy_cover=0, understory_fraction=0, prior_dem_error_m=0, ground_roughness_m=0.01)
    s = E.Sampling(photons_per_shot=1000, range_noise_m=0.01, noise_rate_hz=0)
    # open ground: essentially nothing in the band
    assert E.expected_band_counts(scene, s, np.array([0.0]))[0] < 1e-6
    # footprint fully on a 2.5 m target: every photon is in the band
    tgt = E.HiddenTarget(10, 10, 2.5)
    assert abs(E.expected_band_counts(scene, s, np.array([1.0]), target=tgt)[0] - 1000) < 1e-3
    # canopy stops 70 % of the light before it reaches the target
    c = E.expected_band_counts(E.HiddenScene(canopy_cover=0.7, understory_fraction=0, prior_dem_error_m=0),
                               s, np.array([1.0]), target=tgt)[0]
    assert abs(c - 300) < 1


def test_false_alarm_rate_is_calibrated():
    scene, s = E.HiddenScene(), E.Sampling()
    thr = E.cfar_threshold(scene, s, 0.05, n_tiles=600, rng=np.random.default_rng(10))
    rng = np.random.default_rng(11)
    fa = np.mean([E.simulate_tile(scene, s, None, rng).stats["z_max"] > thr for _ in range(600)])
    assert 0.025 < fa < 0.08


def test_detection_rises_with_target_size():
    scene, s = E.HiddenScene(), E.Sampling()
    thr = E.cfar_threshold(scene, s, 0.01, rng=np.random.default_rng(3))
    pd = [E.detection_probability(scene, s, E.HiddenTarget(L, L, 2.5), thr, n_tiles=120,
                                  rng=np.random.default_rng(4)) for L in (1, 6, 20)]
    assert pd[0] < 0.15 and pd[0] <= pd[1] <= pd[2] and pd[2] > 0.95


def test_smaller_footprint_reveals_smaller_targets():
    scene = E.HiddenScene()
    fine, _, _ = E.smallest_detectable(scene, E.Sampling(footprint_m=10, spacing_m=10), n_tiles=100)
    coarse, _, _ = E.smallest_detectable(scene, E.Sampling(footprint_m=30, spacing_m=30), n_tiles=100)
    assert fine is not None and coarse is not None and fine < coarse


def test_classifier_on_a_clear_target():
    st = E.classifier_study(E.HiddenScene(), E.Sampling(), E.HiddenTarget(12, 12, 2.5),
                            n_train=200, n_test=200)
    assert st["ai"]["f1"] > 0.9 and st["cfar"]["f1"] > 0.9
