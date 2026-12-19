/* BHU-NETRA simulator: the Terrain tab (Module C) and the Flood tab (Module D). */
{
  const B = window.BHU;
  const app = () => window.BHU_APP;
  const $ = (id) => document.getElementById(id);
  const tick = () => new Promise((r) => setTimeout(r, 0));
  let R = null, Fd = null, busy = false;

  // ------------------------------------------------------------ drawing helpers
  const RAMP = [[0, [63, 127, 107]], [0.25, [143, 191, 136]], [0.5, [230, 226, 168]], [0.75, [209, 168, 115]], [1, [162, 105, 74]]];
  function ramp(t) {
    t = Math.max(0, Math.min(1, t));
    for (let i = 1; i < RAMP.length; i++) if (t <= RAMP[i][0]) {
      const [a, ca] = RAMP[i - 1], [b, cb] = RAMP[i], f = (t - a) / (b - a);
      return [0, 1, 2].map((k) => ca[k] + (cb[k] - ca[k]) * f);
    }
    return RAMP[RAMP.length - 1][1];
  }
  const WATER = [59, 110, 190];
  function canvasFor(cv) {
    const w = cv.clientWidth || 300, dpr = window.devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = w * dpr; cv.style.height = w + 'px';
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { g, w };
  }
  function blit(cv, n, pixel, smooth) { // pixel(i, j) -> [r, g, b]; row 0 at the south
    const { g, w } = canvasFor(cv), img = new ImageData(n, n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const c = pixel(i, j), o = 4 * ((n - 1 - j) * n + i);
      img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
    }
    const off = document.createElement('canvas'); off.width = n; off.height = n; off.getContext('2d').putImageData(img, 0, 0);
    g.imageSmoothingEnabled = !!smooth; g.drawImage(off, 0, 0, w, w);
    return { g, w };
  }
  // shaded relief of a DEM on a fixed height scale; extra(c) may return a colour to paint instead
  function relief(cv, z, n, res, lo, hi, extra) {
    return blit(cv, n, (i, j) => {
      const c = j * n + i, e = extra && extra(c);
      if (e) return e;
      const zx = z[j * n + Math.min(n - 1, i + 1)] - z[j * n + Math.max(0, i - 1)], zy = z[Math.min(n - 1, j + 1) * n + i] - z[Math.max(0, j - 1) * n + i];
      const shade = Math.max(0.65, Math.min(1.2, 1 - (zx - zy) / (2 * res) * 4));
      return ramp((z[c] - lo) / (hi - lo)).map((v) => Math.min(255, v * shade));
    }, true);
  }
  function scaleBar(g, w, L) {
    g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(6, w - 24, w / L * 1000 + 46, 18);
    g.fillStyle = '#121833'; g.fillRect(10, w - 12, w / L * 1000, 3);
    g.font = '11px "Red Hat Text", sans-serif'; g.fillText('1 km', 12 + w / L * 1000, w - 9);
  }

  // ------------------------------------------------------------ Terrain tab
  function laser() {
    const { Bres } = app();
    if (!Bres) return { photons: 1500, threshold: 1, sigma: 0.1, footprint: 22 };
    return { photons: Bres.lb.signal_photons, threshold: Bres.lb.threshold, sigma: Bres.geo.vertical_m, footprint: Bres.lb.footprint_m };
  }
  async function runTerrain() {
    if (busy) return; busy = true;
    const { S, nf } = app();
    $('t_run').disabled = true; $('t_big').innerHTML = '<p class="msg">Simulating…</p>';
    await tick();
    const site = B.decodeSite(S.t_site), L = laser();
    const T = B.truthTerrain(site, { rng: B.pageRng('terrain-' + S.t_site) });
    const o = { res: +S.t_res, spacing: +S.t_res, footprint: L.footprint, sigma: L.sigma, closure: S.t_closure / 100, photons: L.photons, threshold: L.threshold, clear: S.t_clear / 100 };
    const Li = B.lidarDem(T, o, B.pageRng('lidar-shots'));
    await tick();
    const F = B.freeDem(site, S.t_free, B.pageRng('free-dem-' + S.t_site));
    const cL = B.compareDem(Li.D, T), cF = B.compareDem(F, T);
    const zs = Array.from(T.z).sort((a, b) => a - b), lo = zs[Math.floor(zs.length * 0.01)], hi = zs[Math.floor(zs.length * 0.99)] + 1;
    R = { site, T, Li, F, cL, cF, lo, hi, o, L };
    Fd = null;
    $('t_laser').textContent = `Laser from RQ2: ${nf(L.photons, 0)} photons per shot, ± ${nf(L.sigma, 2)} m per point, ${nf(L.footprint, 0)} m footprint. One shot every ${nf(o.spacing)} m.`;
    drawTerrain();
    $('t_run').disabled = false; busy = false;
  }
  function drawTerrain() {
    if (!R) return;
    const { nf, css } = app(), { T, Li, F, cL, cF, lo, hi, site } = R, D = Li.D, S = Li.S;
    $('t_big').innerHTML = [
      ['hit', '± ' + nf(cL.rmseMeasured, 2) + ' m', 'LiDAR terrain error where measured'],
      ['', '± ' + nf(cL.rmse, 2) + ' m', `LiDAR, with cloud gaps filled (${nf((1 - D.share) * 100, 0)} % of cells)`],
      ['', '± ' + nf(cF.rmse, 2) + ' m', "today's free DEM (30 m)"],
      ['', isNaN(Li.groundUnderTrees) ? '–' : nf(Li.groundUnderTrees * 100, 0) + ' %', 'ground found under trees'],
    ].map(([c, b, x]) => `<div class="${c}"><b>${b}</b><span>${x}</span></div>`).join('');
    const treeCol = [47, 125, 79], builtCol = [120, 120, 128];
    let r = relief($('t_c0'), T.z, T.n, T.res, lo, hi, (c) => (T.tree[c] > 0 ? treeCol : T.lc[c] === 50 ? builtCol : T.lc[c] === 80 ? WATER : null)); scaleBar(r.g, r.w, T.L);
    const soil = [138, 90, 43], green = [79, 174, 120], miss = rgb(css('--accent')), none = [225, 228, 236];
    blit($('t_c1'), S.m, (i, j) => { const k = S.kind[j * S.m + i]; return k === 1 ? soil : k === 2 ? green : k === 3 ? miss : none; });
    blit($('t_c2'), S.m, (i, j) => { const k = j * S.m + i; return !S.kind[k] ? none : Li.isGround[k] ? soil : green; });
    r = relief($('t_c3'), D.z, D.n, D.res, lo, hi); scaleBar(r.g, r.w, T.L);
    r = relief($('t_c4'), F.z, F.n, F.res, lo, hi); scaleBar(r.g, r.w, T.L);
    blit($('t_c5'), D.n, (i, j) => { const e = cL.err[j * D.n + i], t = Math.max(-1, Math.min(1, e / 2)); return t > 0 ? [255, 255 - 200 * t, 255 - 200 * t] : [255 + 200 * t, 255 + 200 * t, 255]; });
    $('t_n0').innerHTML = `<b>1</b> True ground: <span class="key" style="background:#2f7d4f"></span>trees <span class="key" style="background:#787880"></span>buildings <span class="key" style="background:#3b6ebe"></span>water`;
    const f = site.facts;
    $('t_real').innerHTML = [
      ['+' + nf(f.surf_over_trees, 1) + ' m', 'free DEM over trees'],
      [nf(f.tree_height, 1) + ' m', 'mean tree height'],
      [nf(f.tree_share * 100, 0) + ' %', 'tree cover'],
      [nf((f.built_share + f.water_share) * 100, 0) + ' %', 'buildings and water'],
    ].map(([b, x]) => `<div><b>${b}</b><span>${x}</span></div>`).join('');
    $('t_n5').innerHTML = `<b>6</b> LiDAR error: red too high, blue too low (± 2 m)`;
    // profile across the middle
    const j = Math.floor(T.n / 2), y = (j + 0.5) * T.res, pts = (z, n, res) => Array.from({ length: n }, (_, i) => [(i + 0.5) * res / 1000, z[Math.floor(y / res) * n + i]]);
    app().lineChart($('t_prof'), { series: [
      { label: 'true ground', color: css('--s1'), pts: pts(T.z, T.n, T.res), width: 2 },
      { label: 'LiDAR', color: css('--accent'), pts: pts(D.z, D.n, D.res), width: 2 },
      { label: 'free DEM', color: css('--s3'), pts: pts(F.z, F.n, F.res), width: 2 },
    ], xlabel: 'Distance west to east along the middle (km)', ylabel: 'Height (m above local base)', xmin: 0, xmax: T.L / 1000, rightPad: 80 });
  }
  function rgb(s) { const m = s.match(/\d+(\.\d+)?/g) || [0, 0, 0]; return [+m[0], +m[1], +m[2]]; }

  // ------------------------------------------------------------ Flood tab
  async function runFlood() {
    if (!R) await runTerrain();
    const { S } = app();
    $('f_big').innerHTML = '<p class="msg">Computing drainage and floods…</p>';
    await tick();
    const { T, Li, F } = R;
    if (!R.H) { R.H = { T: B.hand(T), L: B.hand(Li.D), F: B.hand(F) }; await tick(); }
    const peak = +S.f_stage, rate = +S.f_rate, steps = 24, nT = T.n;
    const truthAt = (s) => B.floodMap(R.H.T, s);
    // arrival time of the water (hours) on each grid, then on the 10 m grid
    const arrivalPhysics = (H) => { const t = new Float32Array(H.n * H.n); for (let c = 0; c < t.length; c++) t[c] = H.hand[c] < peak ? Math.max(0, H.hand[c]) / rate : Infinity; return t; };
    const arrivalAI = (H, key) => {
      const ratio = nT / H.n, k = Math.round(ratio);
      const truthOn = (s) => { const w = truthAt(s), m = B.blockMean(w, nT, k), out = new Uint8Array(m.length); for (let c = 0; c < m.length; c++) out[c] = m[c] > 0.5 ? 1 : 0; return out; };
      const model = B.trainFloodModel(H, truthOn, [0.5, 1.5, 2.5, 3.5, 4.5], B.pageRng('flood-model-' + key), 3000);
      const t = new Float32Array(H.n * H.n).fill(Infinity);
      for (let q = 1; q <= steps; q++) { const s = peak * q / steps, w = B.predictFlood(model, H, s); for (let c = 0; c < t.length; c++) if (w[c] && t[c] === Infinity) t[c] = s / rate; }
      return t;
    };
    const ai = S.f_model === 'ai';
    const tT = arrivalPhysics(R.H.T);
    const tL = B.toGrid(ai ? arrivalAI(R.H.L, 'L') : arrivalPhysics(R.H.L), R.H.L.n, nT);
    const tF = B.toGrid(ai ? arrivalAI(R.H.F, 'F') : arrivalPhysics(R.H.F), R.H.F.n, nT);
    const wet = (t, h) => { const w = new Uint8Array(t.length); for (let c = 0; c < t.length; c++) w[c] = t[c] <= h ? 1 : 0; return w; };
    const tp = peak / rate, area = (w) => w.reduce((a, b) => a + b, 0) * T.res * T.res / 1e6;
    const timing = (t) => { let s = 0, n = 0, miss = 0, tot = 0; for (let c = 0; c < t.length; c++) if (tT[c] <= tp) { tot++; if (t[c] <= tp) { s += Math.abs(t[c] - tT[c]); n++; } else miss++; } return { err: n ? s / n : NaN, miss: tot ? miss / tot : 0 }; };
    const curve = (t) => Array.from({ length: 25 }, (_, q) => { const h = tp * q / 24; return [h, area(wet(t, h))]; });
    Fd = { peak, rate, tp, tT, tL, tF, ai,
      iouL: B.iou(wet(tL, tp), wet(tT, tp)), iouF: B.iou(wet(tF, tp), wet(tT, tp)),
      aT: area(wet(tT, tp)), aL: area(wet(tL, tp)), aF: area(wet(tF, tp)), timL: timing(tL), timF: timing(tF),
      curves: [curve(tT), curve(tL), curve(tF)] };
    drawFlood();
  }
  function drawFlood() {
    if (!Fd || !R) return;
    const { S, nf, css } = app(), { T, Li, F, lo, hi } = R;
    const h = Fd.tp * (+S.f_time) / 100;
    $('f_timev').textContent = `${nf(h, 1)} h of ${nf(Fd.tp, 1)} h`;
    $('f_big').innerHTML = [
      ['hit', nf(Fd.iouL, 2), `match with the true flood, LiDAR terrain (1 = perfect)`],
      ['', nf(Fd.iouF, 2), "match, today's free DEM"],
      ['', `${nf(Fd.timL.err, 1)} h / ${nf(Fd.timF.err, 1)} h`, 'error in when the water arrives: LiDAR / free DEM'],
      ['', `${nf(Fd.aT, 1)} · ${nf(Fd.aL, 1)} · ${nf(Fd.aF, 1)}`, 'km² flooded: true · LiDAR · free DEM'],
    ].map(([c, b, x]) => `<div class="${c}"><b>${b}</b><span>${x}</span></div>`).join('');
    const nT = T.n, draws = [[$('f_c0'), T.z, T.n, T.res, Fd.tT], [$('f_c1'), Li.D.z, Li.D.n, Li.D.res, Fd.tL], [$('f_c2'), F.z, F.n, F.res, Fd.tF]];
    for (const [cv, z, n, res, t] of draws) {
      const k = nT / n;
      const r = relief(cv, z, n, res, lo, hi, (c) => { const i = c % n, j = (c - i) / n; return t[Math.floor((j + 0.5) * k) * nT + Math.floor((i + 0.5) * k)] <= h ? WATER : null; });
      scaleBar(r.g, r.w, T.L);
    }
    app().lineChart($('f_chart'), { series: [
      { label: 'true', color: css('--s1'), pts: Fd.curves[0], width: 2 }, { label: 'LiDAR', color: css('--accent'), pts: Fd.curves[1], width: 2 }, { label: 'free DEM', color: css('--s3'), pts: Fd.curves[2], width: 2 },
    ], xlabel: 'Hours since the river started rising', ylabel: 'Area flooded (km²)', xmin: 0, xmax: Fd.tp, ymin: 0, rightPad: 80, marks: [] });
  }

  // ------------------------------------------------------------ wiring
  const FIELDS = ['t_site', 't_res', 't_closure', 't_clear', 't_free'];
  function init() {
    const { S } = app();
    $('t_site').innerHTML = Object.entries(window.BHU_SITES).map(([k, v]) => `<option value="${k}">${app().esc(v.name)}</option>`).join('');
    for (const id of FIELDS.concat(['f_stage', 'f_rate', 'f_model', 'f_time'])) $(id).value = S[id];
    for (const id of FIELDS) $(id).addEventListener('change', (ev) => { S[id] = ev.target.type === 'number' ? +ev.target.value : ev.target.value; app().save(); runTerrain(); });
    $('t_run').addEventListener('click', runTerrain);
    const fl = (id, live) => $(id).addEventListener(live ? 'input' : 'change', (ev) => { S[id] = ev.target.type === 'select-one' ? ev.target.value : +ev.target.value; app().save(); if (id === 'f_time') drawFlood(); else runFlood(); });
    fl('f_stage'); fl('f_rate'); fl('f_model'); fl('f_time', true);
    $('f_stagev').textContent = (+S.f_stage).toFixed(1) + ' m';
    $('f_stage').addEventListener('input', (ev) => { $('f_stagev').textContent = (+ev.target.value).toFixed(1) + ' m'; });
    $('f_play').addEventListener('click', playFlood);
  }
  let anim = null;
  function playFlood() {
    const { S } = app();
    if (anim) { cancelAnimationFrame(anim); anim = null; $('f_play').textContent = 'Play'; return; }
    $('f_play').textContent = 'Pause';
    let last = performance.now();
    const step = (now) => {
      S.f_time = Math.min(100, +S.f_time + (now - last) / 60); last = now; $('f_time').value = S.f_time; drawFlood();
      if (S.f_time < 100) anim = requestAnimationFrame(step); else { anim = null; $('f_play').textContent = 'Play'; }
    };
    if (+S.f_time >= 100) S.f_time = 0;
    anim = requestAnimationFrame(step);
  }
  async function show(v) {
    if (v === 'terrain') { if (!R) await runTerrain(); else drawTerrain(); }
    if (v === 'flood') { if (!Fd) await runFlood(); else drawFlood(); }
  }
  window.BHU_TERRAIN = { init, show, get R() { return R; }, get Fd() { return Fd; } };
}
