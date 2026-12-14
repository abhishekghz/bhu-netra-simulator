/* BHU-NETRA simulator: the "Mission view" tab. It follows one design from the
 * region to a found target: how many satellites (RQ1), where they fly, how
 * often they pass over a site, whether the space LiDAR flags a hidden object
 * there (RQ3), and how a UAV LiDAR confirms it. Below that, the map filling in
 * through the clouds, a flood map from the terrain, and a mission summary. */
{
  const B = window.BHU;
  const tick = () => new Promise((r) => setTimeout(r, 0));
  let U = { tracks: null, fill: null, flood: null, site: null, uav: null, t: 0 };
  let stamp = '';

  const app = () => window.BHU_APP;
  const $ = (id) => document.getElementById(id);
  const nfz = (v) => app().nf(v, 0);
  const wrapPi = (x) => { x = (x + Math.PI) % (2 * Math.PI); return (x < 0 ? x + 2 * Math.PI : x) - Math.PI; };
  const REGION_OPTIONS = [['globe', 'Whole Earth'], ['north', 'Northern hemisphere'], ['south', 'Southern hemisphere'], ['band30', '30°S to 30°N'],
    ['india', 'India (study box)'], ['ganga', 'Ganga basin (study box)'], ['brahmaputra', 'Assam and Brahmaputra (study box)']];
  const SITES = { kanha: ['Central India forest', 22.3, 80.6], assam: ['Assam forest', 26.6, 93.4], ghats: ['Western Ghats', 12.0, 75.6] };
  const OBJECTS = [['forest', 'Vehicle under trees (6 × 2.5 m)'], ['tent', 'Tent under trees (4 × 4 m)'], ['camo', 'Vehicle under a camouflage net (no trees)'], ['person', 'Person under trees']];

  // ------------------------------------------------------------ 1. region and satellites
  function drawMission() {
    const { A, S, nf, esc } = app();
    const r = A && A.r;
    const reg = S.a_region === 'globe' ? 'the whole Earth' : (A ? A.regName : '');
    $('m_big').innerHTML = !r ? '<p class="msg">Check the inputs on the RQ1 tab.</p>' : [
      ['hit', nf(r.satellites, 0), `satellites for a ${nf(S.a_res)} m map of ${esc(reg)}, new every ${nf(S.a_years)} yr`],
      ['', r.n_polar ? `${r.n_polar} + ${r.n_inclined}` : `${r.inclination_deg}°`, r.n_polar ? `polar + inclined at ${r.inclination_deg}°` : (r.inclination_deg >= 90 ? 'one polar shell' : 'orbit inclination')],
      ['', nf(A.p.altitude_m / 1e3, 0) + ' km', `altitude; ${nf(r.swath_m, 0)} m wide strip mapped per pass`],
      ['', nf(r.overpasses, 2), `looks per point needed (${nf(S.a_cloud, 0)} % cloud, ${nf(S.a_pobs, 0)} % sure)`],
    ].map(([c, b, x]) => `<div class="${c}"><b>${b}</b><span>${x}</span></div>`).join('');
  }
  function bindMission() {
    const { S } = app();
    $('m_region').innerHTML = REGION_OPTIONS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('') + (S.a_region === 'custom' ? '<option value="custom">Custom box (RQ1 tab)</option>' : '');
    $('m_region').value = S.a_region; $('m_res').value = S.a_res; $('m_years').value = S.a_years;
  }
  function onMission() {
    const res = +$('m_res').value, yrs = +$('m_years').value;
    const patch = { a_region: $('m_region').value };
    if (res > 0) patch.a_res = res;
    if (yrs > 0) patch.a_years = yrs;
    app().setA(patch);
    refresh();
  }

  // ------------------------------------------------------------ 2. where the satellites are
  function designOrbits() {
    const { A } = app();
    if (!A || !A.r) return [];
    const r = A.r, h = A.p.altitude_m, rng = B.makeRng(42);
    return r.n_polar ? B.randomConstellation(r.n_polar, h, 90, rng).concat(B.randomConstellation(r.n_inclined, h, r.inclination_deg, rng))
      : B.randomConstellation(r.satellites, h, r.inclination_deg, rng);
  }
  function siteLatLon() {
    const { S, regionObj } = app();
    if (S.u_sitemode === 'custom') return [S.u_slat, S.u_slon];
    if (SITES[S.u_sitemode]) return SITES[S.u_sitemode].slice(1);
    const reg = S.a_region === 'globe' ? null : regionObj();
    if (!reg || reg.lat[1] - reg.lat[0] > 40) return SITES.kanha.slice(1);
    return [(reg.lat[0] + reg.lat[1]) / 2, (reg.lon[0] + reg.lon[1]) / 2];
  }
  const G = { lat0: 18, lon0: 80, drag: null };
  function globeView() {
    const p = G.lat0 * B.D2R, l = G.lon0 * B.D2R;
    const c = [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)];
    const e = [-Math.sin(l), Math.cos(l), 0];
    const n = [-Math.sin(p) * Math.cos(l), -Math.sin(p) * Math.sin(l), Math.cos(p)];
    return (v) => [e[0] * v[0] + e[1] * v[1] + e[2] * v[2], n[0] * v[0] + n[1] * v[1] + n[2] * v[2], c[0] * v[0] + c[1] * v[1] + c[2] * v[2]];
  }
  const unit = (lat, lon) => { const p = lat * B.D2R, l = lon * B.D2R; return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)]; };
  function drawGlobe(t) {
    const { css, S, regionObj, A } = app();
    const cv = $('u_world');
    const w = cv.clientWidth || 800, hgt = Math.round(Math.min(w, 560));
    const dpr = window.devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = hgt * dpr; cv.style.height = hgt + 'px';
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const R = Math.min(w, hgt) / 2 / 1.12, cx = w / 2, cy = hgt / 2;
    const V = globeView();
    const P = (v) => { const q = V(v); return [cx + R * q[0], cy - R * q[1], q[2], q]; };
    const orbits = U.tracks || [];
    const rr = A ? (B.R_EARTH_MEAN + A.p.altitude_m) / B.R_EARTH_MEAN : 1.06;
    const rDraw = Math.max(rr, 1.05); // lift the orbits a little so they read as above the ground
    const ring = Math.max(1, Math.ceil(orbits.length / 90));
    const show = orbits.filter((_, k) => k % ring === 0);
    const theta = B.OMEGA_EARTH * t;
    const satPos = (o, u, raan) => {
      const i = o.inclination_deg * B.D2R, cu = Math.cos(u), su = Math.sin(u), cO = Math.cos(raan - theta), sO = Math.sin(raan - theta);
      return [rDraw * (cu * cO - su * Math.cos(i) * sO), rDraw * (cu * sO + su * Math.cos(i) * cO), rDraw * su * Math.sin(i)];
    };
    const front = (q) => q[2] > 0 || q[0] * q[0] + q[1] * q[1] > 1;
    const orbitPaths = (wantFront) => {
      show.forEach((o) => {
        const raan = o.raan_deg * B.D2R + o.raanRate * t;
        g.strokeStyle = o.inclination_deg >= 89.9 ? css('--s3') : css('--s2');
        g.beginPath();
        let pen = false;
        for (let k = 0; k <= 96; k++) {
          const [x, y, , q] = P(satPos(o, 2 * Math.PI * k / 96, raan));
          if (front(q) === wantFront) { if (pen) g.lineTo(x, y); else g.moveTo(x, y); pen = true; } else pen = false;
        }
        g.stroke();
      });
    };
    const sats = (wantFront) => {
      g.fillStyle = css('--accent');
      for (const o of orbits) {
        const raan = o.raan_deg * B.D2R + o.raanRate * t, u = o.u0_deg * B.D2R + o.uRate * t;
        const [x, y, , q] = P(satPos(o, u, raan));
        if (front(q) !== wantFront) continue;
        g.beginPath(); g.arc(x, y, orbits.length > 400 ? 2 : 3.2, 0, 2 * Math.PI); g.fill();
      }
    };
    g.clearRect(0, 0, w, hgt);
    // far side first, then the opaque Earth, then the near side
    g.lineWidth = 1; g.globalAlpha = 0.25; orbitPaths(false); sats(false); g.globalAlpha = 1;
    g.fillStyle = css('--panel'); g.beginPath(); g.arc(cx, cy, R, 0, 2 * Math.PI); g.fill();
    g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 2 * Math.PI); g.clip();
    g.strokeStyle = css('--line'); g.lineWidth = 1;
    const curve = (pts) => { g.beginPath(); let pen = false; for (const v of pts) { const [x, y, d] = P(v); if (d > 0) { if (pen) g.lineTo(x, y); else g.moveTo(x, y); pen = true; } else pen = false; } g.stroke(); };
    for (let lat = -60; lat <= 60; lat += 30) curve(Array.from({ length: 73 }, (_, k) => unit(lat, k * 5)));
    for (let lon = 0; lon < 360; lon += 30) curve(Array.from({ length: 37 }, (_, k) => unit(-90 + k * 5, lon)));
    g.fillStyle = css('--s4');
    for (const ringPts of window.BHU_LAND) {
      let any = false;
      const pts = [];
      for (let k = 0; k < ringPts.length; k += 2) {
        const q = V(unit(ringPts[k + 1], ringPts[k]));
        if (q[2] > 0) { any = true; pts.push([q[0], q[1]]); } else { const m = Math.hypot(q[0], q[1]) || 1; pts.push([q[0] / m, q[1] / m]); }
      }
      if (!any) continue;
      g.beginPath(); pts.forEach(([x, y], k) => (k ? g.lineTo(cx + R * x, cy - R * y) : g.moveTo(cx + R * x, cy - R * y))); g.closePath(); g.fill();
    }
    const reg = S.a_region === 'globe' ? null : regionObj();
    if (reg) {
      const [la0, la1] = reg.lat, [lo0, lo1] = reg.lon, edge = [];
      for (let k = 0; k <= 40; k++) edge.push(unit(la0, lo0 + (lo1 - lo0) * k / 40));
      for (let k = 0; k <= 40; k++) edge.push(unit(la0 + (la1 - la0) * k / 40, lo1));
      for (let k = 0; k <= 40; k++) edge.push(unit(la1, lo1 - (lo1 - lo0) * k / 40));
      for (let k = 0; k <= 40; k++) edge.push(unit(la1 - (la1 - la0) * k / 40, lo0));
      g.strokeStyle = css('--accent'); g.lineWidth = 2.2; curve(edge);
    }
    g.restore();
    g.strokeStyle = css('--line'); g.lineWidth = 1.2; g.beginPath(); g.arc(cx, cy, R, 0, 2 * Math.PI); g.stroke();
    // the site to watch
    const [sl, so] = siteLatLon();
    const [sx, sy, sd] = P(unit(sl, so));
    if (sd > 0) {
      g.strokeStyle = css('--ink'); g.lineWidth = 2; g.beginPath(); g.arc(sx, sy, 7, 0, 2 * Math.PI); g.stroke();
      g.beginPath(); g.moveTo(sx - 11, sy); g.lineTo(sx - 4, sy); g.moveTo(sx + 4, sy); g.lineTo(sx + 11, sy); g.moveTo(sx, sy - 11); g.lineTo(sx, sy - 4); g.moveTo(sx, sy + 4); g.lineTo(sx, sy + 11); g.stroke();
    }
    g.lineWidth = 1.3; g.globalAlpha = 0.85; orbitPaths(true); g.globalAlpha = 1; sats(true);
    const hh = Math.floor(t / 3600), mm = Math.floor((t % 3600) / 60);
    g.fillStyle = css('--muted'); g.font = '13px "Red Hat Text", sans-serif';
    g.fillText(`t = ${hh} h ${String(mm).padStart(2, '0')} min`, 8, 18);
    $('u_worldnote').textContent = orbits.length ? `${orbits.length} satellites (magenta dots)${show.length < orbits.length ? `, orbits of ${show.length} drawn` : ''} at ${nfz(A.p.altitude_m / 1e3)} km, ` +
      `${A.r.n_polar ? `${A.r.n_polar} polar (light rings) and ${A.r.n_inclined} inclined at ${A.r.inclination_deg}°` : `inclined at ${A.r.inclination_deg}°`}, spaced at random as in the sizing. ` +
      `The Earth turns under the orbits. Drag to turn the globe. Cross-hair: the site in step 3${reg ? '; magenta box: the region' : ''}.` : '';
  }
  function drawWorld(tEnd) {
    const { css, S, regionObj, A } = app();
    const cv = $('u_world');
    const w = cv.clientWidth || 800, hgt = Math.round(w / 2);
    const dpr = window.devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = hgt * dpr; cv.style.height = hgt + 'px';
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const X = (lon) => (lon + 180) / 360 * w, Y = (lat) => (90 - lat) / 180 * hgt;
    g.fillStyle = css('--panel'); g.fillRect(0, 0, w, hgt);
    g.strokeStyle = css('--line'); g.lineWidth = 1;
    for (let lat = -60; lat <= 60; lat += 30) { g.beginPath(); g.moveTo(0, Y(lat)); g.lineTo(w, Y(lat)); g.stroke(); }
    for (let lon = -150; lon <= 150; lon += 30) { g.beginPath(); g.moveTo(X(lon), 0); g.lineTo(X(lon), hgt); g.stroke(); }
    g.fillStyle = css('--s4');
    for (const ring of window.BHU_LAND) {
      g.beginPath();
      for (let k = 0; k < ring.length; k += 2) { const x = X(ring[k]), y = Y(ring[k + 1]); if (k) g.lineTo(x, y); else g.moveTo(x, y); }
      g.closePath(); g.fill();
    }
    const reg = S.a_region === 'globe' ? null : regionObj();
    if (reg) {
      g.fillStyle = css('--accent'); g.globalAlpha = 0.18;
      g.fillRect(X(reg.lon[0]), Y(reg.lat[1]), X(reg.lon[1]) - X(reg.lon[0]), Y(reg.lat[0]) - Y(reg.lat[1]));
      g.globalAlpha = 1; g.strokeStyle = css('--accent'); g.lineWidth = 2;
      g.strokeRect(X(reg.lon[0]), Y(reg.lat[1]), X(reg.lon[1]) - X(reg.lon[0]), Y(reg.lat[0]) - Y(reg.lat[1]));
    }
    const orbits = U.tracks || [];
    const show = orbits.slice(0, 120);
    const win = +S.u_window * 3600;
    const t1 = tEnd === undefined ? win : tEnd, t0 = Math.max(0, t1 - win);
    g.lineWidth = 1.2;
    show.forEach((o, i) => {
      g.strokeStyle = i % 2 ? css('--s1') : css('--s2'); g.globalAlpha = 0.55;
      g.beginPath();
      let prev = null;
      for (let t = t0; t <= t1; t += 40) {
        const [la, lo] = B.groundTrack(o, t);
        if (prev === null || Math.abs(lo - prev) > 90) g.moveTo(X(lo), Y(la)); else g.lineTo(X(lo), Y(la));
        prev = lo;
      }
      g.stroke(); g.globalAlpha = 1;
    });
    g.fillStyle = css('--accent');
    for (const o of orbits) { const [la, lo] = B.groundTrack(o, t1); g.beginPath(); g.arc(X(lo), Y(la), orbits.length > 400 ? 2 : 3.5, 0, 2 * Math.PI); g.fill(); }
    const [sl, so] = siteLatLon();
    g.strokeStyle = css('--ink'); g.lineWidth = 2; g.beginPath(); g.arc(X(so), Y(sl), 6, 0, 2 * Math.PI); g.stroke();
    const hh = Math.floor(t1 / 3600), mm = Math.floor((t1 % 3600) / 60);
    $('u_worldnote').textContent = orbits.length ? `${orbits.length} satellites${orbits.length > show.length ? ` (tracks of ${show.length} drawn)` : ''} at ${nfz(A.p.altitude_m / 1e3)} km, ` +
      `${A.r.n_polar ? `${A.r.n_polar} polar and ${A.r.n_inclined} inclined at ${A.r.inclination_deg}°` : `inclined at ${A.r.inclination_deg}°`}, random spacing as in the sizing. ` +
      `Ground tracks of the last ${S.u_window} h, ending ${hh} h ${mm} min after the start. Magenta dots: satellites now; circle: the site in step 3${reg ? '; magenta box: the region' : ''}.` : '';
  }
  function drawSky() { if (app().S.u_view === 'map') drawWorld(U.t || undefined); else drawGlobe(U.t); }
  let anim = null;
  function play() {
    if (anim) { cancelAnimationFrame(anim); anim = null; $('u_play').textContent = 'Play'; return; }
    const { S } = app();
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { U.t += S.u_view === 'map' ? 6 * 3600 : 900; drawSky(); return; }
    $('u_play').textContent = 'Pause';
    let last = performance.now();
    const step = (now) => {
      const speed = app().S.u_view === 'map' ? 7200 : 600; // one day in 12 s on the map; one orbit in about 9 s on the globe
      U.t = (U.t + (now - last) / 1000 * speed) % (7 * 86400); last = now;
      drawSky();
      anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }
  function bindGlobe() {
    const cv = $('u_world');
    cv.addEventListener('pointerdown', (ev) => { if (app().S.u_view === 'map') return; G.drag = [ev.clientX, ev.clientY, G.lat0, G.lon0]; cv.setPointerCapture(ev.pointerId); });
    cv.addEventListener('pointermove', (ev) => {
      if (!G.drag) return;
      const R = Math.min(cv.clientWidth, cv.clientHeight) / 2 / 1.12;
      G.lon0 = G.drag[3] - (ev.clientX - G.drag[0]) / R * B.R2D;
      G.lat0 = Math.max(-85, Math.min(85, G.drag[2] + (ev.clientY - G.drag[1]) / R * B.R2D));
      if (!anim) drawGlobe(U.t);
    });
    const end = () => { G.drag = null; };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    cv.addEventListener('keydown', (ev) => {
      if (app().S.u_view === 'map') return;
      const d = { ArrowLeft: [0, -10], ArrowRight: [0, 10], ArrowUp: [10, 0], ArrowDown: [-10, 0] }[ev.key];
      if (!d) return;
      ev.preventDefault(); G.lat0 = Math.max(-85, Math.min(85, G.lat0 + d[0])); G.lon0 += d[1];
      if (!anim) drawGlobe(U.t);
    });
  }

  // ------------------------------------------------------------ 3. passes over the site
  function sitePasses(orbits, latDeg, lonDeg, dur, half, which) {
    const phi = latDeg * B.D2R, lam = lonDeg * B.D2R, Rc = B.R_EARTH_MEAN * Math.cos(phi), out = [];
    orbits.forEach((o, idx) => {
      const i = o.inclination_deg * B.D2R;
      if (Math.abs(Math.sin(phi)) > Math.sin(i)) return;
      const uA = Math.asin(Math.sin(phi) / Math.sin(i));
      const sinAz = Math.min(1, Math.cos(i) / Math.cos(phi)), cosAz = Math.sqrt(Math.max(1e-6, 1 - sinAz * sinAz));
      const u0 = o.u0_deg * B.D2R, step = 2 * Math.PI / o.uRate;
      for (const ub of which === 'ascending' ? [uA] : [uA, Math.PI - uA]) {
        const first = (((ub - u0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) / o.uRate;
        for (let t = first; t < dur; t += step) {
          const u = u0 + o.uRate * t, raan = o.raan_deg * B.D2R + o.raanRate * t;
          const lon = raan + Math.atan2(Math.cos(i) * Math.sin(u), Math.cos(u)) - B.OMEGA_EARTH * t;
          const d = Math.abs(wrapPi(lon - lam)) * Rc * cosAz;
          if (d <= half) out.push({ t, d, sat: idx, asc: ub === uA });
        }
      }
    });
    return out.sort((a, b) => a.t - b.t);
  }
  function computeSite() {
    const { A, S } = app();
    if (!A || !A.r) return null;
    const orbits = U.tracks || [];
    const which = S.a_ppo === '1' ? 'ascending' : 'both';
    const period = S.a_years * 365.25 * 86400;
    const rate = orbits.length * (which === 'both' ? 2 : 1) / B.orbitPeriod(A.p.altitude_m);
    const win = Math.min(period, 1.5e7 / Math.max(rate, 1e-9));
    const [lat, lon] = siteLatLon();
    const theta = Math.max(0, Math.min(30, +S.u_point || 0)) * B.D2R;
    const halfMap = A.r.swath_m / 2, halfTask = Math.max(halfMap, A.p.altitude_m * Math.tan(theta));
    const all = sitePasses(orbits, lat, lon, win, halfTask, which);
    const rng = B.makeRng(99), c = S.a_cloud / 100;
    for (const p of all) { p.clear = rng.random() >= c; p.map = p.d <= halfMap; }
    const map = all.filter((p) => p.map), mapClear = map.filter((p) => p.clear), taskClear = all.filter((p) => p.clear);
    // expected cloud-free looks: mapping, over the whole period; tasked, within 30 days
    const lamMap = map.length * (period / win) * (1 - c);
    const lam30 = all.length / win * 30 * 86400 * (1 - c);
    return { lat, lon, win, period, all, map, mapClear, taskClear, theta, halfMap, halfTask, c, lamMap, lam30 };
  }
  function fmtDays(s) {
    const d = s / 86400, nf = app().nf;
    if (d < 1) return nf(s / 3600, 1) + ' h';
    if (d < 60) return nf(d, d < 10 ? 1 : 0) + ' days';
    if (d < 730) return nf(d / 30.44, 1) + ' months';
    return nf(d / 365.25, 1) + ' yr';
  }
  function drawSite() {
    const Z = U.site; if (!Z) return;
    const { css, S, nf, A, Bres } = app();
    const yr = 365.25 * 86400;
    const firstMap = Z.mapClear.length ? Z.mapClear[0].t : null, firstTask = Z.taskClear.length ? Z.taskClear[0].t : null;
    const point = Bres ? S.b_point * B.ARCSEC : 1.5 * B.ARCSEC;
    const dz = A.p.altitude_m * Math.tan(Z.theta) * point;
    $('s_big').innerHTML = [
      ['hit', nf(Z.map.length / Z.win * yr, 1), `mapping passes over the site per year; about ${nf(Z.lamMap / Z.period * yr, 1)} of them cloud-free on average`],
      ['', firstMap === null ? 'none' : fmtDays(firstMap), firstMap === null ? `cloud-free mapping look in this run (${nf(100 * Math.exp(-Z.lamMap), 0)} % of points miss out in a period; the design allows ${nf(100 - S.a_pobs, 0)} %)` : 'until the first cloud-free mapping look in this run'],
      ['', Z.taskClear.length ? fmtDays(Z.win / Z.taskClear.length) : '–', `between cloud-free looks if the laser is pointed up to ${nf(Z.theta * B.R2D, 0)}° off nadir`],
      ['', '+ ' + nf(dz, 2) + ' m', `height error added by pointing that far (${nf(point / B.ARCSEC, 1)}″ pointing knowledge)`],
    ].map(([cl, b, x]) => `<div class="${cl}"><b>${b}</b><span>${x}</span></div>`).join('');
    // timeline
    const cv = $('s_time');
    const w = cv.clientWidth || 800, h = 168, dpr = window.devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = h * dpr; cv.style.height = h + 'px';
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const m = { l: 8, r: 12, t: 22, b: 48 };
    const X = (t) => m.l + t / Z.win * (w - m.l - m.r);
    const rows = [[`Mapping passes (laser straight down, ${nf(Z.halfMap * 2, 0)} m strip)`, Z.map, 48], [`Tasked passes (pointed up to ${nf(Z.theta * B.R2D, 0)}°, ${nf(Z.halfTask * 2 / 1000, 0)} km reach)`, Z.all, 102]];
    g.font = '13px "Red Hat Text", sans-serif';
    for (const [label, list, y] of rows) {
      g.fillStyle = css('--muted'); g.fillText(label, m.l, y - 16);
      g.strokeStyle = css('--line'); g.lineWidth = 1; g.beginPath(); g.moveTo(m.l, y); g.lineTo(w - m.r, y); g.stroke();
      const thin = list.length > 300;
      for (const p of list) {
        const x = X(p.t);
        if (p.clear) { g.fillStyle = css('--accent'); if (thin) g.fillRect(x - 0.75, y - 8, 1.5, 16); else { g.beginPath(); g.arc(x, y, 4.5, 0, 2 * Math.PI); g.fill(); } }
        else { g.strokeStyle = css('--muted'); g.lineWidth = 1; if (thin) { g.globalAlpha = 0.5; g.beginPath(); g.moveTo(x, y - 4); g.lineTo(x, y + 4); g.stroke(); g.globalAlpha = 1; } else { g.beginPath(); g.arc(x, y, 4, 0, 2 * Math.PI); g.stroke(); } }
      }
    }
    // axis
    const days = Z.win / 86400;
    const unitD = days > 900 ? 365.25 : days > 90 ? 30.44 : 1, unitName = unitD === 1 ? 'days' : unitD > 300 ? 'years' : 'months';
    const span = days / unitD, stepU = [1, 2, 3, 6, 12, 24, 50, 100].find((s) => span / s <= 8) || 100;
    g.fillStyle = css('--muted'); g.strokeStyle = css('--line');
    for (let v = 0; v <= span + 0.01; v += stepU) { const x = X(v * unitD * 86400); g.beginPath(); g.moveTo(x, h - m.b); g.lineTo(x, h - m.b + 5); g.stroke(); g.fillText(String(v), Math.min(w - 20, x - 3), h - m.b + 18); }
    g.fillText(unitName[0].toUpperCase() + unitName.slice(1) + ' from the start' + (Z.win < Z.period - 1 ? ` (first ${fmtDays(Z.win)} of the ${nf(S.a_years)} yr period)` : ` (the whole ${nf(S.a_years)} yr refresh period)`), m.l, h - 4);
    $('s_note').textContent = `Site at ${nf(Z.lat, 2)}°, ${nf(Z.lon, 2)}°. Magenta: cloud-free pass; grey: cloudy (each pass cloudy with probability ${nf(Z.c * 100, 0)} %). ` +
      `A mapping satellite fires straight down, so it sees a point only when its narrow strip happens to cross it: the constellation is sized so that every point gets enough looks over the period, not so that any one point is seen often. ` +
      `Pointing the laser off nadir lets nearby passes reach the site, at the price of the extra height error shown.`;
  }

  // ------------------------------------------------------------ 4. the space LiDAR at the site
  function drawDetect() {
    const { E, S, nf, drawTop, drawSide, css } = app();
    $('d_obj').value = S.e_cpreset in Object.fromEntries(OBJECTS) ? S.e_cpreset : '';
    if (!E) { $('d_big').innerHTML = '<p class="msg">Running the RQ3 Monte Carlo…</p>'; return; }
    const det = drawTop($('d_top'), E);
    drawSide($('d_side'), E);
    const Z = U.site;
    const kMap = Z ? Z.lamMap : 0, k30 = Z ? Z.lam30 : 0;
    const pPois = (pd, lam) => 1 - Math.exp(-pd * lam); // looks arrive at random; each flags the object with chance pd
    $('d_big').innerHTML = [
      ['hit', nf(E.pdT * 100, 0) + ' %', `chance one cloud-free look flags the ${nf(E.t.length_m)} × ${nf(E.t.width_m)} m object (${nf(S.e_cc, 0)} % canopy)`],
      ['', nf(pPois(E.pdT, kMap) * 100, 0) + ' %', `flagged at least once in the ${nf(S.a_years)} yr mapping cycle (${nf(kMap, 1)} cloud-free looks expected)`],
      ['', nf(pPois(E.pdT, k30) * 100, 0) + ' %', `flagged within 30 days by pointing at it (${nf(k30, 0)} cloud-free looks expected)`],
      ['', nf((S.e_pfa / 100) * 1e6 / (E.sc.tile_m * E.sc.tile_m), 1), 'false alarms per km² to sort out'],
    ].map(([cl, b, x]) => `<div class="${cl}"><b>${b}</b><span>${x}</span></div>`).join('');
    $('d_note').innerHTML = `One look at a ${nf(E.sc.tile_m)} m patch around the site: ${E.ex.x.length} laser shots, ${nf(E.s.footprint_m)} m footprints every ${nf(E.s.spacing_m)} m. ` +
      `Magenta fill: more returns than the forest alone gives in the band between ground and crowns. Dashed box: the hidden object. Thick box: the strongest cell, <b style="color:${det ? css('--accent') : 'inherit'}">${det ? 'flagged: the object is found in the right place' : 'not flagged on this look'}</b>. ` +
      `Looks are treated as independent (new shot positions, new photon counts).`;
  }

  // ------------------------------------------------------------ 5. UAV LiDAR confirmation
  const UAV = { footprint_m: 0.3, spacing_m: 0.5, passes: 4, photons_per_shot: 5, range_noise_m: 0.05, noise_rate_hz: 1000, band_top_gap_m: 0.5, cell_m: null };
  async function computeUav() {
    const { E, S } = app();
    if (!E) return null;
    const sc = Object.assign({}, E.sc, { tile_m: 30, prior_dem_error_m: 0.05 });
    const s = Object.assign({}, UAV, { band_low_m: S.e_blo });
    const t = E.t;
    await tick();
    const ex = B.simulateTile(sc, s, t, B.makeRng(Math.round(S.e_seed) + 7));
    const cm = 0.5, nc = Math.floor(sc.tile_m / cm);
    const K = new Float64Array(nc * nc), M = new Float64Array(nc * nc), Vv = new Float64Array(nc * nc);
    for (let j = 0; j < ex.x.length; j++) {
      const id = Math.min(nc - 1, Math.floor(ex.y[j] / cm)) * nc + Math.min(nc - 1, Math.floor(ex.x[j] / cm));
      K[id] += ex.counts[j]; M[id] += ex.expected; Vv[id] += ex.variance;
    }
    const z = new Float64Array(nc * nc);
    let best = 0;
    for (let id = 0; id < nc * nc; id++) { z[id] = (K[id] - M[id]) / Math.sqrt(Vv[id] + 1); if (z[id] > z[best]) best = id; }
    // the object: cells joined to the strongest one with clearly more returns than the forest
    const seen = new Uint8Array(nc * nc), stack = [best];
    seen[best] = 1;
    let x0 = nc, x1 = -1, y0 = nc, y1 = -1, cells = 0;
    while (stack.length) {
      const id = stack.pop(), i = id % nc, j = (id - i) / nc;
      cells++; x0 = Math.min(x0, i); x1 = Math.max(x1, i); y0 = Math.min(y0, j); y1 = Math.max(y1, j);
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ii = i + a, jj = j + b;
        if (ii < 0 || jj < 0 || ii >= nc || jj >= nc) continue;
        const nb = jj * nc + ii;
        if (!seen[nb] && z[nb] > 2) { seen[nb] = 1; stack.push(nb); }
      }
    }
    const found = z[best] > 5 && cells >= 3;
    // height of the object from the photons in the band over those cells
    const rng = B.makeRng(3), hz = [];
    const [lo, hi] = B.band(sc, s);
    for (let j = 0; j < ex.x.length && hz.length < 400; j++) {
      const i = Math.floor(ex.x[j] / cm), jj = Math.floor(ex.y[j] / cm);
      if (i < x0 || i > x1 || jj < y0 || jj > y1) continue;
      for (const ph of B.samplePhotons(sc, s, t, ex.centre, ex.x[j], ex.y[j], rng, 20)) if (ph.z >= lo && ph.z <= hi) hz.push(ph.z);
    }
    hz.sort((a, b) => a - b);
    const height = hz.length ? hz[Math.floor(hz.length / 2)] : null;
    return { sc, s, t, ex, z, nc, cm, best, box: [x0 * cm, (x1 + 1) * cm, y0 * cm, (y1 + 1) * cm], cells, found, height };
  }
  function drawUav() {
    const Q = U.uav; if (!Q) return;
    const { css, nf, drawSide } = app();
    const cv = $('v_top');
    const w = cv.clientWidth || 400, h = Math.round(Math.min(w, 420) * 0.85), dpr = window.devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = h * dpr; cv.style.height = h + 'px';
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const size = Math.min(w, h) - 20, ox = (w - size) / 2, oy = 10, k = size / Q.sc.tile_m;
    const bg = rgb(css('--panel')), hot = rgb(css('--accent'));
    const img = new ImageData(Q.nc, Q.nc);
    for (let id = 0; id < Q.nc * Q.nc; id++) {
      const a = Math.max(0, Math.min(1, Q.z[id] / 8));
      for (let c = 0; c < 3; c++) img.data[4 * id + c] = Math.round(bg[c] * (1 - a) + hot[c] * a);
      img.data[4 * id + 3] = 255;
    }
    const off = document.createElement('canvas'); off.width = Q.nc; off.height = Q.nc; off.getContext('2d').putImageData(img, 0, 0);
    g.imageSmoothingEnabled = false; g.drawImage(off, ox, oy, size, size);
    const t = Q.t, c = Q.ex.centre;
    g.strokeStyle = css('--ink'); g.lineWidth = 2; g.setLineDash([5, 3]);
    g.strokeRect(ox + (c[0] - t.length_m / 2) * k, oy + (c[1] - t.width_m / 2) * k, t.length_m * k, t.width_m * k); g.setLineDash([]);
    if (Q.found) { g.strokeStyle = css('--accent'); g.lineWidth = 3; g.strokeRect(ox + Q.box[0] * k - 3, oy + Q.box[2] * k - 3, (Q.box[1] - Q.box[0]) * k + 6, (Q.box[3] - Q.box[2]) * k + 6); }
    g.strokeStyle = css('--line'); g.lineWidth = 1; g.strokeRect(ox, oy, size, size);
    drawSide($('v_side'), Q);
    const L = Q.box[1] - Q.box[0], W = Q.box[3] - Q.box[2];
    $('v_big').innerHTML = Q.found ? [
      ['hit', `${nf(Math.max(L, W), 1)} × ${nf(Math.min(L, W), 1)} m`, `outline measured (true ${nf(Math.max(t.length_m, t.width_m))} × ${nf(Math.min(t.length_m, t.width_m))} m)`],
      ['', Q.height === null ? '–' : nf(Q.height, 1) + ' m', `top above the ground (true ${nf(t.height_m)} m)`],
      ['', nf(Q.ex.x.length / (Q.sc.tile_m * Q.sc.tile_m), 0), 'shots per m² from the drone'],
    ].map(([cl, b, x]) => `<div class="${cl}"><b>${b}</b><span>${x}</span></div>`).join('')
      : `<p class="msg">The drone survey did not single out the object here (strongest cell z = ${nf(Q.z[Q.best], 1)}). Try another object or less canopy on the RQ3 tab.</p>`;
    $('v_note').textContent = `A ${nf(Q.sc.tile_m)} m square flown over the flagged spot: ${nf(UAV.footprint_m)} m footprints every ${nf(UAV.spacing_m)} m, ${UAV.passes} flight lines, ${UAV.photons_per_shot} photons per shot, ` +
      `same forest as RQ3. Each pixel is half a metre; magenta means more returns between ground and crowns than the forest gives. Dashed: the true object; solid: the outline the survey measures.`;
  }
  // ------------------------------------------------------------ 2. how the map fills in
  async function computeFill() {
    const { A, S, regionObj } = app();
    if (!A || !A.r) return null;
    const r = A.r, years = S.a_years, which = S.a_ppo === '1' ? 'ascending' : 'both';
    const dur = years * 365.25 * 86400, c = S.a_cloud / 100;
    const lat = r.n_polar ? 0 : r.hardest_lat;
    const reg = S.a_region === 'globe' ? { lon: [-180, 180] } : regionObj();
    const lon0 = ((reg.lon[0] + reg.lon[1]) / 2) * B.D2R;
    const swath = r.swath_m;
    const L = Math.min(20000, Math.max(1000, 70 * swath)), n = 160, cell = L / n;
    const Rc = B.R_EARTH_MEAN * Math.cos(lat * B.D2R);
    const first = new Float32Array(n * n).fill(Infinity);
    const looks = new Uint16Array(n * n);
    const passes = [];
    const orbits = U.tracks || [];
    for (const o of orbits) {
      const cr = B.latitudeCrossings(o, lat, dur, which);
      if (!cr.lon.length) continue;
      const sinAz = Math.min(1, Math.cos(o.inclination_deg * B.D2R) / Math.cos(lat * B.D2R));
      const az = Math.asin(sinAz);
      // the crossings come in branch order; recover times from the orbit
      const step = 2 * Math.PI / o.uRate, u0 = o.u0_deg * B.D2R, i = o.inclination_deg * B.D2R;
      const uA = Math.asin(Math.sin(lat * B.D2R) / Math.sin(i));
      const branches = which === 'ascending' ? [uA] : [uA, Math.PI - uA];
      let k = 0;
      for (const ub of branches) {
        let m = ((ub - u0) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
        const t0 = m / o.uRate;
        const heading = ub === uA ? az : Math.PI - az;
        for (let j = 0; t0 + j * step < dur; j++, k++) {
          let dl = cr.lon[k] - lon0;
          dl = ((dl + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
          const x0 = dl * Rc;
          if (Math.abs(x0) < L) passes.push({ t: t0 + j * step, x0, heading });
        }
      }
    }
    passes.sort((a, b) => a.t - b.t);
    const rng = B.makeRng(77);
    let cloudy = 0;
    const G = 7, field = new Float32Array(n * n);
    for (let p = 0; p < passes.length; p++) {
      const ps = passes[p];
      // cloud field: smooth random pattern at a few-km scale, thresholded so a fraction c is cloud
      const coarse = []; for (let q = 0; q < G * G; q++) coarse.push(rng.random());
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const gx = x / (n - 1) * (G - 1), gy = y / (n - 1) * (G - 1), ix = Math.min(G - 2, Math.floor(gx)), iy = Math.min(G - 2, Math.floor(gy));
        const fx = gx - ix, fy = gy - iy;
        field[y * n + x] = (coarse[iy * G + ix] * (1 - fx) + coarse[iy * G + ix + 1] * fx) * (1 - fy) + (coarse[(iy + 1) * G + ix] * (1 - fx) + coarse[(iy + 1) * G + ix + 1] * fx) * fy;
      }
      const sample = []; for (let q = 0; q < 400; q++) sample.push(field[Math.floor(rng.random() * n * n)]);
      sample.sort((a, b) => a - b);
      const thr = sample[Math.min(399, Math.floor(c * 400))];
      const sa = Math.sin(ps.heading), ca = Math.cos(ps.heading);
      let inStripe = 0, cl = 0;
      for (let y = 0; y < n; y++) {
        const yy = (y + 0.5) * cell - L / 2;
        for (let x = 0; x < n; x++) {
          const xx = (x + 0.5) * cell - L / 2;
          if (Math.abs((xx - ps.x0) * ca - yy * sa) > swath / 2) continue;
          inStripe++;
          const id = y * n + x;
          if (field[id] < thr) { cl++; continue; }
          looks[id]++;
          if (first[id] === Infinity) first[id] = ps.t;
        }
      }
      if (inStripe && cl / inStripe > 0.5) cloudy++;
      if (p % 40 === 39) await tick();
    }
    return { first, looks, n, L, cell, lat, dur, passes: passes.length, cloudy, swath };
  }
  function drawFill() {
    const { css, S, nf } = app();
    const F = U.fill;
    const cv = $('u_fill');
    if (!F) return;
    const w = cv.clientWidth || 400, side = Math.min(w, 420);
    const dpr = window.devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = side * dpr; cv.style.height = side + 'px';
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const tShow = (+S.u_time / 100) * F.dur;
    const img = new ImageData(F.n, F.n);
    const on = rgb(css('--s2')), off = rgb(css('--panel'));
    let mapped = 0;
    for (let k = 0; k < F.n * F.n; k++) {
      const m = F.first[k] <= tShow;
      if (m) mapped++;
      const col = m ? on : off;
      img.data[4 * k] = col[0]; img.data[4 * k + 1] = col[1]; img.data[4 * k + 2] = col[2]; img.data[4 * k + 3] = 255;
    }
    const off2 = document.createElement('canvas'); off2.width = F.n; off2.height = F.n;
    off2.getContext('2d').putImageData(img, 0, 0);
    const ox = (w - side) / 2;
    g.imageSmoothingEnabled = false;
    g.save(); g.translate(ox, side); g.scale(1, -1); g.drawImage(off2, 0, 0, side, side); g.restore();
    g.strokeStyle = css('--line'); g.strokeRect(ox, 0, side, side);
    g.fillStyle = css('--ink'); g.font = '13px "Red Hat Text", sans-serif';
    g.fillText(`${nf(F.L / 1000, 1)} km`, ox + 6, side - 8);
    const share = mapped / (F.n * F.n);
    $('u_fillnote').textContent = `A ${nf(F.L / 1000, 1)} km square at ${nf(F.lat, 1)}° latitude (the hardest one). ${F.passes} passes crossed it in ${nf(S.a_years)} yr; ` +
      `about ${nf(100 * F.cloudy / Math.max(1, F.passes), 0)} % were mostly cloudy. Blue: ground mapped at least once without cloud by ${nf(S.u_time, 0)} % of the period: ${nf(share * 100, 1)} % of the square (target ${nf(S.a_pobs, 0)} %).`;
    // curve
    const pts = [];
    const ts = Array.from(F.first).filter(isFinite).sort((a, b) => a - b);
    for (let q = 0; q <= 50; q++) {
      const t = F.dur * q / 50;
      let lo = 0, hi = ts.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (ts[mid] <= t) lo = mid + 1; else hi = mid; }
      pts.push([100 * q / 50, 100 * lo / (F.n * F.n)]);
    }
    app().lineChart($('u_fillchart'), { series: [{ color: css('--s2'), pts, label: 'mapped' }], xlabel: 'Share of the refresh period (%)', ylabel: 'Area mapped (%)',
      xmin: 0, xmax: 100, ymin: 0, ymax: 100, rightPad: 76, hlines: [{ y: S.a_pobs, label: `target ${nf(S.a_pobs, 0)} %`, color: css('--muted') }],
      marks: [[+S.u_time, share * 100, nf(share * 100, 0) + ' %']] });
  }
  function rgb(s) { const m = s.match(/\d+(\.\d+)?/g) || [0, 0, 0]; return [+m[0], +m[1], +m[2]]; }

  // ------------------------------------------------------------ 3. flood map from the terrain
  const FL = { L: 3000, d: 5 };
  function riverY(x) { return 1500 + 300 * Math.sin(2 * Math.PI * x / 2000) + 60 * Math.sin(2 * Math.PI * x / 700 + 1); }
  function riverSlope(x) { return 300 * 2 * Math.PI / 2000 * Math.cos(2 * Math.PI * x / 2000) + 60 * 2 * Math.PI / 700 * Math.cos(2 * Math.PI * x / 700 + 1); }
  function trueTerrain() {
    const n = FL.L / FL.d, z = new Float32Array(n * n), river = new Uint8Array(n * n);
    const rng = B.makeRng(2024);
    const oct = [[24, 0.18], [12, 0.1], [6, 0.06]].map(([G, a]) => { const v = []; for (let q = 0; q < (G + 1) * (G + 1); q++) v.push(rng.normal()); return { G, a, v }; });
    const noise = (x, y) => {
      let s = 0;
      for (const o of oct) {
        const gx = x / FL.L * o.G, gy = y / FL.L * o.G, ix = Math.min(o.G - 1, Math.floor(gx)), iy = Math.min(o.G - 1, Math.floor(gy)), fx = gx - ix, fy = gy - iy, W = o.G + 1;
        s += o.a * ((o.v[iy * W + ix] * (1 - fx) + o.v[iy * W + ix + 1] * fx) * (1 - fy) + (o.v[(iy + 1) * W + ix] * (1 - fx) + o.v[(iy + 1) * W + ix + 1] * fx) * fy);
      }
      return s;
    };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      // d: distance from the river's centre line, measured across the channel
      const x = (i + 0.5) * FL.d, y = (j + 0.5) * FL.d, yr = riverY(x), d = (y - yr) / Math.hypot(1, riverSlope(x)), ad = Math.abs(d);
      let h = 0.4 + 0.0011 * Math.max(0, ad - 20) + noise(x, y);
      if (ad < 20) { h -= 3 * (1 - (ad / 20) ** 2); river[j * n + i] = 1; }
      if (d < -35 && d > -85) h += 3 * Math.cos((d + 60) / 25 * Math.PI / 2) ** 2;  // embankment on the south bank: 3 m high, 50 m at the base
      z[j * n + i] = h;
    }
    return { n, z, river };
  }
  const VILLAGE = (() => { const pts = [], rng = B.makeRng(5); for (let k = 0; k < 14; k++) { const x = 1250 + rng.uniform(0, 500); pts.push([x, riverY(x) - 260 - rng.uniform(0, 300)]); } return pts; })();
  function degrade(T, res, sigma, seed) {
    const k = Math.max(1, Math.round(res / FL.d)), m = Math.ceil(T.n / k);
    const z = new Float32Array(m * m), river = new Uint8Array(m * m), rng = B.makeRng(seed);
    // height error: smooth over a few hundred metres (as real DEM errors are) plus a little pixel noise
    const G = 10, W = G + 1, coarse = [];
    for (let q = 0; q < W * W; q++) coarse.push(rng.normal());
    const err = new Float32Array(m * m);
    let s2 = 0;
    for (let J = 0; J < m; J++) for (let I = 0; I < m; I++) {
      const gx = (I + 0.5) / m * G, gy = (J + 0.5) / m * G, ix = Math.min(G - 1, Math.floor(gx)), iy = Math.min(G - 1, Math.floor(gy)), fx = gx - ix, fy = gy - iy;
      const v = (coarse[iy * W + ix] * (1 - fx) + coarse[iy * W + ix + 1] * fx) * (1 - fy) + (coarse[(iy + 1) * W + ix] * (1 - fx) + coarse[(iy + 1) * W + ix + 1] * fx) * fy;
      err[J * m + I] = v; s2 += v * v;
    }
    const norm = Math.sqrt(s2 / (m * m)) || 1;
    for (let J = 0; J < m; J++) for (let I = 0; I < m; I++) {
      let s = 0, c = 0, rv = 0;
      for (let j = J * k; j < Math.min(T.n, (J + 1) * k); j++) for (let i = I * k; i < Math.min(T.n, (I + 1) * k); i++) { s += T.z[j * T.n + i]; c++; rv += T.river[j * T.n + i]; }
      z[J * m + I] = s / c + sigma * (0.9 * err[J * m + I] / norm + 0.44 * rng.normal());
      river[J * m + I] = rv > c / 2 ? 1 : 0;
    }
    return { n: m, k, z, river };
  }
  function flood(D, level) {
    const wet = new Uint8Array(D.n * D.n), q = [];
    for (let id = 0; id < D.n * D.n; id++) if (D.river[id]) { wet[id] = 1; q.push(id); }
    while (q.length) {
      const id = q.pop(), i = id % D.n, j = (id - i) / D.n;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj;
        if (a < 0 || b < 0 || a >= D.n || b >= D.n) continue;
        const nb = b * D.n + a;
        if (!wet[nb] && D.z[nb] < level) { wet[nb] = 1; q.push(nb); }
      }
    }
    return wet;
  }
  function fineWet(D, wet, nFine) { // flood on the 5 m grid, from a coarser one
    const out = new Uint8Array(nFine * nFine);
    for (let j = 0; j < nFine; j++) for (let i = 0; i < nFine; i++) out[j * nFine + i] = wet[Math.floor(j / D.k) * D.n + Math.floor(i / D.k)];
    return out;
  }
  function breachLevel(D, nFine) { // lowest river level that floods a house on this terrain model (bisection, 2 cm)
    const anyHouse = (level) => { const w = fineWet(D, flood(D, level), nFine); return VILLAGE.some(([x, y]) => w[Math.floor(y / FL.d) * nFine + Math.floor(x / FL.d)]); };
    let lo = 0, hi = 8;
    if (anyHouse(lo)) return 0;
    while (hi - lo > 0.02) { const mid = (lo + hi) / 2; if (anyHouse(mid)) hi = mid; else lo = mid; }
    return hi;
  }
  function computeFlood() {
    const { A, Bres, S } = app();
    if (!U.truth) { U.truth = trueTerrain(); U.truth.k = 1; U.truth.breach = breachLevel(U.truth, U.truth.n); }
    const T = U.truth, level = +S.u_level;
    const lidarRes = Math.max(FL.d, A && A.r ? S.a_res : 30), lidarSig = Bres ? Bres.geo.vertical_m : 0.2;
    const key = JSON.stringify([lidarRes, lidarSig, S.u_cres, S.u_csig]);
    if (!U.dems || U.dems.key !== key) {
      const Dl = degrade(T, lidarRes, lidarSig, 11), Dc = degrade(T, S.u_cres, S.u_csig, 12);
      Dl.breach = breachLevel(Dl, T.n); Dc.breach = breachLevel(Dc, T.n);
      U.dems = { key, Dl, Dc };
    }
    const { Dl, Dc } = U.dems;
    const wT = flood(T, level);
    const wL = fineWet(Dl, flood(Dl, level), T.n), wC = fineWet(Dc, flood(Dc, level), T.n);
    const iou = (a) => { let i = 0, u = 0; for (let k = 0; k < a.length; k++) { if (a[k] && wT[k]) i++; if (a[k] || wT[k]) u++; } return u ? i / u : 1; };
    const houses = (w) => VILLAGE.filter(([x, y]) => w[Math.floor(y / FL.d) * T.n + Math.floor(x / FL.d)]).length;
    U.flood = { level, panels: [
      { title: 'True terrain (5 m)', D: T, wet: wT, iou: 1, houses: houses(wT), breach: T.breach },
      { title: `BHU-NETRA LiDAR DEM (${app().nf(lidarRes)} m, ± ${app().nf(lidarSig, 2)} m)`, D: Dl, wet: wL, iou: iou(wL), houses: houses(wL), breach: Dl.breach },
      { title: `Today's free DEM (${app().nf(S.u_cres)} m, ± ${app().nf(S.u_csig)} m)`, D: Dc, wet: wC, iou: iou(wC), houses: houses(wC), breach: Dc.breach },
    ] };
  }
  function drawFlood() {
    const F = U.flood; if (!F) return;
    const { css, nf } = app();
    const water = rgb(css('--s2'));
    F.panels.forEach((P, idx) => {
      const cv = $('u_flood' + idx);
      const w = cv.clientWidth || 300;
      const dpr = window.devicePixelRatio || 1;
      cv.width = w * dpr; cv.height = w * dpr; cv.style.height = w + 'px';
      const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = P.D.n, img = new ImageData(n, n);
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const id = j * n + i, o = 4 * ((n - 1 - j) * n + i);
        const fineWetCell = P.wet[Math.min(F.panels[0].D.n - 1, j * P.D.k) * F.panels[0].D.n + Math.min(F.panels[0].D.n - 1, i * P.D.k)];
        if (fineWetCell) { img.data[o] = water[0]; img.data[o + 1] = water[1]; img.data[o + 2] = water[2]; }
        else { const t = Math.max(0, Math.min(1, (P.D.z[id] + 0.5) / 4)); img.data[o] = 214 - 90 * t; img.data[o + 1] = 205 - 70 * t; img.data[o + 2] = 170 - 80 * t; }
        img.data[o + 3] = 255;
      }
      const off = document.createElement('canvas'); off.width = n; off.height = n; off.getContext('2d').putImageData(img, 0, 0);
      g.imageSmoothingEnabled = false; g.drawImage(off, 0, 0, w, w);
      const nf5 = F.panels[0].D.n;
      for (const [x, y] of VILLAGE) {
        const flooded = P.wet[Math.floor(y / FL.d) * nf5 + Math.floor(x / FL.d)];
        g.fillStyle = flooded ? css('--accent') : '#ffffff'; g.strokeStyle = '#121833'; g.lineWidth = 1;
        const px = x / FL.L * w, py = w - y / FL.L * w;
        g.fillRect(px - 3.5, py - 3.5, 7, 7); g.strokeRect(px - 3.5, py - 3.5, 7, 7);
      }

      $('u_fl' + idx).innerHTML = `<b>${app().esc(P.title)}</b><br>${idx ? `Flood-extent overlap with the truth (IoU): <b>${nf(P.iou, 2)}</b><br>` : ''}Houses flooded: <b>${P.houses} of ${VILLAGE.length}</b><br>Village floods once the river passes <b>${nf(P.breach, 1)} m</b>`;
    });
    const [T, L, C] = F.panels;
    $('u_floodnote').textContent = `River ${nf(F.level, 1)} m above the datum. An embankment on the south bank (crest about 3.4 m, 50 m wide at the base) protects the village (squares; magenta = flooded). ` +
      `In truth the village floods only above ${nf(T.breach, 1)} m. The LiDAR DEM says ${nf(L.breach, 1)} m${L.breach < T.breach - 0.3 ? ' (a coarse grid averages the embankment down; a finer map resolution on RQ1 keeps more of it)' : ''}; the free DEM says ${nf(C.breach, 1)} m. ` +
      `Flood-extent overlap with the truth (IoU) at this level: LiDAR ${nf(L.iou, 2)}, free DEM ${nf(C.iou, 2)}. Synthetic floodplain; water spreads only to ground connected to the river and lower than the water.`;
  }

  // ------------------------------------------------------------ 4. mission summary
  function summary() {
    const { A, Bres, E, S, nf, regionObj } = app();
    const F = U.flood, fill = U.fill;
    const reg = S.a_region === 'globe' ? 'the whole Earth' : regionObj().name;
    const lines = [];
    if (A && A.r) {
      lines.push(['Mapping goal', `${nf(S.a_res)} m map of ${reg}, new every ${nf(S.a_years)} yr, ${nf(S.a_cloud)} % cloud, ${nf(S.a_pobs)} % chance of a cloud-free look`]);
      lines.push(['Constellation (RQ1)', `${A.r.satellites} satellites${A.r.n_polar ? ` (${A.r.n_polar} polar + ${A.r.n_inclined} at ${A.r.inclination_deg}°)` : ` at ${A.r.inclination_deg}° inclination`}, ${nf(A.p.altitude_m / 1e3)} km, ${nf(S.a_power)} W laser, ${nf(A.e * 1e3, 2)} mJ per shot, ${nf(A.r.swath_m, 0)} m swath; about US$ ${nf(A.r.satellites * S.a_cost / 1000, 1)} bn`]);
      if (fill) { const m = Array.from(fill.first).filter(isFinite).length / (fill.n * fill.n); lines.push(['Check by simulation', `${nf(m * 100, 1)} % of a ${nf(fill.L / 1000, 1)} km test square mapped cloud-free in one refresh period (target ${nf(S.a_pobs)} %)`]); }
    }
    if (Bres) lines.push(['Accuracy (RQ2)', `height ± ${nf(Bres.geo.vertical_m, 2)} m and position ± ${nf(Bres.geo.horizontal_m, 2)} m per point (1σ); ground found through up to ${nf(Bres.bs * 100, 1)} % canopy (${S.b_light})`]);
    if (E) lines.push(['Hidden targets (RQ3)', `smallest square target ${E.smallest === null ? 'none up to ' + nf(E.sc.tile_m / 2) + ' m' : nf(E.smallest) + ' m'} found ${nf(S.e_pd)} % of the time under ${nf(S.e_cc)} % canopy (footprint ${nf(S.e_d)} m, spacing ${nf(S.e_sp)} m); AI classifier F1 ${nf(E.ai.f1, 2)} on a ${nf(S.e_l)} × ${nf(S.e_w)} m target`]);
    const Z = U.site, Q = U.uav;
    if (Z) lines.push(['Site watched', `${nf(Z.lat, 2)}°, ${nf(Z.lon, 2)}°: ${nf(Z.map.length / Z.win * 365.25 * 86400, 1)} mapping passes a year, about ${nf(Z.lamMap / Z.period * 365.25 * 86400, 1)} of them cloud-free; with pointing up to ${nf(Z.theta * B.R2D, 0)}°, a cloud-free look every ${Z.taskClear.length ? fmtDays(Z.win / Z.taskClear.length) : '–'}`]);
    if (E && Z) lines.push(['Hidden object at the site', `${nf(E.pdT * 100, 0)} % chance per cloud-free look; ${nf(100 * (1 - Math.exp(-E.pdT * Z.lamMap)), 0)} % chance of a flag within one mapping cycle, ${nf(100 * (1 - Math.exp(-E.pdT * Z.lam30)), 0)} % within 30 days with pointing`]);
    if (Q && Q.found) lines.push(['UAV confirmation', `outline ${nf(Math.max(Q.box[1] - Q.box[0], Q.box[3] - Q.box[2]), 1)} × ${nf(Math.min(Q.box[1] - Q.box[0], Q.box[3] - Q.box[2]), 1)} m, top ${Q.height === null ? '–' : nf(Q.height, 1) + ' m'} (true ${nf(Q.t.length_m)} × ${nf(Q.t.width_m)} × ${nf(Q.t.height_m)} m)`]);
    if (F) lines.push(['Flood use case', `flood-extent IoU ${nf(F.panels[1].iou, 2)} with the LiDAR DEM vs ${nf(F.panels[2].iou, 2)} with today's free DEM; houses flooded ${F.panels[1].houses} vs ${F.panels[2].houses} (truth ${F.panels[0].houses}); village floods above ${nf(F.panels[1].breach, 1)} m vs ${nf(F.panels[2].breach, 1)} m (truth ${nf(F.panels[0].breach, 1)} m)`]);
    $('u_sum').innerHTML = '<tbody>' + lines.map(([k, v]) => `<tr><th>${app().esc(k)}</th><td>${app().esc(v)}</td></tr>`).join('') + '</tbody>';
    U.summaryText = lines.map(([k, v]) => `${k}: ${v}`).join('\n') + '\nModel results under stated assumptions (BHU-NETRA simulator).';
  }

  // ------------------------------------------------------------ wiring
  function visible() { return document.querySelector('section[data-view="usecase"]').classList.contains('on'); }
  async function refresh(force) {
    const { A, Bres, E, S } = app();
    bindMission(); drawMission();
    const key = JSON.stringify([A && A.r, S.a_years, S.a_cloud, S.a_ppo, S.a_region, Bres && Bres.geo.vertical_m]);
    if (!force && key === stamp && U.fill !== undefined && U.site) { drawAll(); return; }
    stamp = key;
    U.tracks = designOrbits();
    U.site = computeSite();
    drawSky(); drawSite(); drawDetect();
    if (E && !U.uav) { U.uav = await computeUav(); drawUav(); }
    const big = A && A.r ? A.r.satellites * S.a_years * 5700 : 0;
    $('u_fillnote').textContent = big > 4e6 ? 'Too many passes to simulate in a browser for this design; shorten the refresh period or use the Python package.' : 'Simulating passes and clouds…';
    U.fill = big > 4e6 ? null : await computeFill();
    drawFill();
    computeFlood(); drawFlood();
    summary();
  }
  function drawAll() { drawMission(); drawSky(); drawSite(); drawDetect(); drawUav(); drawFill(); drawFlood(); summary(); }
  function siteChanged() { U.site = computeSite(); drawSky(); drawSite(); drawDetect(); summary(); }
  async function onE() { // a new RQ3 run has finished
    U.uav = await computeUav();
    if (visible()) { drawDetect(); drawUav(); summary(); }
  }
  function init() {
    const { S } = app();
    const on = (id, f) => $(id).addEventListener('input', f);
    const set = (id) => { $(id).value = S[id]; };
    ['u_window', 'u_time', 'u_level', 'u_cres', 'u_csig', 'u_view', 'u_point'].forEach(set);
    $('d_obj').innerHTML = OBJECTS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('') + '<option value="" hidden>Custom (RQ3 tab)</option>';
    $('s_site').innerHTML = `<option value="auto">Centre of the region</option>` + Object.entries(SITES).map(([k, v]) => `<option value="${k}">${v[0]} (${v[1]}°N, ${v[2]}°E)</option>`).join('') + '<option value="custom">Custom</option>';
    const syncSite = () => { $('s_site').value = S.u_sitemode; const [la, lo] = siteLatLon(); $('s_lat').value = +la.toFixed(2); $('s_lon').value = +lo.toFixed(2); };
    syncSite();
    $('m_region').addEventListener('change', () => { onMission(); syncSite(); });
    $('m_res').addEventListener('change', onMission); $('m_years').addEventListener('change', onMission);
    $('s_site').addEventListener('change', (ev) => { S.u_sitemode = ev.target.value; if (ev.target.value === 'custom') { S.u_slat = +$('s_lat').value; S.u_slon = +$('s_lon').value; } app().save(); syncSite(); siteChanged(); });
    const custom = () => {
      const la = +$('s_lat').value, lo = +$('s_lon').value;
      if (!isFinite(la) || !isFinite(lo) || Math.abs(la) > 89) return;
      Object.assign(S, { u_sitemode: 'custom', u_slat: la, u_slon: ((lo + 540) % 360) - 180 }); app().save(); $('s_site').value = 'custom'; siteChanged();
    };
    $('s_lat').addEventListener('change', custom); $('s_lon').addEventListener('change', custom);
    $('u_point').addEventListener('change', (ev) => { S.u_point = Math.max(0, Math.min(30, +ev.target.value || 0)); ev.target.value = S.u_point; app().save(); siteChanged(); });
    $('d_obj').addEventListener('change', (ev) => {
      const name = ev.target.value; if (!app().PRESETS.e_cpreset[name]) return;
      $('d_big').innerHTML = '<p class="msg">Running the RQ3 Monte Carlo for this object…</p>';
      app().setE(Object.assign({ e_cpreset: name }, app().PRESETS.e_cpreset[name]));
    });
    $('u_view').addEventListener('change', (ev) => { S.u_view = ev.target.value; app().save(); $('u_windowlab').style.display = S.u_view === 'map' ? '' : 'none'; drawSky(); });
    $('u_windowlab').style.display = S.u_view === 'map' ? '' : 'none';
    on('u_window', (ev) => { S.u_window = ev.target.value; app().save(); drawSky(); });
    on('u_time', (ev) => { S.u_time = +ev.target.value; app().save(); drawFill(); summary(); });
    on('u_level', (ev) => { S.u_level = +ev.target.value; $('u_levelv').textContent = (+ev.target.value).toFixed(1) + ' m'; app().save(); computeFlood(); drawFlood(); summary(); });
    $('u_levelv').textContent = (+S.u_level).toFixed(1) + ' m';
    $('u_cres').addEventListener('change', (ev) => { S.u_cres = Math.max(5, +ev.target.value || 30); app().save(); computeFlood(); drawFlood(); summary(); });
    $('u_csig').addEventListener('change', (ev) => { S.u_csig = Math.max(0, +ev.target.value || 0); app().save(); computeFlood(); drawFlood(); summary(); });
    $('u_play').addEventListener('click', play);
    $('u_copy').addEventListener('click', (ev) => app().copyText(U.summaryText || '', ev.target));
    bindGlobe();
    let lastW = 0;
    new ResizeObserver(() => { const w = $('u_world').clientWidth; if (w && w !== lastW && U.site) { lastW = w; drawAll(); } }).observe($('u_world'));
  }
  window.BHU_USECASE = { init, refresh, onE };
}
