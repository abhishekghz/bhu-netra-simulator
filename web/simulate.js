// Mission simulation: flies the satellites set up on the Workbench over a spherical, rotating Earth.
// Each satellite is on a circular orbit; constellations are spread evenly in planes (Walker delta, phasing 1).
// A "look" happens when a site comes within the sensor's reach of the point below a satellite.
// Look data is sent down when the satellite next sees a ground station above its elevation mask.
(function (root) {
  const B = root.BHU || (typeof require !== 'undefined' ? require('./core.js') : null);
  const D2R = Math.PI / 180, R2D = 180 / Math.PI, TAU = 2 * Math.PI;
  const Re = B.R_EARTH_MEAN / 1e3, MU = B.MU_EARTH / 1e9, WE = B.OMEGA_EARTH; // km, km³/s², rad/s
  const STEP = 20;          // s, integration step
  const TRAIL_EVERY = 60;   // s, spacing of the ground-track points drawn on the map
  const MAX_SATS = 600;

  const unit = (lat, lon) => [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
  const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
  const wrap = (x) => ((x + Math.PI) % TAU + TAU) % TAU - Math.PI;

  // ------------------------------------------------------------------ scenario from a Workbench graph
  function scenario(g, res) {
    const ok = (b) => res[b.id] && !res[b.id].err;
    const all = (t) => g.blocks.filter((b) => b.type === t && ok(b));
    const one = (t) => all(t)[0];
    const typeOf = (id) => (g.blocks.find((b) => b.id === id) || {}).type;
    const feeds = (id, t) => g.wires.some((w) => w.from[0] === id && typeOf(w.to[0]) === t);
    const O = (b) => res[b.id].out, V = (b) => res[b.id].v;
    const sar = one('sar'), lid = one('lidar'), acc = one('access'), cl = one('cloud'), rv = one('revisit'), rd = one('radardet'), ld = one('lidardet');
    const measured = (sensor) => all('detres').find((b) => (b.v.sensor || 'radar') === sensor && O(b).pd !== undefined);
    const notes = [];

    const reachFor = (sensor, h) => {
      if (sensor === 'radar') {
        if (acc) return { km: O(acc).side, how: 'pointing up to ' + V(acc).eta + '° off nadir' };
        if (sar) { const eta = Math.asin(Re / (Re + h) * Math.sin(V(sar).inc * D2R)) * R2D; return { km: B.groundDistance(h * 1e3, eta) / 1e3, how: 'radar looking at ' + V(sar).inc + '° incidence' }; }
      }
      if (sensor === 'lidar') {
        const sw = lid ? O(lid).swath : 300;
        return { km: sw / 2e3, how: 'laser swath ' + Math.round(sw) + ' m, straight down' };
      }
      if (acc) return { km: O(acc).side, how: 'pointing up to ' + V(acc).eta + '° off nadir' };
      return { km: B.groundDistance(h * 1e3, 30) / 1e3, how: 'pointing up to 30° off nadir' };
    };
    const swathFor = (sensor, reach) => (sensor === 'lidar' ? reach * 2 : sar ? O(sar).swath : reach * 2);

    const cons = [];
    for (const z of all('size')) {
      const h = V(z).h, r = reachFor('lidar', h);
      cons.push({ name: z.name, N: O(z).N, h, inc: O(z).inc, sensor: 'lidar', reach: r.km, how: r.how, swath: V(z).swath / 1e3, passes: +z.v.ppo });
    }
    for (const s of all('sat')) {
      if (feeds(s.id, 'size')) continue;
      const sensor = feeds(s.id, 'sar') || (sar && !lid && !feeds(s.id, 'lidar')) ? 'radar' : (lid || one('link') || ld) ? 'lidar' : 'sensor';
      const h = O(s).h, r = reachFor(sensor, h);
      cons.push({ name: s.name, N: Math.max(1, Math.round(O(s).N)), h, inc: O(s).inc, sensor, reach: r.km, how: r.how, swath: swathFor(sensor, r.km), passes: 2 });
    }
    for (const b of all('tle')) {
      const o = O(b), sensor = b.v.sensor || 'radar', km = B.groundDistance(o.h * 1e3, V(b).eta) / 1e3;
      cons.push({ name: b.name, N: o.N, h: o.h, inc: o.inc, sensor, reach: km, how: 'pointing up to ' + V(b).eta + '° off nadir', swath: 2 * km, passes: 2, sats: o.sats });
    }
    let total = cons.reduce((a, c) => a + c.N, 0);
    if (total > MAX_SATS && cons.some((c) => c.sats)) notes.push(`Large constellation: ${total} satellites`);
    else if (total > MAX_SATS) { notes.push(`Showing ${MAX_SATS} of ${total} satellites`); for (const c of cons) c.N = Math.max(1, Math.floor(c.N * MAX_SATS / total)); total = MAX_SATS; }

    const losPoint = new Set(g.wires.filter((w) => typeOf(w.to[0]) === 'los' && (w.to[1] === 'slat' || w.to[1] === 'slon')).map((w) => w.from[0]));
    const sites = all('target').filter((b) => !losPoint.has(b.id)).map((b) => ({ name: b.name, lat: O(b).lat, lon: O(b).lon }));
    const stations = all('station').map((b) => ({ name: b.name, lat: O(b).lat, lon: O(b).lon, mask: V(b).mask }));
    const regions = all('region').map((b) => ({ name: b.name, lat: O(b).region.lat, lon: O(b).region.lon, area: O(b).area }));
    let pdLidar = null;
    if (ld) { const v = V(ld); pdLidar = B.poissonSf(Math.round(v.k), O(ld).mu / Math.max(1, v.n)); }
    const mr = measured('radar'), ml = measured('lidar');
    if (mr) notes.push('Radar P_d measured: ' + ((mr.v.det && mr.v.det.model) || 'your detector') + ' on ' + ((mr.v.det && mr.v.det.data) || 'your data'));
    if (ml) { pdLidar = O(ml).pd / 100; notes.push('LiDAR P_d measured: ' + ((ml.v.det && ml.v.det.model) || 'your detector') + ' on ' + ((ml.v.det && ml.v.det.data) || 'your data')); }
    return {
      name: g.name || 'Workbench', cons, sites, stations, regions, notes,
      cloud: cl ? O(cl).cloud / 100 : 0, pobs: cl ? O(cl).pobs / 100 : 0.8,
      pdRadar: mr ? O(mr).pd / 100 : rd ? O(rd).pd1 / 100 : null, pdLidar,
      revisitFormula: rv ? O(rv).rev : null,
    };
  }

  // what the formulas expect at a site: mean revisit, and mean time to the first find
  // (passes arrive at random times; a find needs a look that is not blocked and succeeds)
  function predict(sc, q) {
    let look = 0, find = 0;
    for (const c of sc.cons) {
      const L = c.sats ? c.sats.reduce((a, o) => a + B.looksPerSecond(o.h * 1e3, o.inc, q.lat, 2 * c.reach * 1e3, 2), 0)
        : c.N * B.looksPerSecond(c.h * 1e3, c.inc, q.lat, 2 * c.reach * 1e3, 2);
      const pd = c.sensor === 'radar' ? sc.pdRadar : c.sensor === 'lidar' ? (sc.pdLidar === null ? null : sc.pdLidar * (1 - sc.cloud)) : null;
      look += L; if (pd !== null) find += L * pd;
    }
    return { revisit: look > 0 ? 1 / look : Infinity, find: find > 0 ? 1 / find : null, p24: find > 0 ? 1 - Math.exp(-find * 86400) : null };
  }

  // ------------------------------------------------------------------ propagation
  function create(sc) {
    const sats = [];
    sc.cons.forEach((c, ci) => {
      if (c.sats) {
        for (const o of c.sats) {
          const r = Re + o.h, n = Math.sqrt(MU / r ** 3);
          sats.push({ ci, id: sats.length + 1, name: o.name, r, n, i: o.inc * D2R, raan: o.raan * D2R, u0: o.u0 * D2R, vg: Re * n, reach: c.reach / Re,
            sensor: c.sensor, inView: sc.sites.map(() => false), stView: sc.stations.map(() => false), pending: 0, fresh: [], lastTrail: -Infinity, lastPos: null });
        }
        return;
      }
      const N = c.N, P = N <= 3 ? N : Math.max(1, Math.round(Math.sqrt(N))), S = Math.ceil(N / P);
      const r = Re + c.h, n = Math.sqrt(MU / r ** 3), i = c.inc * D2R;
      for (let k = 0; k < N; k++) {
        const p = Math.floor(k / S), s = k % S;
        sats.push({ ci, id: sats.length + 1, r, n, i, raan: TAU * p / P, u0: TAU * s / S + TAU * p / (P * S), vg: Re * n, reach: c.reach / Re,
          sensor: c.sensor, inView: sc.sites.map(() => false), stView: sc.stations.map(() => false), pending: 0, fresh: [], lastTrail: -Infinity, lastPos: null });
      }
    });
    const st = { sc, t: 0, sats, events: [], looks: sc.sites.map(() => 0), found: sc.sites.map(() => 0), clouded: sc.sites.map(() => 0),
      firstFound: sc.sites.map(() => null), lastLook: sc.sites.map(() => null), downlinks: 0, swept: sc.regions.map(() => 0), grids: sc.regions.map(makeGrid),
      siteU: sc.sites.map((q) => unit(q.lat * D2R, q.lon * D2R)), pred: sc.sites.map((q) => predict(sc, q)), stU: sc.stations.map((q) => unit(q.lat * D2R, q.lon * D2R)) };
    for (const s of sats) s.lastPos = position(s, 0);
    return st;
  }
  // a grid of cells over a region; each cell keeps the swath area swept across it, divided by its own area
  function makeGrid(gr) {
    const w = gr.lon[1] - gr.lon[0], h = gr.lat[1] - gr.lat[0], d = Math.max(w, h) / 60;
    const nx = Math.max(1, Math.round(w / d)), ny = Math.max(1, Math.round(h / d)), dx = w / nx, dy = h / ny;
    const cell = new Float64Array(ny);
    for (let j = 0; j < ny; j++) cell[j] = Re * Re * dx * D2R * (Math.sin((gr.lat[0] + (j + 1) * dy) * D2R) - Math.sin((gr.lat[0] + j * dy) * D2R));
    return { nx, ny, dx, dy, cell, v: new Float64Array(nx * ny) };
  }
  // point below the satellite at time t: latitude, longitude (rad) and unit vector
  function position(s, t) {
    const u = s.u0 + s.n * t;
    const lat = Math.asin(Math.sin(s.i) * Math.sin(u));
    const lon = wrap(s.raan + Math.atan2(Math.cos(s.i) * Math.sin(u), Math.cos(u)) - WE * t);
    return { lat, lon, u: unit(lat, lon) };
  }
  // smallest angle between a site and the ground-track arc from a to b
  function arcMin(a, b, q) {
    const n = cross(a, b), nl = Math.hypot(n[0], n[1], n[2]);
    let m = Math.min(ang(a, q), ang(b, q));
    if (nl < 1e-12) return m;
    const nn = [n[0] / nl, n[1] / nl, n[2] / nl], d = dot(q, nn);
    const c = norm([q[0] - nn[0] * d, q[1] - nn[1] * d, q[2] - nn[2] * d]);
    if (ang(a, c) + ang(c, b) <= ang(a, b) + 1e-9) m = Math.min(m, Math.abs(Math.asin(Math.max(-1, Math.min(1, d)))));
    return m;
  }
  const slant = (r, psi) => Math.sqrt(Re * Re + r * r - 2 * Re * r * Math.cos(psi));
  const elevation = (r, psi) => Math.atan2(Math.cos(psi) - Re / r, Math.sin(psi)) * R2D;
  const inBox = (lat, lon, g) => lat >= g.lat[0] && lat <= g.lat[1] && (g.lon[0] <= g.lon[1] ? lon >= g.lon[0] && lon <= g.lon[1] : lon >= g.lon[0] || lon <= g.lon[1]);

  function advance(st, dt, rng, onEvent) {
    const sc = st.sc, end = st.t + dt;
    rng = rng || Math.random;
    while (st.t < end - 1e-9) {
      const h = Math.min(STEP, end - st.t), t1 = st.t + h;
      for (const s of st.sats) {
        const a = s.lastPos, b = position(s, t1), c = sc.cons[s.ci];
        for (let k = 0; k < st.siteU.length; k++) {
          const psi = arcMin(a.u, b.u, st.siteU[k]), now = psi <= s.reach;
          if (now && !s.inView[k]) look(st, s, k, psi, t1, rng, onEvent);
          s.inView[k] = now;
        }
        for (let k = 0; k < st.stU.length; k++) {
          const psi = ang(b.u, st.stU[k]), now = elevation(s.r, psi) >= sc.stations[k].mask;
          if (now && s.pending) { emit(st, { t: t1, kind: 'down', sat: s.id, station: k, n: s.pending, R: slant(s.r, psi), el: elevation(s.r, psi) }, onEvent); st.downlinks++; s.pending = 0; }
          s.stView[k] = now;
        }
        const lat = b.lat * R2D, lon = b.lon * R2D;
        sc.regions.forEach((gr, k) => {
          if (!inBox(lat, lon, gr)) return;
          const a = s.vg * h * c.swath * (c.passes / 2) * (c.sensor === 'lidar' ? 1 - sc.cloud : 1), G = st.grids[k];
          const i = Math.min(G.nx - 1, Math.floor((lon - gr.lon[0]) / G.dx)), j = Math.min(G.ny - 1, Math.floor((lat - gr.lat[0]) / G.dy));
          st.swept[k] += a; G.v[j * G.nx + i] += a / G.cell[j];
        });
        if (t1 - s.lastTrail >= TRAIL_EVERY) { s.fresh.push([lon, lat]); if (s.fresh.length > 3000) s.fresh.shift(); s.lastTrail = t1; }
        s.lastPos = b;
      }
      st.t = t1;
    }
  }
  function look(st, s, k, psi, t, rng, onEvent) {
    const sc = st.sc, R = slant(s.r, psi), el = elevation(s.r, psi);
    const e = { t, kind: 'look', sat: s.id, site: k, sensor: s.sensor, R, el, off: Math.asin(Re * Math.sin(psi) / R) * R2D, rt: 2 * R / 299792.458 * 1e3 };
    st.looks[k]++;
    if (s.sensor === 'lidar' && rng() < sc.cloud) { e.cloud = true; st.clouded[k]++; }
    else {
      const pd = s.sensor === 'radar' ? sc.pdRadar : sc.pdLidar;
      if (pd !== null) { e.found = rng() < pd; if (e.found) { st.found[k]++; if (st.firstFound[k] === null) st.firstFound[k] = t; } }
      s.pending++;
    }
    st.lastLook[k] = e;
    emit(st, e, onEvent);
  }
  function emit(st, e, onEvent) { st.events.push(e); if (st.events.length > 400) st.events.shift(); if (onEvent) onEvent(e); }

  // area of a region seen at least once, assuming passes fall at random across it
  const mapped = (st, k) => {
    const G = st.grids[k]; let a = 0, A = 0;
    for (let j = 0; j < G.ny; j++) for (let i = 0; i < G.nx; i++) { a += G.cell[j] * (1 - Math.exp(-G.v[j * G.nx + i])); A += G.cell[j]; }
    return a / A;
  };
  // satellite position in Earth-fixed coordinates, in Earth radii
  const satXYZ = (s, t) => { const p = position(s, t); const f = s.r / Re; return [p.u[0] * f, p.u[1] * f, p.u[2] * f]; };

  const api = { scenario, predict, create, advance, position, satXYZ, mapped, slant, elevation, Re };
  B.SIM = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = B;
  if (typeof document === 'undefined') return;

  // =================================================================== viewer
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const SPEEDS = [[1, 'Real time'], [60, '1 min / s'], [600, '10 min / s'], [3600, '1 hour / s'], [21600, '6 hours / s'], [86400, '1 day / s'], [864000, '10 days / s']];
  let st = null, playing = true, speed = 600, view = 'map', area = 'area', raf = 0, lastT = 0, rng = null;
  let beams = [], logN = 0, rot = { lon: 80, lat: 20 }, landCache = null, cover = null, needLand = true;
  const C = {};

  const clock = (t) => { const d = Math.floor(t / 86400), r = t - d * 86400, hh = Math.floor(r / 3600), mm = Math.floor((r % 3600) / 60); return `Day ${d + 1}, ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`; };
  const hrs = (s) => (s >= 172800 ? (s / 86400).toFixed(1) + ' days' : s >= 3600 ? (s / 3600).toFixed(2) + ' h' : (s / 60).toFixed(1) + ' min');
  function colors() {
    const probe = document.createElement('span'); probe.style.display = 'none'; document.body.appendChild(probe);
    const get = (v) => { probe.style.color = `var(${v})`; return getComputedStyle(probe).color; };
    Object.assign(C, { bg: get('--bg'), panel: get('--panel'), ink: get('--ink'), muted: get('--muted'), line: get('--line'), land: get('--s4'), coast: get('--s3'),
      sat: get('--s1'), accent: get('--accent'), ok: get('--ok'), bad: get('--bad'), s2: get('--s2') });
    probe.remove();
  }
  const sensorColor = (s) => (s === 'radar' ? '#e8871e' : s === 'lidar' ? C.ok : C.s2);

  function build() {
    if ($('sim')) return;
    const d = document.createElement('div');
    d.id = 'sim'; d.className = 'simov'; d.hidden = true;
    d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Simulation');
    d.innerHTML = `<div class="simbar"><b id="sim_title"></b>
      <button id="sim_play" class="go">Pause</button>
      <label class="simsel">Speed <select id="sim_speed">${SPEEDS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
      <span class="seg" id="sim_view"><button data-v="map">Map</button><button data-v="globe">Globe</button></span>
      <span class="seg" id="sim_area"><button data-a="area">Area</button><button data-a="world">World</button></span>
      <button id="sim_restart">Restart</button><span class="grow"></span><button id="sim_close" aria-label="Close simulation">✕ Close</button></div>
      <div class="simbody"><div class="simview" id="sim_box"><canvas id="sim_cv"></canvas><div class="simclock" id="sim_clock"></div><div class="simkey" id="sim_key"></div></div>
      <aside class="simside"><div id="sim_stats"></div><h4>Events</h4><ol id="sim_log" class="simlog"></ol></aside></div>`;
    document.body.appendChild(d);
    $('sim_play').onclick = () => { playing = !playing; $('sim_play').textContent = playing ? 'Pause' : 'Play'; };
    $('sim_speed').onchange = (e) => { speed = +e.target.value; };
    $('sim_view').onclick = (e) => { const v = e.target.dataset.v; if (v) { view = v; segs(); } };
    $('sim_area').onclick = (e) => { const a = e.target.dataset.a; if (a) { area = a; needLand = true; segs(); } };
    $('sim_restart').onclick = () => restart();
    $('sim_close').onclick = close;
    document.addEventListener('keydown', (e) => { if (!$('sim').hidden && e.key === 'Escape') close(); });
    const cv = $('sim_cv');
    let drag = null;
    cv.addEventListener('pointerdown', (e) => { if (view !== 'globe') return; drag = [e.clientX, e.clientY, rot.lon, rot.lat]; cv.setPointerCapture(e.pointerId); });
    cv.addEventListener('pointermove', (e) => { if (!drag) return; rot.lon = drag[2] - (e.clientX - drag[0]) * 0.4; rot.lat = Math.max(-85, Math.min(85, drag[3] + (e.clientY - drag[1]) * 0.4)); });
    cv.addEventListener('pointerup', () => { drag = null; });
    window.addEventListener('resize', () => { needLand = true; });
  }
  function segs() {
    $('sim_view').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === view));
    $('sim_area').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.a === area));
    $('sim_area').style.visibility = view === 'map' ? '' : 'hidden';
  }

  function open(sc) {
    build(); colors();
    if (!sc.cons.length) { alert('Add a LEO satellite block (or a "Satellites to map a region" block) first.'); return; }
    document.body.style.overflow = 'hidden';
    $('sim').hidden = false;
    $('sim_title').textContent = sc.name;
    st = create(sc); rng = B.makeRng().random; beams = []; logN = 0; cover = null; needLand = true;
    $('sim_log').innerHTML = '';
    const pts = [...sc.sites, ...sc.stations, ...sc.regions.map((g) => ({ lat: (g.lat[0] + g.lat[1]) / 2, lon: (g.lon[0] + g.lon[1]) / 2 }))];
    if (pts.length) { rot.lat = pts.reduce((a, p) => a + p.lat, 0) / pts.length; rot.lon = pts.reduce((a, p) => a + p.lon, 0) / pts.length; }
    area = pts.length ? 'area' : 'world';
    speed = sc.cons.some((c) => c.reach > 50) ? 600 : 3600; $('sim_speed').value = String(speed);
    playing = true; $('sim_play').textContent = 'Pause';
    segs(); key();
    lastT = performance.now();
    cancelAnimationFrame(raf); raf = requestAnimationFrame(frame);
  }
  function restart() { if (!st) return; const sc = st.sc; st = create(sc); beams = []; logN = 0; cover = null; $('sim_log').innerHTML = ''; }
  function close() { $('sim').hidden = true; document.body.style.overflow = ''; cancelAnimationFrame(raf); }

  function key() {
    const kinds = [...new Set(st.sc.cons.map((c) => c.sensor))];
    $('sim_key').innerHTML = kinds.map((k) => `<span><i style="background:${sensorColor(k)}"></i>${k === 'radar' ? 'Radar signal' : k === 'lidar' ? 'Laser pulse' : 'Sensor look'}</span>`).join('')
      + (st.sc.stations.length ? `<span><i style="background:${C.accent}"></i>Data to ground station</span>` : '');
  }

  function frame(now) {
    const dtReal = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    if (playing) advance(st, dtReal * speed, rng, (e) => onEvent(e, now));
    st.sc.regions.forEach((gr, k) => {
      const m = Math.floor(10 * mapped(st, k)); st.mile = st.mile || [];
      if (m > (st.mile[k] || 0)) { st.mile[k] = m; addLog(st.t, `<b>${esc(gr.name)}</b> · ${m * 10} % seen clear`); }
    });
    beams = beams.filter((b) => b.until > now);
    // keep a beam on while a satellite stays over the site at slow speeds
    if (speed <= 600) for (const s of st.sats) s.inView.forEach((v, k) => { if (v && !beams.some((b) => b.sat === s && b.k === k && b.kind === 'look')) beams.push({ kind: 'look', sat: s, k, until: now + 300, color: sensorColor(s.sensor) }); });
    draw(now);
    stats();
    raf = requestAnimationFrame(frame);
  }
  function onEvent(e, now) {
    const s = st.sats[e.sat - 1], sc = st.sc;
    // at high speed the satellite moves far within a second, so the flash stays where the link was made
    const at = speed > 600 ? e.t : null;
    if (e.kind === 'look' && at !== null) beams.push({ kind: 'look', sat: s, at, k: e.site, until: now + 1200, color: e.cloud ? C.muted : sensorColor(s.sensor) });
    if (e.kind === 'down') beams.push({ kind: 'down', sat: s, at: e.t, k: e.station, until: now + (speed > 600 ? 1200 : Math.min(4000, 700 * 600 / speed)), color: C.accent });
    let txt;
    if (e.kind === 'look') {
      const what = s.sensor === 'radar' ? 'Radar' : s.sensor === 'lidar' ? 'Laser' : 'Look';
      txt = `<b>Sat ${e.sat}</b> → ${esc(sc.sites[e.site].name)} · ${what} · ${e.R.toFixed(0)} km · ${e.el.toFixed(0)}° elev. · ${e.rt.toFixed(2)} ms`;
      if (e.cloud) txt += ' · <span class="muted">cloud, no ground</span>';
      else if (e.found === true) txt += ' · <span class="okc">target found</span>';
      else if (e.found === false) txt += ' · <span class="muted">not found</span>';
    } else txt = `<b>Sat ${e.sat}</b> → ${esc(sc.stations[e.station].name)} · sends ${e.n} look${e.n > 1 ? 's' : ''} · ${e.R.toFixed(0)} km`;
    addLog(e.t, txt);
  }
  function addLog(t, html) {
    const li = document.createElement('li');
    li.innerHTML = `<time>${clock(t)}</time>${html}`;
    const log = $('sim_log'); log.prepend(li); if (++logN > 80) log.lastChild.remove();
  }

  function stats() {
    const sc = st.sc;
    let h = `<div class="simt">${clock(st.t)}</div><table class="simtab">`;
    for (const c of sc.cons) h += `<tr><th>${esc(c.name)}</th><td>${c.N} × ${c.h.toFixed(0)} km, ${c.inc.toFixed(1)}°</td></tr><tr><td colspan="2" class="muted small">Reach ${c.reach >= 1 ? c.reach.toFixed(0) + ' km' : (c.reach * 1e3).toFixed(0) + ' m'} each side · ${esc(c.how)}</td></tr>`;
    h += '</table>';
    sc.sites.forEach((q, k) => {
      const n = st.looks[k], meas = n ? st.t / n : null, L = st.lastLook[k];
      h += `<h4>${esc(q.name)}</h4><table class="simtab"><tr><th>Looks</th><td>${n}</td></tr>`;
      h += `<tr><th>Revisit, flown</th><td>${meas ? hrs(meas) : '–'}</td></tr>`;
      const pr = st.pred[k];
      if (isFinite(pr.revisit)) h += `<tr><th>Revisit, formula</th><td>${hrs(pr.revisit)}</td></tr>`;
      if (st.clouded[k]) h += `<tr><th>Blocked by cloud</th><td>${st.clouded[k]}</td></tr>`;
      if (sc.pdRadar !== null || sc.pdLidar !== null) h += `<tr><th>Target found</th><td>${st.found[k]} of ${n}${st.firstFound[k] !== null ? ' · first ' + clock(st.firstFound[k]) : ''}</td></tr>`;
      if (pr.find !== null) h += `<tr><th>Expected time to find</th><td>${hrs(pr.find)}</td></tr><tr><th>Chance found in 24 h</th><td>${(100 * pr.p24).toFixed(1)} %</td></tr>`;
      if (L) h += `<tr><th>Last distance</th><td>${L.R.toFixed(1)} km</td></tr><tr><th>Elevation</th><td>${L.el.toFixed(1)}°</td></tr><tr><th>Off nadir</th><td>${L.off.toFixed(1)}°</td></tr><tr><th>Round trip</th><td>${L.rt.toFixed(3)} ms</td></tr>`;
      h += '</table>';
    });
    sc.regions.forEach((g, k) => {
      const m = mapped(st, k);
      h += `<h4>${esc(g.name)}</h4><div class="simbarv"><i style="width:${(100 * m).toFixed(1)}%"></i></div><p class="muted small">${(100 * m).toFixed(1)} % seen clear${m >= sc.pobs ? ' · map complete' : ''}</p>`;
    });
    if (sc.stations.length) h += `<h4>Ground stations</h4><p class="small">${st.downlinks} downlink${st.downlinks === 1 ? '' : 's'}</p>`;
    if (sc.notes.length) h += `<p class="muted small">${sc.notes.map(esc).join('<br>')}</p>`;
    $('sim_stats').innerHTML = h;
    $('sim_clock').textContent = clock(st.t) + (playing ? '' : ' · paused');
  }

  // ------------------------------------------------------------------ drawing
  function sizeCv() {
    const cv = $('sim_cv'), box = $('sim_box'), dpr = window.devicePixelRatio || 1;
    const W = box.clientWidth, H = box.clientHeight;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); needLand = true; }
    const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { c, W, H, dpr };
  }
  function draw(now) {
    const S = sizeCv();
    if (view === 'globe') drawGlobe(S, now); else drawMap(S, now);
  }

  // map: equirectangular, either the whole Earth or the area around the sites and regions
  function mapProj(W, H) {
    let x0 = -180, x1 = 180, y0 = -90, y1 = 90;
    const sc = st.sc, pts = [...sc.sites, ...sc.stations];
    sc.regions.forEach((g) => { pts.push({ lat: g.lat[0], lon: g.lon[0] }, { lat: g.lat[1], lon: g.lon[1] }); });
    if (area === 'area' && pts.length) {
      const la = pts.map((p) => p.lat), lo = pts.map((p) => p.lon);
      let a0 = Math.min(...lo), a1 = Math.max(...lo), b0 = Math.min(...la), b1 = Math.max(...la);
      const pad = Math.max(8, 0.25 * Math.max(a1 - a0, b1 - b0), (70 - (a1 - a0)) / 2);
      a0 -= pad; a1 += pad; b0 -= pad; b1 += pad;
      const want = W / H, cx = (a0 + a1) / 2, cy = (b0 + b1) / 2;
      let w = a1 - a0, h = b1 - b0;
      if (w / h > want) h = w / want; else w = h * want;
      x0 = cx - w / 2; x1 = cx + w / 2; y0 = cy - h / 2; y1 = cy + h / 2;
    } else {
      const want = W / H; let w = 360, h = 180;
      if (w / h > want) h = w / want; else w = h * want;
      x0 = -w / 2; x1 = w / 2; y0 = -h / 2; y1 = h / 2;
    }
    return { x0, x1, y0, y1, X: (lon) => (lon - x0) / (x1 - x0) * W, Y: (lat) => (y1 - lat) / (y1 - y0) * H, k: W / (x1 - x0) };
  }
  function drawMap(S, now) {
    const { c, W, H, dpr } = S, P = mapProj(W, H), sc = st.sc;
    if (needLand || !landCache || landCache._v !== 'map') {
      landCache = document.createElement('canvas'); landCache.width = W * dpr; landCache.height = H * dpr; landCache._v = 'map';
      const l = landCache.getContext('2d'); l.scale(dpr, dpr);
      l.fillStyle = C.panel; l.fillRect(0, 0, W, H);
      l.strokeStyle = C.line; l.lineWidth = 0.5; l.beginPath();
      for (let g = -180; g <= 180; g += 30) { l.moveTo(P.X(g), 0); l.lineTo(P.X(g), H); }
      for (let g = -90; g <= 90; g += 30) { l.moveTo(0, P.Y(g)); l.lineTo(W, P.Y(g)); }
      l.stroke();
      l.fillStyle = C.land; l.strokeStyle = C.coast; l.lineWidth = 0.6;
      for (const ring of root.BHU_LAND || []) {
        l.beginPath();
        for (let i = 0; i < ring.length; i += 2) { const X = P.X(ring[i]), Y = P.Y(ring[i + 1]); i && Math.abs(ring[i] - ring[i - 2]) < 180 ? l.lineTo(X, Y) : l.moveTo(X, Y); }
        l.fill(); l.stroke();
      }
      needLand = false; cover = null;
    }
    c.drawImage(landCache, 0, 0, W, H);
    // recent ground tracks, fading after a few simulated hours
    if (!cover) { cover = document.createElement('canvas'); cover.width = W * dpr; cover.height = H * dpr; for (const s of st.sats) s.painted = null; }
    const cc = cover.getContext('2d'); cc.setTransform(dpr, 0, 0, dpr, 0, 0);
    const fade = 1 - Math.exp(-(st.t - (cover._t || 0)) / Math.min(10800, 0.6 * speed)); cover._t = st.t;
    if (fade > 0) { cc.globalCompositeOperation = 'destination-out'; cc.globalAlpha = Math.min(1, fade); cc.fillRect(0, 0, W, H); cc.globalCompositeOperation = 'source-over'; }
    cc.lineWidth = 1; cc.globalAlpha = st.sats.length > 20 ? 0.3 : 0.6; cc.strokeStyle = C.s2; cc.beginPath();
    for (const s of st.sats) {
      let prev = s.painted;
      for (const q of s.fresh) { if (prev && Math.abs(q[0] - prev[0]) < 180) { cc.moveTo(P.X(prev[0]), P.Y(prev[1])); cc.lineTo(P.X(q[0]), P.Y(q[1])); } prev = q; }
      s.painted = prev; s.fresh = [];
    }
    cc.stroke(); cc.globalAlpha = 1;
    c.drawImage(cover, 0, 0, W, H);
    // share of each region cell seen clear so far
    sc.regions.forEach((gr, k) => {
      const G = st.grids[k];
      c.fillStyle = C.ok;
      for (let j = 0; j < G.ny; j++) for (let i = 0; i < G.nx; i++) {
        const f = 1 - Math.exp(-G.v[j * G.nx + i]);
        if (f < 0.002) continue;
        c.globalAlpha = 0.85 * Math.pow(f, 0.6);
        const x = Math.round(P.X(gr.lon[0] + i * G.dx)), y = Math.round(P.Y(gr.lat[0] + (j + 1) * G.dy));
        c.fillRect(x, y, Math.round(P.X(gr.lon[0] + (i + 1) * G.dx)) - x, Math.round(P.Y(gr.lat[0] + j * G.dy)) - y);
      }
      c.globalAlpha = 1;
    });
    // regions
    for (const g of sc.regions) {
      const X = P.X(g.lon[0]), Y = P.Y(g.lat[1]), w = P.X(g.lon[1]) - X, h = P.Y(g.lat[0]) - Y;
      c.strokeStyle = C.accent; c.lineWidth = 2; c.setLineDash([6, 4]); c.strokeRect(X, Y, w, h); c.setLineDash([]);
      c.fillStyle = C.accent; c.font = '600 12px "Red Hat Text",sans-serif'; c.fillText(g.name, X + 4, Y - 5);
    }
    // reach circles and satellites
    const many = st.sats.length > 60;
    for (const s of st.sats) {
      const p = position(s, st.t), lon = p.lon * R2D, lat = p.lat * R2D, X = P.X(lon), Y = P.Y(lat);
      if (s.reach * Re > 20 && !many) {
        const rk = s.reach * R2D;
        c.strokeStyle = sensorColor(s.sensor); c.globalAlpha = 0.5; c.lineWidth = 1;
        c.beginPath(); c.ellipse(X, Y, rk / Math.max(0.2, Math.cos(p.lat)) * P.k, rk * P.k, 0, 0, TAU); c.stroke(); c.globalAlpha = 1;
      }
      satIcon(c, X, Y, s, !many && st.sats.length <= 24);
    }
    // sites and stations
    sc.sites.forEach((q) => siteIcon(c, P.X(q.lon), P.Y(q.lat), q.name));
    sc.stations.forEach((q) => stationIcon(c, P.X(q.lon), P.Y(q.lat), q.name));
    if (area === 'area') inset(c, W, H, dpr, P);
    // signals
    for (const b of beams) {
      const p = position(b.sat, b.at === undefined || b.at === null ? st.t : b.at), a = [P.X(p.lon * R2D), P.Y(p.lat * R2D)];
      if (b.at !== undefined && b.at !== null && speed > 600) satIcon(c, a[0], a[1], b.sat, false, 0.45);
      const q = b.kind === 'look' ? sc.sites[b.k] : sc.stations[b.k], z = [P.X(q.lon), P.Y(q.lat)];
      if (Math.abs(a[0] - z[0]) > W / 2) continue;
      signal(c, a, z, b, now);
    }
  }
  // small world map in the corner: every satellite, and the part of the Earth shown
  let insetCache = null;
  function inset(c, W, H, dpr, P) {
    const w = Math.min(240, W * 0.28), h = w / 2, x = W - w - 12, y = H - h - 12, X = (lon) => x + (lon + 180) / 360 * w, Y = (lat) => y + (90 - lat) / 180 * h;
    if (!insetCache || insetCache._w !== w) {
      insetCache = document.createElement('canvas'); insetCache.width = w * dpr; insetCache.height = h * dpr; insetCache._w = w;
      const l = insetCache.getContext('2d'); l.scale(dpr, dpr); l.fillStyle = C.bg; l.fillRect(0, 0, w, h); l.fillStyle = C.land;
      for (const ring of root.BHU_LAND || []) { l.beginPath(); for (let i = 0; i < ring.length; i += 2) { const a = (ring[i] + 180) / 360 * w, b = (90 - ring[i + 1]) / 180 * h; i && Math.abs(ring[i] - ring[i - 2]) < 180 ? l.lineTo(a, b) : l.moveTo(a, b); } l.fill(); }
    }
    c.drawImage(insetCache, x, y, w, h);
    c.strokeStyle = C.line; c.lineWidth = 1; c.strokeRect(x, y, w, h);
    c.strokeStyle = C.accent; c.strokeRect(X(Math.max(-180, P.x0)), Y(Math.min(90, P.y1)), X(Math.min(180, P.x1)) - X(Math.max(-180, P.x0)), Y(Math.max(-90, P.y0)) - Y(Math.min(90, P.y1)));
    for (const s of st.sats) { const p = position(s, st.t); c.fillStyle = sensorColor(s.sensor); c.fillRect(X(p.lon * R2D) - 1.5, Y(p.lat * R2D) - 1.5, 3, 3); }
  }
  function satIcon(c, X, Y, s, label, alpha) {
    c.fillStyle = C.sat; c.strokeStyle = C.bg; c.lineWidth = 1.5;
    c.save(); c.translate(X, Y); c.globalAlpha = alpha || 1;
    c.fillRect(-7, -2, 4, 4); c.fillRect(3, -2, 4, 4);
    c.beginPath(); c.arc(0, 0, 3.2, 0, TAU); c.fill(); c.stroke();
    c.restore();
    if (label) { c.fillStyle = C.muted; c.font = '11px "Red Hat Text",sans-serif'; c.fillText(String(s.id), X + 8, Y - 5); }
  }
  function siteIcon(c, X, Y, name) {
    c.strokeStyle = C.accent; c.lineWidth = 2;
    c.beginPath(); c.arc(X, Y, 6, 0, TAU); c.moveTo(X - 10, Y); c.lineTo(X + 10, Y); c.moveTo(X, Y - 10); c.lineTo(X, Y + 10); c.stroke();
    label(c, X + 10, Y + 16, name);
  }
  function stationIcon(c, X, Y, name) {
    c.fillStyle = C.accent; c.beginPath(); c.moveTo(X, Y - 8); c.lineTo(X + 7, Y + 5); c.lineTo(X - 7, Y + 5); c.closePath(); c.fill();
    label(c, X + 10, Y + 4, name);
  }
  function label(c, X, Y, t) {
    c.font = '600 12px "Red Hat Text",sans-serif'; c.lineWidth = 3; c.strokeStyle = C.bg; c.strokeText(t, X, Y); c.fillStyle = C.ink; c.fillText(t, X, Y);
  }
  // a line with pulses running along it: down and back for a look, one way for data sent to the ground
  function signal(c, a, z, b, now) {
    c.strokeStyle = b.color; c.lineWidth = 1.5; c.globalAlpha = 0.8;
    c.beginPath(); c.moveTo(a[0], a[1]); c.lineTo(z[0], z[1]); c.stroke();
    c.globalAlpha = 1; c.fillStyle = b.color;
    for (let j = 0; j < 3; j++) {
      let f = ((now / 700) + j / 3) % 1;
      if (b.kind === 'look' && j === 1) f = 1 - f;
      const x = a[0] + (z[0] - a[0]) * f, y = a[1] + (z[1] - a[1]) * f;
      c.beginPath(); c.arc(x, y, 3, 0, TAU); c.fill();
    }
  }

  // globe: orthographic view from above (rot.lat, rot.lon); drag to turn
  function drawGlobe(S, now) {
    const { c, W, H } = S, sc = st.sc, R = Math.min(W, H) * 0.40, cx = W / 2, cy = H / 2;
    const l0 = rot.lon * D2R, p0 = rot.lat * D2R, cl = Math.cos(l0), sl = Math.sin(l0), cp = Math.cos(p0), sp = Math.sin(p0);
    const pr = (v) => { // v in Earth radii (Earth-fixed) → screen x, y and depth
      const x1 = v[0] * cl + v[1] * sl, y1 = -v[0] * sl + v[1] * cl, z1 = v[2];
      const d = x1 * cp + z1 * sp, up = -x1 * sp + z1 * cp;
      return [cx + R * y1, cy - R * up, d];
    };
    const ll = (lat, lon, r) => { const u = unit(lat * D2R, lon * D2R); return pr([u[0] * (r || 1), u[1] * (r || 1), u[2] * (r || 1)]); };
    const seen = (p, r) => p[2] > 0 || Math.hypot(p[0] - cx, p[1] - cy) > R * (r ? 1 : 2); // in front, or outside the disk
    c.fillStyle = C.bg; c.fillRect(0, 0, W, H);
    // stars of the back side would clutter; plain background, Earth disk
    c.fillStyle = C.panel; c.strokeStyle = C.line; c.lineWidth = 1;
    c.beginPath(); c.arc(cx, cy, R, 0, TAU); c.fill(); c.stroke();
    const path = (pts) => { let on = false; c.beginPath(); for (const p of pts) { if (p[2] > 0) { on ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]); on = true; } else on = false; } c.stroke(); };
    c.strokeStyle = C.line; c.lineWidth = 0.6;
    for (let g = -150; g <= 180; g += 30) { const pts = []; for (let a = -90; a <= 90; a += 3) pts.push(ll(a, g)); path(pts); }
    for (let a = -60; a <= 60; a += 30) { const pts = []; for (let g = -180; g <= 180; g += 3) pts.push(ll(a, g)); path(pts); }
    c.strokeStyle = C.coast; c.lineWidth = 1;
    for (const ring of root.BHU_LAND || []) { const pts = []; for (let i = 0; i < ring.length; i += 2) pts.push(ll(ring[i + 1], ring[i])); path(pts); }
    for (const g of sc.regions) {
      const pts = [], [a0, a1] = g.lat, [b0, b1] = g.lon;
      for (let x = b0; x <= b1; x += 1) pts.push(ll(a0, x)); for (let y = a0; y <= a1; y += 1) pts.push(ll(y, b1));
      for (let x = b1; x >= b0; x -= 1) pts.push(ll(a1, x)); for (let y = a1; y >= a0; y -= 1) pts.push(ll(y, b0));
      c.strokeStyle = C.accent; c.lineWidth = 2; path(pts);
    }
    // orbit rings, one per plane
    const planes = new Map();
    for (const s of st.sats) { const k = s.ci + ':' + s.raan.toFixed(4); if (!planes.has(k)) planes.set(k, s); }
    if (planes.size <= 40) for (const s of planes.values()) {
      const pts = [], f = s.r / Re;
      for (let j = 0; j <= 120; j++) {
        const u = TAU * j / 120, lat = Math.asin(Math.sin(s.i) * Math.sin(u)), lon = s.raan + Math.atan2(Math.cos(s.i) * Math.sin(u), Math.cos(u)) - WE * st.t;
        const v = unit(lat, lon), p = pr([v[0] * f, v[1] * f, v[2] * f]); p[2] = seen(p, true) ? 1 : -1; pts.push(p);
      }
      c.strokeStyle = sensorColor(s.sensor); c.globalAlpha = 0.35; c.lineWidth = 1; path(pts); c.globalAlpha = 1;
    }
    sc.sites.forEach((q) => { const p = ll(q.lat, q.lon); if (p[2] > 0) siteIcon(c, p[0], p[1], q.name); });
    sc.stations.forEach((q) => { const p = ll(q.lat, q.lon); if (p[2] > 0) stationIcon(c, p[0], p[1], q.name); });
    const many = st.sats.length > 24;
    for (const s of st.sats) { const p = pr(satXYZ(s, st.t)); if (seen(p, true)) satIcon(c, p[0], p[1], s, !many); }
    for (const b of beams) {
      const a = pr(satXYZ(b.sat, b.at === undefined || b.at === null ? st.t : b.at)), q = b.kind === 'look' ? sc.sites[b.k] : sc.stations[b.k], z = ll(q.lat, q.lon);
      if (z[2] > 0 && seen(a, true)) signal(c, a, z, b, now);
    }
  }

  root.BHU_SIM = { open, close };
})(typeof window !== 'undefined' ? window : globalThis);
