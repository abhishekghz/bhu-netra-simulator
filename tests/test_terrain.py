"""Modules C and D: ground filter, depression filling, height above the river, real sites."""
import numpy as np

from bhunetra import terrain as T


def test_sites_decode():
    for key in ("darbhanga", "bahraich", "majuli"):
        s = T.load_site(key)
        assert s["ground"].shape == (200, 200)
        assert 0 <= s["cover"].min() and s["cover"].max() <= 1
        # the free DEM sits on the trees but below their tops
        assert 1 < s["facts"]["surf_over_trees"] < s["facts"]["tree_height"]


def test_bowl_fills_to_rim():
    n = 21
    j, i = np.mgrid[0:n, 0:n]
    r = np.hypot(i - 10, j - 10)
    z = np.where(r < 8, 0.1 * r, 5.0)
    filled, _, _ = T.priority_flood(z)
    assert np.allclose(filled[r < 8], 5.0)


def test_hand_on_v_valley():
    n, res = 61, 30.0
    j, i = np.mgrid[0:n, 0:n]
    z = 0.02 * np.abs(i - 30) * res + 0.0001 * j * res
    h = T.hand(z, res)
    assert abs(h["hand"][30, 40] - 6.0) < 0.12
    assert h["channel"][:, 30].sum() > 20


def test_ground_filter_removes_trees():
    rng = np.random.default_rng(4)
    L, sp = 1200.0, 30.0
    yy, xx = np.mgrid[15:L:sp, 15:L:sp]
    tree = rng.random(xx.shape) < 0.3
    low = 0.002 * xx + 10 * tree + 0.05 * rng.normal(size=xx.shape)
    g = T.ground_filter(xx.ravel(), yy.ravel(), low.ravel(), L, sp, tol=0.65)
    assert (g == ~tree.ravel()).mean() > 0.99


def test_flood_grows_with_stage():
    s = T.load_site("darbhanga")
    h = T.hand(s["ground"], s["res"])
    areas = [T.flood_map(h, st).sum() for st in (1, 2, 3)]
    assert areas[0] < areas[1] < areas[2]
    assert T.iou(T.flood_map(h, 2), T.flood_map(h, 2)) == 1.0
