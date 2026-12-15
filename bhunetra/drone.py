"""Tier-2 drone LiDAR target recognition (the Drone tab, web/drone.js).

A drone LiDAR scans a forest plot with hidden objects (vehicles, some under camouflage nets;
tents; people; bushes). The steps:

1. ``height_above_ground``: lowest return in 2 m cells, kept as ground if no higher than the
   neighbours allow (slope), then each point's height above that ground.
2. ``find_objects``: points between the ground and the tree crowns, grouped on a 0.5 m grid.
3. ``measure``: length, width, height, shape of the top and point density of each group.
4. ``train_softmax`` / ``classify``: a softmax-regression classifier on those features.

``run_atr`` trains on simulated plots and tests on new ones. Random numbers differ from the
browser version, so results agree statistically, not point by point.
"""
from __future__ import annotations

import math

import numpy as np
from scipy import ndimage

CLASSES = ("vehicle", "tent", "person", "bush")


def drone_scene(size=40.0, cover=0.6, objects=8, nets=0.5, seed=1):
    """Ground plane with gentle bumps, round tree crowns covering ``cover``, and objects."""
    rng = np.random.default_rng(seed)
    g = dict(a=rng.uniform(-0.03, 0.03), b=rng.uniform(-0.03, 0.03), p=rng.uniform(0, 6.3), q=rng.uniform(0, 6.3))
    objs = []
    tries = 0
    while len(objs) < objects and tries < 500:
        tries += 1
        cls = CLASSES[len(objs) % 4]
        x, y = rng.uniform(4, size - 4, 2)
        if any(math.hypot(o["x"] - x, o["y"] - y) < 7 for o in objs):
            continue
        o = dict(cls=cls, x=x, y=y, yaw=rng.uniform(0, math.pi), net=False, ridge=False)
        if cls == "vehicle":
            o.update(l=rng.uniform(3.5, 6), w=rng.uniform(1.6, 2.4), h=rng.uniform(1.5, 2.4), net=rng.random() < nets)
        elif cls == "tent":
            s = rng.uniform(2.2, 4.5)
            o.update(l=s, w=s * rng.uniform(0.6, 1), h=rng.uniform(1.3, 2.4), ridge=rng.random() < 0.5)
        elif cls == "person":
            o.update(l=0.5, w=0.5, h=rng.uniform(1.55, 1.85))
        else:
            o.update(l=rng.uniform(1.4, 4), w=rng.uniform(1.2, 3), h=rng.uniform(0.7, 1.8))
        objs.append(o)
    crowns, covered, tries = [], 0.0, 0
    while covered < cover * size * size and tries < 4000:
        tries += 1
        c = dict(r=rng.uniform(2.5, 4.5), x=rng.uniform(0, size), y=rng.uniform(0, size), top=rng.uniform(11, 16), base=rng.uniform(5, 7))
        if any(math.hypot(d["x"] - c["x"], d["y"] - c["y"]) < 0.8 * (d["r"] + c["r"]) for d in crowns):
            continue
        crowns.append(c)
        covered += math.pi * c["r"] ** 2 * 0.85
    return dict(W=size, g=g, objs=objs, crowns=crowns)


def ground_z(sc, x, y):
    g = sc["g"]
    return g["a"] * x + g["b"] * y + 0.15 * np.sin(x / 6 + g["p"]) * np.sin(y / 7 + g["q"])


def object_height(t, x, y, u):
    """Height of object ``t`` above the ground at points (x, y); ``u`` is a uniform random draw."""
    dx, dy = x - t["x"], y - t["y"]
    c, s = math.cos(t["yaw"]), math.sin(t["yaw"])
    a, b = dx * c + dy * s, -dx * s + dy * c
    if t["cls"] == "person":
        return np.where(np.hypot(a, b) < 0.25, t["h"], 0.0)
    if t["cls"] == "vehicle":
        body = np.where((abs(a) < t["l"] / 2) & (abs(b) < t["w"] / 2), t["h"], 0.0)
        if not t["net"]:
            return body
        out = np.maximum(abs(a) - t["l"] / 2, abs(b) - t["w"] / 2)  # net reaches the ground 1 m out
        net = (t["h"] + 0.2) * (1 - np.maximum(0, out)) * (0.9 + 0.1 * u)
        return np.where(out >= 1, 0.0, np.where(u < 0.33, body, net))
    if t["cls"] == "tent":
        fa, fb = abs(a) / (t["l"] / 2), abs(b) / (t["w"] / 2)
        h = t["h"] * (1 - fb) if t["ridge"] else t["h"] * (1 - np.maximum(fa, fb))
        return np.where((fa < 1) & (fb < 1), h, 0.0)
    e = (a / (t["l"] / 2)) ** 2 + (b / (t["w"] / 2)) ** 2
    return np.where(e < 1, t["h"] * np.sqrt(np.clip(1 - e, 0, 1)) * (0.55 + 0.45 * u), 0.0)


def drone_points(sc, density=50.0, closure=0.8, sigma=0.03, rng=None):
    """Returns x, y, z and kind (0 ground, 1 object, 2 crown) of every return."""
    rng = rng or np.random.default_rng(0)
    W = sc["W"]
    n = int(round(density * W * W))
    x, y = rng.random(n) * W, rng.random(n) * W
    gz = ground_z(sc, x, y)
    crown = np.full(n, -np.inf)
    for c in sc["crowns"]:
        d = np.hypot(x - c["x"], y - c["y"])
        zt = c["base"] + (c["top"] - c["base"]) * np.sqrt(np.clip(1 - (d / c["r"]) ** 2, 0, 1))
        crown = np.where(d < c["r"], np.maximum(crown, zt), crown)
    under = np.isfinite(crown)
    cz = gz[under] + crown[under] - rng.random(under.sum()) * 1.5
    passes = ~under | (rng.random(n) >= closure)
    h = np.zeros(n)
    u = rng.random(n)
    for t in sc["objs"]:
        h = np.maximum(h, object_height(t, x, y, u))
    lx, ly, lz = x[passes], y[passes], gz[passes] + h[passes]
    X = np.concatenate([x[under], lx])
    Y = np.concatenate([y[under], ly])
    Z = np.concatenate([cz, lz]) + sigma * rng.normal(size=len(X))
    K = np.concatenate([np.full(under.sum(), 2), (h[passes] > 0).astype(int)])
    return dict(x=X, y=Y, z=Z, kind=K)


def height_above_ground(P, W, cell=2.0, radius=4, slope=0.1, tol=0.25):
    m = math.ceil(W / cell)
    ci = np.minimum(m - 1, (P["x"] // cell).astype(int))
    cj = np.minimum(m - 1, (P["y"] // cell).astype(int))
    mn = np.full((m, m), np.inf)
    np.minimum.at(mn, (cj, ci), P["z"])
    lim = np.full((m, m), np.inf)
    pad = np.pad(mn, radius, constant_values=np.inf)
    for b in range(-radius, radius + 1):
        for a in range(-radius, radius + 1):
            if a or b:
                lim = np.minimum(lim, pad[radius + b:radius + b + m, radius + a:radius + a + m] + slope * cell * math.hypot(a, b))
    ok = mn <= lim + tol
    gz = np.zeros((m, m))
    for j in range(m):
        for i in range(m):
            for r in range(1, m + 1):
                win = ok[max(0, j - r):j + r + 1, max(0, i - r):i + r + 1]
                if win.any():
                    gz[j, i] = mn[max(0, j - r):j + r + 1, max(0, i - r):i + r + 1][win].mean()
                    break
    return P["z"] - gz[cj, ci]


def find_objects(P, hag, W, lo=0.25, hi=4.0, cell=0.5, min_pts=3):
    """Groups of points between the ground and the crowns (0.5 m cells, small gaps bridged)."""
    m = math.ceil(W / cell)
    sel = np.flatnonzero((hag > lo) & (hag < hi))
    ci = np.minimum(m - 1, (P["x"][sel] // cell).astype(int))
    cj = np.minimum(m - 1, (P["y"][sel] // cell).astype(int))
    occ = np.zeros((m, m), bool)
    occ[cj, ci] = True
    joined = ndimage.binary_dilation(occ, np.ones((3, 3), bool))  # bridge small gaps between cells
    lab, _ = ndimage.label(joined, np.ones((3, 3), bool))
    groups = {}
    for k, l in zip(sel, lab[cj, ci]):
        groups.setdefault(l, []).append(k)
    return [measure(P, hag, np.array(g)) for g in groups.values() if len(g) >= min_pts]


def measure(P, hag, pts):
    x, y, h = P["x"][pts], P["y"][pts], np.sort(hag[pts])
    mx, my = x.mean(), y.mean()
    dx, dy = x - mx, y - my
    ang = 0.5 * math.atan2(2 * (dx * dy).sum(), (dx * dx).sum() - (dy * dy).sum())
    a = dx * math.cos(ang) + dy * math.sin(ang)
    b = -dx * math.sin(ang) + dy * math.cos(ang)
    n = len(pts)
    ln, wd = max(a.max() - a.min(), 0.3), max(b.max() - b.min(), 0.3)
    top = h[int(0.95 * (n - 1))]
    upper = h[h > 0.8 * top]
    sd = math.sqrt(((upper - top) ** 2).mean()) if len(upper) else 0.0
    return dict(x=mx, y=my, len=ln, wid=wd, top=top, n=n, pts=pts,
                f=np.array([math.log(ln), math.log(wd), top, h.mean() / top, sd / top, math.log(n / (ln * wd))]))


def truth_of(sc, g, radius=2.5):
    best, d0 = None, radius
    for t in sc["objs"]:
        d = math.hypot(t["x"] - g["x"], t["y"] - g["y"])
        if d < d0:
            best, d0 = t, d
    return best


def train_softmax(X, y, k=4, iters=600, lr=0.5, l2=1e-3):
    X = np.asarray(X, float)
    y = np.asarray(y, int)
    mean, std = X.mean(0), X.std(0) + 1e-9
    Xs = np.hstack([(X - mean) / std, np.ones((len(X), 1))])
    W = np.zeros((k, Xs.shape[1]))
    Y = np.eye(k)[y]
    for _ in range(iters):
        z = Xs @ W.T
        p = np.exp(z - z.max(1, keepdims=True))
        p /= p.sum(1, keepdims=True)
        G = (p - Y).T @ Xs / len(X)
        G[:, :-1] += l2 * W[:, :-1]
        W -= lr * G
    return dict(W=W, mean=mean, std=std)


def classify(model, f):
    z = model["W"] @ np.append((np.asarray(f) - model["mean"]) / model["std"], 1.0)
    return int(np.argmax(z))


def run_atr(density=50.0, closure=0.8, cover=0.6, nets=0.5, train=20, test=10, seed=1):
    """Train on ``train`` plots, test on ``test`` new ones. Returns the confusion table (rows:
    true class; columns: predicted class, then 'not found'), accuracy and share found."""
    rng = np.random.default_rng(seed + 100)

    def scan(s):
        sc = drone_scene(cover=cover, nets=nets, seed=s)
        P = drone_points(sc, density, closure, rng=rng)
        G = find_objects(P, height_above_ground(P, sc["W"]), sc["W"])
        for g in G:
            t = truth_of(sc, g)
            g["truth"] = CLASSES.index(t["cls"]) if t else -1
        return sc, G

    X, y = [], []
    for s in range(train):
        for g in scan(seed * 1000 + s)[1]:
            if g["truth"] >= 0:
                X.append(g["f"])
                y.append(g["truth"])
    model = train_softmax(X, y)
    conf = np.zeros((4, 5), int)
    extra = 0
    for s in range(test):
        sc, G = scan(seed * 1000 + 500 + s)
        hit = set()
        for g in G:
            g["pred"] = classify(model, g["f"])
            if g["truth"] < 0:
                extra += 1
                continue
            t = id(truth_of(sc, g))
            if t in hit:
                continue
            hit.add(t)
            conf[g["truth"], g["pred"]] += 1
        for t in sc["objs"]:
            if id(t) not in hit:
                conf[CLASSES.index(t["cls"]), 4] += 1
    found = conf[:, :4].sum()
    return dict(confusion=conf, accuracy=np.trace(conf[:, :4]) / found if found else float("nan"),
                found=found / conf.sum(), false_objects=extra, n_train=len(X), model=model)
