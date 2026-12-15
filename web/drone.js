/* BHU-NETRA simulator: Tier-2 drone LiDAR target recognition (ATR).
 * A drone LiDAR scans a forest plot with hidden objects. The points are split into ground,
 * tree crowns and things in between; those are grouped into objects, measured, and a trained
 * classifier names each one: vehicle, tent, person or bush.
 * Browser: extends window.BHU. Node: require('./drone.js') after core.js.
 */
(function (root) {
  'use strict';
  const B = root.BHU || (typeof require !== 'undefined' ? require('./core.js') : null);
  const CLASSES = ['vehicle', 'tent', 'person', 'bush'];

  // ------------------------------------------------------------ the scene
  // o: {size, cover, seed, objects}; returns ground plane, crowns and objects
  function droneScene(o) {
    o = Object.assign({ size: 40, cover: 0.6, objects: 8, nets: 0.5, seed: 1 }, o || {});
    const rng = B.makeRng(o.seed), W = o.size;
    const g = { a: rng.uniform(-0.03, 0.03), b: rng.uniform(-0.03, 0.03), p: rng.uniform(0, 6.3), q: rng.uniform(0, 6.3) };
    const objs = [];
    for (let k = 0, tries = 0; k < o.objects && tries < 500; tries++) {
      const cls = CLASSES[k % 4], x = rng.uniform(4, W - 4), y = rng.uniform(4, W - 4);
      if (objs.some((b) => Math.hypot(b.x - x, b.y - y) < 7)) continue;
      const t = { cls, x, y, yaw: rng.uniform(0, Math.PI) };
      if (cls === 'vehicle') Object.assign(t, { l: rng.uniform(3.5, 6), w: rng.uniform(1.6, 2.4), h: rng.uniform(1.5, 2.4), net: rng.random() < o.nets });
      if (cls === 'tent') { const s = rng.uniform(2.2, 4.5); Object.assign(t, { l: s, w: s * rng.uniform(0.6, 1), h: rng.uniform(1.3, 2.4), ridge: rng.random() < 0.5 }); }
      if (cls === 'person') Object.assign(t, { l: 0.5, w: 0.5, h: rng.uniform(1.55, 1.85) });
      if (cls === 'bush') Object.assign(t, { l: rng.uniform(1.4, 4), w: rng.uniform(1.2, 3), h: rng.uniform(0.7, 1.8) });
      objs.push(t); k++;
    }
    const crowns = [];
    let covered = 0;
    for (let tries = 0; covered < o.cover * W * W && tries < 4000; tries++) {
      const r = rng.uniform(2.5, 4.5), c = { x: rng.uniform(0, W), y: rng.uniform(0, W), r, top: rng.uniform(11, 16), base: rng.uniform(5, 7) };
      if (crowns.some((d) => Math.hypot(d.x - c.x, d.y - c.y) < 0.8 * (d.r + c.r))) continue;
      crowns.push(c); covered += Math.PI * r * r * 0.85;
    }
    const cs = 5, m = Math.ceil(W / cs), grid = Array.from({ length: m * m }, () => []); // crowns near each 5 m cell
    crowns.forEach((c, k) => {
      for (let j = Math.max(0, Math.floor((c.y - c.r) / cs)); j <= Math.min(m - 1, Math.floor((c.y + c.r) / cs)); j++)
        for (let i = Math.max(0, Math.floor((c.x - c.r) / cs)); i <= Math.min(m - 1, Math.floor((c.x + c.r) / cs)); i++) grid[j * m + i].push(k);
    });
    return { W, g, objs, crowns, grid: { cs, m, cells: grid } };
  }
  const groundZ = (sc, x, y) => sc.g.a * x + sc.g.b * y + 0.15 * Math.sin(x / 6 + sc.g.p) * Math.sin(y / 7 + sc.g.q);
  // height of object t above the ground at (x, y); 0 outside; porous: a random depth into a bush
  function objectHeight(t, x, y, u) {
    const dx = x - t.x, dy = y - t.y, c = Math.cos(t.yaw), s = Math.sin(t.yaw);
    const a = dx * c + dy * s, b = -dx * s + dy * c;
    if (t.cls === 'person') return Math.hypot(a, b) < 0.25 ? t.h : 0;
    if (t.cls === 'vehicle') {
      const body = Math.abs(a) < t.l / 2 && Math.abs(b) < t.w / 2 ? t.h : 0;
      if (!t.net) return body;
      // a camouflage net draped over it, reaching the ground 1 m out; a third of the pulses pass through
      const out = Math.max(Math.abs(a) - t.l / 2, Math.abs(b) - t.w / 2);
      if (out >= 1) return 0;
      if (u < 0.33) return body;
      return (t.h + 0.2) * (1 - Math.max(0, out)) * (0.9 + 0.1 * u);
    }
    if (t.cls === 'tent') {
      const fa = Math.abs(a) / (t.l / 2), fb = Math.abs(b) / (t.w / 2);
      if (fa >= 1 || fb >= 1) return 0;
      return t.ridge ? t.h * (1 - fb) : t.h * (1 - Math.max(fa, fb)); // ridge tent or pyramid tent
    }
    const e = (a / (t.l / 2)) ** 2 + (b / (t.w / 2)) ** 2; // bush: a half ellipsoid of leaves
    return e < 1 ? t.h * Math.sqrt(1 - e) * (0.55 + 0.45 * u) : 0;
  }

  // ------------------------------------------------------------ the drone LiDAR
  // o: {density (pulses per m2), closure (share of pulses a crown stops), sigma}
  function dronePoints(sc, o, rng) {
    o = Object.assign({ density: 50, closure: 0.8, sigma: 0.03 }, o || {});
    const n = Math.round(o.density * sc.W * sc.W), x = [], y = [], z = [], kind = [];
    const put = (px, py, pz, k) => { x.push(px); y.push(py); z.push(pz + o.sigma * rng.normal()); kind.push(k); };
    for (let k = 0; k < n; k++) {
      const px = rng.random() * sc.W, py = rng.random() * sc.W, gz = groundZ(sc, px, py);
      let crown = null;
      const G = sc.grid, near = G.cells[Math.min(G.m - 1, Math.floor(py / G.cs)) * G.m + Math.min(G.m - 1, Math.floor(px / G.cs))];
      for (const q of near) { const c = sc.crowns[q], d = Math.hypot(px - c.x, py - c.y); if (d < c.r) { const zt = c.base + (c.top - c.base) * Math.sqrt(1 - (d / c.r) ** 2); if (!crown || zt > crown) crown = zt; } }
      if (crown !== null) { put(px, py, gz + crown - rng.random() * 1.5, 2); if (rng.random() < o.closure) continue; }
      let h = 0;
      for (const t of sc.objs) if (Math.abs(px - t.x) < 5 && Math.abs(py - t.y) < 5) h = Math.max(h, objectHeight(t, px, py, rng.random()));
      put(px, py, gz + h, h > 0 ? 1 : 0); // last return: object top or ground
    }
    return { x, y, z, kind, n: x.length };
  }

  // ------------------------------------------------------------ processing
  // 1. ground: lowest return in 2 m cells, kept if no higher than its neighbours allow (slope)
  function heightAboveGround(P, W) {
    const cs = 2, m = Math.ceil(W / cs), mn = new Float64Array(m * m).fill(Infinity), cell = new Int32Array(P.n);
    for (let k = 0; k < P.n; k++) { const c = Math.min(m - 1, Math.floor(P.y[k] / cs)) * m + Math.min(m - 1, Math.floor(P.x[k] / cs)); cell[k] = c; if (P.z[k] < mn[c]) mn[c] = P.z[k]; }
    const r = 4, gz = new Float64Array(m * m), ok = new Uint8Array(m * m);
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      let lim = Infinity;
      for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) { const ii = i + a, jj = j + b; if ((a || b) && ii >= 0 && jj >= 0 && ii < m && jj < m) lim = Math.min(lim, mn[jj * m + ii] + 0.1 * cs * Math.hypot(a, b)); }
      ok[j * m + i] = mn[j * m + i] <= lim + 0.25 ? 1 : 0;
    }
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) { // ground height: mean of nearby ground cells
      for (let rr = 1; rr <= m; rr++) {
        let s = 0, w = 0;
        for (let b = -rr; b <= rr; b++) for (let a = -rr; a <= rr; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < m && jj < m && ok[jj * m + ii]) { s += mn[jj * m + ii]; w++; } }
        if (w) { gz[j * m + i] = s / w; break; }
      }
    }
    const hag = new Float64Array(P.n);
    for (let k = 0; k < P.n; k++) hag[k] = P.z[k] - gz[cell[k]];
    return hag;
  }
  // 2. group the points between the ground and the crowns into objects (0.5 m cells, joined
  //    across one empty cell); 3. measure each group
  function findObjects(P, hag, W, o) {
    o = Object.assign({ lo: 0.25, hi: 4, cell: 0.5, minPts: 3 }, o || {});
    const m = Math.ceil(W / o.cell), lab = new Int32Array(m * m).fill(-1), occ = new Uint8Array(m * m), pts = [];
    for (let k = 0; k < P.n; k++) if (hag[k] > o.lo && hag[k] < o.hi) { pts.push(k); occ[Math.min(m - 1, Math.floor(P.y[k] / o.cell)) * m + Math.min(m - 1, Math.floor(P.x[k] / o.cell))] = 1; }
    let nl = 0;
    for (let c0 = 0; c0 < m * m; c0++) {
      if (!occ[c0] || lab[c0] >= 0) continue;
      const st = [c0]; lab[c0] = nl;
      while (st.length) {
        const c = st.pop(), i = c % m, j = (c - i) / m;
        for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const ii = i + a, jj = j + b, nb = jj * m + ii; if (ii >= 0 && jj >= 0 && ii < m && jj < m && occ[nb] && lab[nb] < 0) { lab[nb] = nl; st.push(nb); } }
      }
      nl++;
    }
    const groups = Array.from({ length: nl }, () => []), cells = new Array(nl).fill(0);
    for (const k of pts) groups[lab[Math.min(m - 1, Math.floor(P.y[k] / o.cell)) * m + Math.min(m - 1, Math.floor(P.x[k] / o.cell))]].push(k);
    for (let c = 0; c < m * m; c++) if (lab[c] >= 0) cells[lab[c]]++;
    return groups.map((g, i) => ({ pts: g, area: cells[i] * o.cell * o.cell })).filter((g) => g.pts.length >= o.minPts).map((g) => measure(P, hag, g));
  }
  function measure(P, hag, g) {
    const n = g.pts.length;
    let mx = 0, my = 0;
    for (const k of g.pts) { mx += P.x[k] / n; my += P.y[k] / n; }
    let sxx = 0, syy = 0, sxy = 0;
    for (const k of g.pts) { const dx = P.x[k] - mx, dy = P.y[k] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), c = Math.cos(ang), s = Math.sin(ang);
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    const hs = g.pts.map((k) => hag[k]).sort((a, b) => a - b);
    for (const k of g.pts) { const dx = P.x[k] - mx, dy = P.y[k] - my, a = dx * c + dy * s, b = -dx * s + dy * c; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); }
    const len = Math.max(a1 - a0, 0.3), wid = Math.max(b1 - b0, 0.3), top = hs[Math.floor(0.95 * (n - 1))];
    const mean = hs.reduce((a, b) => a + b, 0) / n, upper = hs.filter((h) => h > 0.8 * top);
    const sdTop = Math.sqrt(upper.reduce((a, h) => a + (h - top) ** 2, 0) / Math.max(1, upper.length));
    return { x: mx, y: my, ang, len, wid, top, n, pts: g.pts,
      f: [Math.log(len), Math.log(wid), top, mean / top, sdTop / top, Math.log(n / (len * wid))] };
  }
  const FEATURES = ['length', 'width', 'height', 'mean / top height', 'roughness of the top', 'points per m²'];

  // the true object under a found group (or null)
  function truthOf(sc, g) {
    let best = null, d0 = 2.5;
    for (const t of sc.objs) { const d = Math.hypot(t.x - g.x, t.y - g.y); if (d < d0) { d0 = d; best = t; } }
    return best;
  }

  // ------------------------------------------------------------ the classifier (softmax regression)
  function trainSoftmax(X, y, K, o) {
    o = Object.assign({ iters: 600, lr: 0.5, l2: 1e-3 }, o || {});
    const n = X.length, d = X[0].length, mean = new Array(d).fill(0), std = new Array(d).fill(0);
    for (const r of X) r.forEach((v, j) => { mean[j] += v / n; });
    for (const r of X) r.forEach((v, j) => { std[j] += (v - mean[j]) ** 2 / n; });
    for (let j = 0; j < d; j++) std[j] = Math.sqrt(std[j]) + 1e-9;
    const Xs = X.map((r) => r.map((v, j) => (v - mean[j]) / std[j]));
    const W = Array.from({ length: K }, () => new Array(d + 1).fill(0));
    for (let it = 0; it < o.iters; it++) {
      const G = Array.from({ length: K }, () => new Array(d + 1).fill(0));
      for (let i = 0; i < n; i++) {
        const p = softmax(W, Xs[i]);
        for (let k = 0; k < K; k++) { const e = p[k] - (y[i] === k ? 1 : 0); for (let j = 0; j < d; j++) G[k][j] += e * Xs[i][j]; G[k][d] += e; }
      }
      for (let k = 0; k < K; k++) for (let j = 0; j <= d; j++) W[k][j] -= o.lr * (G[k][j] / n + (j < d ? o.l2 * W[k][j] : 0));
    }
    return { W, mean, std, K };
  }
  function softmax(W, xs) {
    const z = W.map((w) => w.reduce((a, v, j) => a + v * (j < xs.length ? xs[j] : 1), 0)), m = Math.max(...z);
    const e = z.map((v) => Math.exp(v - m)), s = e.reduce((a, b) => a + b, 0);
    return e.map((v) => v / s);
  }
  function classify(model, f) { const p = softmax(model.W, f.map((v, j) => (v - model.mean[j]) / model.std[j])); return { k: p.indexOf(Math.max(...p)), p }; }

  // ------------------------------------------------------------ whole run: train, then test
  // o: {density, closure, cover, train, test (scenes), seed}
  function runAtr(o) {
    o = Object.assign({ density: 50, closure: 0.8, cover: 0.6, nets: 0.5, train: 20, test: 10, seed: 1 }, o || {});
    const rng = B.makeRng(o.seed + 100);
    const scan = (seed) => {
      const sc = droneScene({ cover: o.cover, nets: o.nets, seed }), P = dronePoints(sc, o, rng), hag = heightAboveGround(P, sc.W), G = findObjects(P, hag, sc.W);
      for (const g of G) { const t = truthOf(sc, g); g.truth = t ? CLASSES.indexOf(t.cls) : -1; }
      return { sc, P, hag, G };
    };
    const X = [], y = [];
    for (let s = 0; s < o.train; s++) for (const g of scan(o.seed * 1000 + s).G) if (g.truth >= 0) { X.push(g.f); y.push(g.truth); }
    const model = trainSoftmax(X, y, 4);
    const conf = Array.from({ length: 4 }, () => new Array(5).fill(0)), scenes = []; // last column: not found
    let extra = 0;
    for (let s = 0; s < o.test; s++) {
      const r = scan(o.seed * 1000 + 500 + s);
      const hit = new Set();
      for (const g of r.G) {
        g.pred = classify(model, g.f).k;
        if (g.truth < 0) { extra++; continue; }
        const t = truthOf(r.sc, g); if (hit.has(t)) continue; hit.add(t);
        conf[g.truth][g.pred]++;
      }
      for (const t of r.sc.objs) if (!hit.has(t)) conf[CLASSES.indexOf(t.cls)][4]++;
      scenes.push(r);
    }
    let right = 0, found = 0, all = 0;
    for (let k = 0; k < 4; k++) { right += conf[k][k]; for (let j = 0; j < 5; j++) { all += conf[k][j]; if (j < 4) found += conf[k][j]; } }
    return { conf, model, scenes, nTrain: X.length, accuracy: found ? right / found : NaN, found: all ? found / all : NaN, extra, o };
  }

  Object.assign(B, { ATR_CLASSES: CLASSES, ATR_FEATURES: FEATURES, droneScene, objectHeight, dronePoints, heightAboveGround, findObjects, truthOf, trainSoftmax, classify, runAtr });
  if (typeof module !== 'undefined' && module.exports) module.exports = B;
})(typeof globalThis !== 'undefined' ? globalThis : this);
