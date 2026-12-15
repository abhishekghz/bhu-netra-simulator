"""Module C (terrain map) and Module D (flood) building blocks.

The same algorithms as web/terrain.js:

* ``load_site``: a 6 km x 6 km real site (web/sites.js) built from Copernicus GLO-30,
  the Meta/WRI 1 m canopy height map and ESA WorldCover.
* ``ground_filter``: slope-based ground filter (after Vosselman 2000).
* ``priority_flood``: depression filling and flow directions (Barnes et al. 2014).
* ``hand``: drainage area, river channels and Height Above Nearest Drainage.
* ``flood_map``: cells under water when the river rises by ``stage`` metres.
"""
from __future__ import annotations

import base64
import heapq
import json
import math
import pathlib

import numpy as np

SITES_JS = pathlib.Path(__file__).resolve().parent.parent / "web" / "sites.js"


def load_site(key: str = "darbhanga", path: pathlib.Path | str = SITES_JS) -> dict:
    """Decode one site: ground (m above base), surf (m added by trees and buildings in GLO-30),
    cover (tree share 0-1), height (tree height, m) and lc (WorldCover class), each n x n."""
    text = pathlib.Path(path).read_text()
    data = json.loads(text[text.index("{"):text.rstrip().rstrip(";").rindex("}") + 1])
    s = data[key]
    n = s["n"]

    def raw(name, dtype):
        return np.frombuffer(base64.b64decode(s[name]), dtype=dtype).reshape(n, n)

    return {
        "key": key, "name": s["name"], "lat": s["lat"], "lon": s["lon"], "n": n, "res": s["res"],
        "base": s["base"], "facts": s["facts"],
        "ground": raw("ground", "<i2").astype(float) / 100,
        "surf": raw("surf", "u1").astype(float) / 10,
        "cover": raw("cover", "u1").astype(float) / 100,
        "height": raw("height", "u1").astype(float) / 5,
        "lc": raw("lc", "u1").copy(),
    }


def ground_filter(x, y, low, length, spacing, radius=90.0, slope=0.3, tol=0.5):
    """True for returns that are ground. A return is ground when it is no higher than the lowest
    return of any neighbouring cell plus ``slope`` times the distance, plus ``tol``."""
    x, y, low = map(np.asarray, (x, y, low))
    cell = max(spacing, 20.0)
    n = round(length / cell)
    ci = np.minimum(n - 1, (x // cell).astype(int))
    cj = np.minimum(n - 1, (y // cell).astype(int))
    mn = np.full((n, n), np.inf)
    np.minimum.at(mn, (cj, ci), low)
    r = max(1, math.ceil(radius / cell))
    lim = np.full((n, n), np.inf)
    pad = np.pad(mn, r, constant_values=np.inf)
    for b in range(-r, r + 1):
        for a in range(-r, r + 1):
            if a == 0 and b == 0:
                continue
            shifted = pad[r + b:r + b + n, r + a:r + a + n]
            lim = np.minimum(lim, shifted + slope * cell * math.hypot(a, b))
    return low <= (lim + tol)[cj, ci]


def priority_flood(z):
    """Fill depressions. Returns the filled surface, the downstream neighbour of each cell
    (-1 at the edge, flat index) and the order in which cells were reached from the edge."""
    z = np.asarray(z, dtype=float)
    n = z.shape[0]
    flat = z.ravel()
    filled = np.empty(n * n)
    down = np.full(n * n, -1, dtype=int)
    seen = np.zeros(n * n, dtype=bool)
    order = []
    heap = []
    seq = 0
    for j in range(n):
        for i in range(n):
            if i in (0, n - 1) or j in (0, n - 1):
                c = j * n + i
                seen[c] = True
                filled[c] = flat[c]
                heapq.heappush(heap, (flat[c], seq, c))
                seq += 1
    while heap:
        v, _, c = heapq.heappop(heap)
        order.append(c)
        i, j = c % n, c // n
        for b in (-1, 0, 1):
            for a in (-1, 0, 1):
                ii, jj = i + a, j + b
                if (a == 0 and b == 0) or ii < 0 or jj < 0 or ii >= n or jj >= n:
                    continue
                nb = jj * n + ii
                if seen[nb]:
                    continue
                seen[nb] = True
                filled[nb] = max(flat[nb], filled[c])
                down[nb] = c
                heapq.heappush(heap, (filled[nb], seq, nb))
                seq += 1
    return filled.reshape(n, n), down, np.array(order)


def hand(z, res, channel_km2=1.0):
    """Height above the nearest river channel, on the filled surface (so a hollow behind an
    embankment floods only once water tops it). Channels drain at least ``channel_km2``."""
    z = np.asarray(z, dtype=float)
    n = z.shape[0]
    filled, down, order = priority_flood(z)
    f = filled.ravel()
    acc = np.ones(n * n)
    for c in order[::-1]:
        if down[c] >= 0:
            acc[down[c]] += acc[c]
    thr = channel_km2 * 1e6 / (res * res)
    zc = np.empty(n * n)
    dist = np.zeros(n * n)
    for c in order:
        d = down[c]
        if acc[c] >= thr or d < 0:
            zc[c] = f[c]
        else:
            zc[c] = zc[d]
            step = 1.0 if (c - d) % n == 0 or abs(c - d) == 1 else math.sqrt(2)
            dist[c] = dist[d] + res * step
    return {"hand": (f - zc).reshape(n, n), "channel": (acc >= thr).reshape(n, n),
            "area_cells": acc.reshape(n, n), "dist": dist.reshape(n, n), "filled": filled}


def flood_map(h, stage):
    """Cells under water when the river rises by ``stage`` metres."""
    return np.asarray(h["hand"] if isinstance(h, dict) else h) < stage


def iou(a, b):
    """Overlap of two flood maps: shared area / combined area (1 = identical)."""
    a, b = np.asarray(a, bool), np.asarray(b, bool)
    u = np.logical_or(a, b).sum()
    return float(np.logical_and(a, b).sum() / u) if u else 1.0
