"""Outside data (LAS, TLE), the detector slot, the mission simulation and the command line."""
import json
import math
from datetime import datetime, timezone

import numpy as np
import pytest

from bhunetra import data as D
from bhunetra import detector as Det
from bhunetra import drone as Dr
from bhunetra import mission as M
from bhunetra.__main__ import main


def test_las_round_trip(tmp_path):
    rng = np.random.default_rng()
    P = dict(x=rng.uniform(5e5, 5e5 + 100, 500), y=rng.uniform(2.9e6, 2.9e6 + 100, 500), z=rng.uniform(50, 80, 500),
             cls=rng.integers(0, 10, 500))
    D.write_las(tmp_path / "p.las", P)
    Q = D.read_points(tmp_path / "p.las")
    for k in "xyz":
        assert np.abs(Q[k] - P[k]).max() < 6e-4  # millimetre scale
    assert (Q["cls"] == P["cls"]).all()


def test_text_points(tmp_path):
    (tmp_path / "p.csv").write_text("x,y,z,class\n1,2,3,2\n4,5,6,1\n")
    Q = D.read_points(tmp_path / "p.csv")
    assert Q["x"].tolist() == [1, 4] and Q["cls"].tolist() == [2, 1]


def test_tle_walker_flies_like_the_design():
    """A Walker constellation written as TLE and read back gives the same looks."""
    sc = M.india_watch(N=12)
    t = datetime(2026, 12, 20, 6, tzinfo=timezone.utc)
    el = M._elements(sc)
    sats = [dict(name=f"S{k}", h=550.0, inc=45.0, raan=math.degrees(el["raan"][k]) + D._gmst_deg(t),
                 M=math.degrees(el["u0"][k])) for k in range(12)]
    tle = D.read_tle(D.write_tle(sats, t), start=t)
    assert abs(tle[0]["h"] - 550) < 1e-3
    sc2 = M.scenario("from TLE", M.SITES_INDIA, sats=tle)
    a, b = M.simulate(sc, 1), M.simulate(sc2, 1)
    assert (a["looks"] == b["looks"]).all()


def test_india_revisit_flown_matches_formula():
    r = M.simulate(M.india_watch(), 4)
    ratio = r["revisit_flown_h"] / r["revisit_formula_h"]
    assert np.all(np.abs(ratio - 1) < 0.15), ratio
    assert (r["found"] > 0).all() and r["downlinks"] > 0


def test_evaluate_counts():
    truth = dict(x=np.array([0.0, 10.0, 20.0]), y=np.zeros(3))
    dets = [dict(x=0.5, y=0, score=0.9), dict(x=10.2, y=0.1, score=0.8), dict(x=50, y=50, score=0.7)]
    ev = Det.evaluate(dets, truth, area_m2=1e6)
    assert (ev["tp"], ev["fp"], ev["fn"]) == (2, 1, 1)
    assert ev["pd"] == pytest.approx(2 / 3) and ev["far_per_km2"] == pytest.approx(1.0)


def _plot():
    rng = np.random.default_rng()
    sc = Dr.drone_scene(size=100, cover=0.3, objects=24, nets=0, rng=rng)
    P = Dr.drone_points(sc, 30, 0.6, rng=rng)
    truth = dict(x=np.array([o["x"] for o in sc["objs"] if o["cls"] == "vehicle"]),
                 y=np.array([o["y"] for o in sc["objs"] if o["cls"] == "vehicle"]))
    return P, truth


def test_baseline_finds_open_vehicles():
    P, truth = _plot()
    ev = Det.evaluate(Det.Detector.load("baseline").detect(P), truth, 1e4)
    assert ev["pd"] >= 0.6


def test_onnx_model_slot():
    pytest.importorskip("onnxruntime")
    from pathlib import Path
    model = Path(__file__).resolve().parent.parent / "examples" / "models" / "hag_cnn.onnx"
    P, truth = _plot()
    det = Det.Detector.load(model)
    assert det.spec.chip == 16
    ev = Det.evaluate(det.detect(P), truth, 1e4)
    assert ev["pd"] >= 0.5


def test_python_model_slot(tmp_path):
    (tmp_path / "m.py").write_text("import numpy as np\ndef predict(x):\n    return (x[:, 0, 6:10, 6:10] > 0.8).mean((1, 2))[:, None]\n")
    (tmp_path / "m.json").write_text(json.dumps(dict(channels=["hag"], chip=16, stride=2, threshold=0.6)))
    P, truth = _plot()
    ev = Det.evaluate(Det.Detector.load(tmp_path / "m.py").detect(P), truth, 1e4)
    assert ev["pd"] >= 0.5


def test_command_line(tmp_path, capsys):
    main(["demo", str(tmp_path), "--size", "60", "--objects", "8", "--density", "15"])
    main(["detect", str(tmp_path / "points.las"), "--truth", str(tmp_path / "truth.csv"), "--json", str(tmp_path / "d.json")])
    assert json.loads((tmp_path / "d.json").read_text())["kind"] == "bhunetra-detector"
    main(["simulate", "border", "--days", "0.5", "--tle", str(tmp_path / "satellites.tle")])
    main(["distance", "--h", "550", "--el", "40"])
    out = capsys.readouterr().out
    assert "Rann of Kutch" in out and "distance 812.07 km" in out
