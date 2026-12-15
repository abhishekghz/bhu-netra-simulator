"""Tier-2 drone LiDAR target recognition."""
import numpy as np

from bhunetra import drone as D


def _box_scene():
    return dict(W=20.0, g=dict(a=0, b=0, p=0, q=0), crowns=[],
                objs=[dict(cls="vehicle", x=10.0, y=10.0, yaw=0.4, l=5.0, w=2.0, h=2.0, net=False, ridge=False)])


def test_box_measured():
    sc = _box_scene()
    P = D.drone_points(sc, 50, 0, rng=np.random.default_rng(2))
    G = D.find_objects(P, D.height_above_ground(P, sc["W"]), sc["W"])
    assert len(G) == 1
    g = G[0]
    assert abs(g["len"] - 5) < 0.5 and abs(g["wid"] - 2) < 0.2 and abs(g["top"] - 2) < 0.2


def test_trees_stop_pulses():
    sc = D.drone_scene(cover=0.6, seed=3)
    P = D.drone_points(sc, 20, 0.8, rng=np.random.default_rng(1))
    crown = P["kind"] == 2
    assert 0.4 < crown.mean() < 0.75  # about 60 % of the pulses hit a crown first


def test_open_plots_all_found():
    r = D.run_atr(density=50, cover=0, closure=0, train=6, test=4)
    assert r["found"] == 1.0 and r["accuracy"] > 0.9


def test_softmax_separates_classes():
    rng = np.random.default_rng(0)
    X = np.vstack([rng.normal(m, 0.3, size=(50, 2)) for m in ([0, 0], [3, 0], [0, 3], [3, 3])])
    y = np.repeat(np.arange(4), 50)
    m = D.train_softmax(X, y)
    assert np.mean([D.classify(m, x) == t for x, t in zip(X, y)]) > 0.95
