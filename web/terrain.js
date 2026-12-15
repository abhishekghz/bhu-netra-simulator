/* BHU-NETRA Modules C and D: from laser shots to a terrain model (DEM) of a
 * real site, and from the DEM to a flood map. Mirrors bhunetra/dem.py and
 * bhunetra/flood.py. Works in a browser (adds to window.BHU) and in Node. */
(function (root) {
  const B = root.BHU || (typeof require !== 'undefined' ? require('./core.js') : null);

  // ------------------------------------------------------------ sites
  function bytesOf(b64) {
    if (typeof atob === 'function') { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const siteCache = {};
  function decodeSite(key) {
    if (siteCache[key]) return siteCache[key];
    const s = root.BHU_SITES[key];
    const g = new Int16Array(bytesOf(s.ground).buffer), su = bytesOf(s.surf), cv = bytesOf(s.cover), h = bytesOf(s.height), lc = bytesOf(s.lc);
    const N = g.length, ground = new Float32Array(N), surf = new Float32Array(N), cover = new Float32Array(N), height = new Float32Array(N);
    for (let i = 0; i < N; i++) { ground[i] = g[i] / 100; surf[i] = su[i] / 10; cover[i] = cv[i] / 100; height[i] = h[i] / 5; }
    return (siteCache[key] = { key, name: s.name, lat: s.lat, lon: s.lon, n: s.n, res: s.res, base: s.base, facts: s.facts, ground, surf, cover, height, lc, L: s.n * s.res });
  }

  // ------------------------------------------------------------ grids
  // value at (x, y) in metres of a cell-centred grid, bilinear
  function sample(z, n, res, x, y) {
    let gx = x / res - 0.5, gy = y / res - 0.5;
    gx = Math.max(0, Math.min(n - 1.000001, gx)); gy = Math.max(0, Math.min(n - 1.000001, gy));
    const i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j, k = j * n + i;
    return (z[k] * (1 - fx) + z[k + 1] * fx) * (1 - fy) + (z[k + n] * (1 - fx) + z[k + n + 1] * fx) * fy;
  }
  function resample(z, n, res, res2) { // bilinear, to a grid of cell size res2 over the same square
    const m = Math.round(n * res / res2), out = new Float32Array(m * m);
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) out[j * m + i] = sample(z, n, res, (i + 0.5) * res2, (j + 0.5) * res2);
    return out;
  }
  function blockMean(z, n, k) { // average k x k blocks
    const m = Math.floor(n / k), out = new Float32Array(m * m);
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
      let s = 0;
      for (let b = 0; b < k; b++) for (let a = 0; a < k; a++) s += z[(j * k + b) * n + i * k + a];
      out[j * m + i] = s / (k * k);
    }
    return out;
  }
  // smooth random field with unit standard deviation; scale = feature size in cells
  function smoothField(n, scale, rng) {
    const G = Math.max(2, Math.round(n / scale)), W = G + 1, v = [];
    for (let q = 0; q < W * W; q++) v.push(rng.normal());
    const out = new Float32Array(n * n);
    let s2 = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const gx = (i + 0.5) / n * G, gy = (j + 0.5) / n * G, a = Math.min(G - 1, Math.floor(gx)), b = Math.min(G - 1, Math.floor(gy)), fx = gx - a, fy = gy - b;
      const val = (v[b * W + a] * (1 - fx) + v[b * W + a + 1] * fx) * (1 - fy) + (v[(b + 1) * W + a] * (1 - fx) + v[(b + 1) * W + a + 1] * fx) * fy;
      out[j * n + i] = val; s2 += val * val;
    }
    const sd = Math.sqrt(s2 / (n * n)) || 1;
    for (let k = 0; k < out.length; k++) out[k] /= sd;
    return out;
  }

  // ------------------------------------------------------------ Module C: truth, laser shots, ground, DEM
  // The "true" ground on a 10 m grid: the site's 30 m bare ground, smoothed to 10 m, plus a
  // little small-scale relief. Trees as in the canopy height map: each 10 m cell holds a tree
  // with the mapped cover share, at the mapped height.
  function truthTerrain(site, o) {
    o = Object.assign({ res: 10, relief: 0.15, seed: 1 }, o || {});
    const rng = B.makeRng(o.seed);
    const z = resample(site.ground, site.n, site.res, o.res), n = Math.round(site.L / o.res);
    const rel = smoothField(n, 6, rng), pick = smoothField(n, 2, rng), th = smoothField(n, 3, rng), tree = new Float32Array(n * n);
    const cover = resample(site.cover, site.n, site.res, o.res), height = resample(site.height, site.n, site.res, o.res);
    for (let k = 0; k < n * n; k++) {
      z[k] += o.relief * rel[k];
      if (B.normCdf(pick[k]) < cover[k] && height[k] >= 3) tree[k] = Math.max(3, height[k] * (1 + 0.15 * th[k]));
    }
    const lc = new Uint8Array(n * n), f = o.res / site.res; // land cover class, nearest 30 m cell
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) lc[j * n + i] = site.lc[Math.floor(j * f) * site.n + Math.floor(i * f)];
    return { n, res: o.res, L: site.L, z, tree, lc };
  }
  // where the satellites got at least one cloud-free look (share `clear`), in kilometre-sized blobs
  function clearMask(n, res, clear, rng) {
    const f = smoothField(n, Math.max(2, 1500 / res), rng), s = Array.from(f).sort((a, b) => a - b);
    const thr = s[Math.min(s.length - 1, Math.floor((1 - clear) * s.length))];
    const m = new Uint8Array(n * n);
    for (let k = 0; k < n * n; k++) m[k] = clear >= 1 || f[k] >= thr ? 1 : 0;
    return m;
  }
  // One laser shot per spacing x spacing; each returns its highest and lowest heights.
  // kind: 0 cloud (no data), 1 ground only, 2 tree top and ground, 3 tree top only
  function simulateShots(T, o, rng) {
    o = Object.assign({ spacing: 10, footprint: 10, sigma: 0.1, closure: 0.9, photons: 1500, threshold: 1, clear: 0.8 }, o);
    const m = Math.floor(T.L / o.spacing), N = m * m;
    const x = new Float32Array(N), y = new Float32Array(N), low = new Float32Array(N), high = new Float32Array(N), kind = new Uint8Array(N);
    const clear = clearMask(T.n, T.res, o.clear, rng);
    const pOpen = B.poissonSf(o.threshold, o.photons), pTree = B.poissonSf(o.threshold, o.photons * (1 - o.closure));
    const ox = rng.uniform(0, o.spacing), oy = rng.uniform(0, o.spacing);
    let k = 0;
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++, k++) {
      const xx = Math.min(T.L - 0.01, (i * o.spacing + ox) % T.L), yy = Math.min(T.L - 0.01, (j * o.spacing + oy) % T.L);
      x[k] = xx; y[k] = yy;
      const c = Math.floor(yy / T.res) * T.n + Math.floor(xx / T.res);
      if (!clear[c]) { kind[k] = 0; continue; }
      const zg = sample(T.z, T.n, T.res, xx, yy);
      // the footprint spreads the ground return on a slope
      const gx = sample(T.z, T.n, T.res, xx + T.res, yy) - sample(T.z, T.n, T.res, xx - T.res, yy);
      const gy = sample(T.z, T.n, T.res, xx, yy + T.res) - sample(T.z, T.n, T.res, xx, yy - T.res);
      const slope = Math.hypot(gx, gy) / (2 * T.res);
      const sg = Math.hypot(o.sigma, o.footprint / 4 * slope);
      const h = T.tree[c];
      if (h > 0) {
        high[k] = zg + h + rng.normal(0, o.sigma);
        if (rng.random() < pTree) { low[k] = zg + rng.normal(0, sg); kind[k] = 2; } else { low[k] = high[k]; kind[k] = 3; }
      } else if (rng.random() < pOpen) { low[k] = high[k] = zg + rng.normal(0, sg); kind[k] = 1; }
      else kind[k] = 0;
    }
    return { m, spacing: o.spacing, x, y, low, high, kind, clear, pOpen, pTree };
  }
  // Ground filter (slope-based, after Vosselman 2000): the lowest return of a shot is ground
  // unless some other return within `radius` metres is lower by more than slope x distance + tol.
  // Embankments and river banks are gentler than that and stay; tree tops without ground under them go.
  function groundFilter(S, L, o) {
    o = Object.assign({ cell: Math.max(S.spacing, 20), radius: 90, slope: 0.3, tol: 0.5 }, o || {});
    const n = Math.round(L / o.cell), mn = new Float32Array(n * n).fill(Infinity), cellOf = new Int32Array(S.kind.length);
    for (let k = 0; k < S.kind.length; k++) {
      const c = Math.min(n - 1, Math.floor(S.y[k] / o.cell)) * n + Math.min(n - 1, Math.floor(S.x[k] / o.cell));
      cellOf[k] = c;
      if (S.kind[k] && S.low[k] < mn[c]) mn[c] = S.low[k];
    }
    const r = Math.max(1, Math.ceil(o.radius / o.cell)), lim = new Float32Array(n * n).fill(Infinity);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      let v = Infinity;
      for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) {
        const ii = i + a, jj = j + b;
        if ((!a && !b) || ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        const w = mn[jj * n + ii];
        if (w < Infinity) v = Math.min(v, w + o.slope * o.cell * Math.hypot(a, b));
      }
      lim[j * n + i] = v + o.tol;
    }
    const isGround = new Uint8Array(S.kind.length);
    for (let k = 0; k < S.kind.length; k++) if (S.kind[k]) isGround[k] = S.low[k] <= lim[cellOf[k]] ? 1 : 0;
    return isGround;
  }
  // Average the ground returns in each map cell; fill empty cells from their neighbours.
  function gridDem(S, isGround, L, res) {
    const n = Math.round(L / res), sum = new Float64Array(n * n), cnt = new Uint32Array(n * n);
    for (let k = 0; k < S.kind.length; k++) if (isGround[k]) {
      const c = Math.min(n - 1, Math.floor(S.y[k] / res)) * n + Math.min(n - 1, Math.floor(S.x[k] / res));
      sum[c] += S.low[k]; cnt[c]++;
    }
    const z = new Float32Array(n * n), has = new Uint8Array(n * n);
    for (let c = 0; c < n * n; c++) if (cnt[c]) { z[c] = sum[c] / cnt[c]; has[c] = 1; }
    const filled = fillGaps(z, has, n);
    let measured = 0; for (let c = 0; c < n * n; c++) measured += has[c];
    return { n, res, L, z: filled, measured: has, share: measured / (n * n) };
  }
  function fillGaps(z, has, n) {
    let cur = Float32Array.from(z), ok = Uint8Array.from(has), left = 0;
    for (let c = 0; c < n * n; c++) if (!ok[c]) left++;
    if (left === n * n || !left) return cur;
    // grow inwards from the edges of each gap, then relax the filled cells (Laplace) so they are smooth
    while (left > 0) {
      const nz = Float32Array.from(cur), nok = Uint8Array.from(ok);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const c = j * n + i;
        if (ok[c]) continue;
        let s = 0, w = 0;
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
          const ii = i + a, jj = j + b;
          if ((a || b) && ii >= 0 && jj >= 0 && ii < n && jj < n && ok[jj * n + ii]) { s += cur[jj * n + ii]; w++; }
        }
        if (w) { nz[c] = s / w; nok[c] = 1; left--; }
      }
      cur = nz; ok = nok;
    }
    for (let it = 0; it < 80; it++) {
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const c = j * n + i;
        if (has[c]) continue;
        let s = 0, w = 0;
        if (i > 0) { s += cur[c - 1]; w++; } if (i < n - 1) { s += cur[c + 1]; w++; }
        if (j > 0) { s += cur[c - n]; w++; } if (j < n - 1) { s += cur[c + n]; w++; }
        cur[c] = s / w;
      }
    }
    return cur;
  }
  // Today's free DEM: the site's 30 m Copernicus surface model as published (ground plus trees
  // and buildings), with an optional smooth extra height error of standard deviation `sigma`.
  function freeDem(site, sigma, seed) {
    const n = site.n, rng = B.makeRng(seed || 3), e = smoothField(n, 8, rng), z = new Float32Array(n * n);
    for (let k = 0; k < n * n; k++) z[k] = site.ground[k] + site.surf[k] + sigma * e[k];
    return { n, res: site.res, L: site.L, z };
  }
  // error statistics of a DEM against the truth averaged to the same cells
  function compareDem(D, T) {
    const k = Math.round(D.res / T.res), ref = blockMean(T.z, T.n, k), trees = blockMean(T.tree.map((h) => (h > 0 ? 1 : 0)), T.n, k);
    const err = new Float32Array(D.n * D.n);
    let s = 0, s2 = 0, st = 0, nt = 0, so = 0, no = 0, sm = 0, nm = 0, sg = 0, ng = 0;
    for (let c = 0; c < D.n * D.n; c++) {
      const e = D.z[c] - ref[c]; err[c] = e; s += e; s2 += e * e;
      if (trees[c] > 0.5) { st += e * e; nt++; } else { so += e * e; no++; }
      if (D.measured) { if (D.measured[c]) { sm += e * e; nm++; } else { sg += e * e; ng++; } }
    }
    const N = D.n * D.n, r = (a, b) => (b ? Math.sqrt(a / b) : NaN);
    return { err, bias: s / N, rmse: r(s2, N), rmseTrees: r(st, nt), rmseOpen: r(so, no), rmseMeasured: r(sm, nm), rmseGaps: r(sg, ng), treeShare: nt / N };
  }
  function lidarDem(T, o, rng) {
    const S = simulateShots(T, o, rng);
    const isGround = groundFilter(S, T.L, { tol: 0.5 + 3 * o.sigma });
    const D = gridDem(S, isGround, T.L, o.res);
    let under = 0, underG = 0;
    for (let k = 0; k < S.kind.length; k++) if (S.kind[k] >= 2) { under++; if (S.kind[k] === 2) underG++; }
    return { S, isGround, D, groundUnderTrees: under ? underG / under : NaN };
  }

  // ------------------------------------------------------------ Module D: drainage, HAND, floods
  // Priority-flood (Barnes et al. 2014): fills pits, and gives every cell the neighbour it drains to.
  function priorityFlood(z, n) {
    const N = n * n, filled = new Float32Array(N), down = new Int32Array(N).fill(-1), order = new Int32Array(N), seen = new Uint8Array(N);
    const hv = [], hi = [], hs = []; let seq = 0;
    const less = (a, b) => hv[a] < hv[b] || (hv[a] === hv[b] && hs[a] < hs[b]);
    const swap = (a, b) => { [hv[a], hv[b]] = [hv[b], hv[a]]; [hi[a], hi[b]] = [hi[b], hi[a]]; [hs[a], hs[b]] = [hs[b], hs[a]]; };
    const push = (v, i) => {
      hv.push(v); hi.push(i); hs.push(seq++);
      let c = hv.length - 1;
      while (c > 0) { const p = (c - 1) >> 1; if (less(c, p)) { swap(c, p); c = p; } else break; }
    };
    const pop = () => {
      const i = hi[0], last = hv.length - 1;
      swap(0, last); hv.pop(); hi.pop(); hs.pop();
      let c = 0;
      for (;;) { const l = 2 * c + 1, r = l + 1; let m = c; if (l < hv.length && less(l, m)) m = l; if (r < hv.length && less(r, m)) m = r; if (m === c) break; swap(c, m); c = m; }
      return i;
    };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (i === 0 || j === 0 || i === n - 1 || j === n - 1) { const c = j * n + i; seen[c] = 1; filled[c] = z[c]; push(z[c], c); }
    let t = 0;
    while (hv.length) {
      const c = pop(); order[t++] = c;
      const i = c % n, j = (c - i) / n;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        if (!a && !b) continue;
        const ii = i + a, jj = j + b;
        if (ii < 0 || jj < 0 || ii >= n || jj >= n) continue;
        const nb = jj * n + ii;
        if (seen[nb]) continue;
        seen[nb] = 1; filled[nb] = Math.max(z[nb], filled[c]); down[nb] = c; push(filled[nb], nb);
      }
    }
    return { filled, down, order };
  }
  // drainage area (cells), channels, and height above the nearest channel (HAND) on the filled
  // surface, so a hollow behind an embankment floods only once water tops the embankment
  function hand(D, o) {
    o = Object.assign({ channelKm2: 1 }, o || {});
    const n = D.n, N = n * n, P = priorityFlood(D.z, n), acc = new Float32Array(N).fill(1);
    for (let t = N - 1; t >= 0; t--) { const c = P.order[t]; if (P.down[c] >= 0) acc[P.down[c]] += acc[c]; }
    const thr = o.channelKm2 * 1e6 / (D.res * D.res), chan = new Uint8Array(N), zc = new Float32Array(N), h = new Float32Array(N), dist = new Float32Array(N);
    for (let t = 0; t < N; t++) {
      const c = P.order[t], d = P.down[c];
      if (acc[c] >= thr || d < 0) { chan[c] = acc[c] >= thr ? 1 : 0; zc[c] = P.filled[c]; dist[c] = 0; }
      else { zc[c] = zc[d]; dist[c] = dist[d] + D.res * (((c - d) % n === 0 || Math.abs(c - d) === 1) ? 1 : Math.SQRT2); }
      h[c] = P.filled[c] - zc[c];
    }
    return { n, res: D.res, hand: h, chan, acc, dist, filled: P.filled, zc };
  }
  // flooded where the river has risen above the cell's height above the channel
  function floodMap(H, stage) { const w = new Uint8Array(H.n * H.n); for (let c = 0; c < w.length; c++) w[c] = H.hand[c] < stage ? 1 : 0; return w; }
  // put a coarse map on the fine grid (nearest cell)
  function toGrid(v, n, nFine) { const k = nFine / n, out = new Float32Array(nFine * nFine); for (let j = 0; j < nFine; j++) for (let i = 0; i < nFine; i++) out[j * nFine + i] = v[Math.floor(j / k) * n + Math.floor(i / k)]; return out; }
  function iou(a, b) { let i = 0, u = 0; for (let k = 0; k < a.length; k++) { if (a[k] && b[k]) i++; if (a[k] || b[k]) u++; } return u ? i / u : 1; }
  // flood features of one cell for the trained model
  function floodFeatures(H, c, stage) { return [stage - H.hand[c], H.hand[c], Math.log1p(H.dist[c] / 100)]; }
  // Train a flood model on past floods (true extents at several river levels) using the features
  // a given DEM provides, then predict a new flood.
  function trainFloodModel(H, truthWet, stages, rng, nPer) {
    const X = [], y = [], N = H.n * H.n;
    for (const s of stages) {
      const wet = truthWet(s);
      for (let q = 0; q < (nPer || 3000); q++) { const c = Math.floor(rng.random() * N); X.push(floodFeatures(H, c, s)); y.push(wet[c] ? 1 : 0); }
    }
    return B.trainLogistic(X, y, { iters: 300, lr: 0.5 });
  }
  function predictFlood(model, H, stage) { const w = new Uint8Array(H.n * H.n); for (let c = 0; c < w.length; c++) w[c] = B.predictLogistic(model, floodFeatures(H, c, stage)) >= 0.5 ? 1 : 0; return w; }

  Object.assign(B, { decodeSite, sample, resample, blockMean, smoothField, truthTerrain, clearMask, simulateShots, groundFilter, gridDem, fillGaps,
    freeDem, compareDem, lidarDem, priorityFlood, hand, floodMap, toGrid, iou, floodFeatures, trainFloodModel, predictFlood });
  if (typeof module !== 'undefined' && module.exports) module.exports = B;
})(typeof globalThis !== 'undefined' ? globalThis : this);
