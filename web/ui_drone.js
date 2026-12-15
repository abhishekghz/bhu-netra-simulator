/* BHU-NETRA simulator: the Drone tab (Tier-2 target recognition). */
{
  const B = window.BHU;
  const app = () => window.BHU_APP;
  const $ = (id) => document.getElementById(id);
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const NAMES = ['vehicle', 'tent', 'person', 'bush'];
  const COL = ['#e0457b', '#e8a33d', '#3b8fd9', '#4fae78'];
  let A = null, scene = 0, busy = false;

  function canvas(cv, ratio) {
    const w = cv.clientWidth || 400, h = Math.round(w * ratio), dpr = window.devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = h * dpr; cv.style.height = h + 'px';
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { g, w, h };
  }

  async function run() {
    if (busy) return; busy = true;
    const { S } = app();
    $('q_run').disabled = true; $('q_big').innerHTML = '<p class="msg">Training and testing…</p>';
    await tick();
    A = B.runAtr({ density: +S.q_density, cover: S.q_cover / 100, closure: S.q_closure / 100, nets: S.q_nets / 100 });
    scene = 0;
    draw();
    $('q_run').disabled = false; busy = false;
  }

  function draw() {
    if (!A) return;
    const { nf, css } = app(), c = A.conf;
    const per = (k) => { const n = c[k].reduce((a, b) => a + b, 0); return n ? c[k][k] / n : NaN; };
    $('q_big').innerHTML = [
      ['hit', nf(A.accuracy * 100, 0) + ' %', 'named correctly (of objects found)'],
      ['', nf(A.found * 100, 0) + ' %', 'objects found'],
      ['', nf(per(0) * 100, 0) + ' %', 'vehicles found and named'],
      ['', String(A.extra), `false objects in ${A.scenes.length} test plots`],
    ].map(([cl, b, x]) => `<div class="${cl}"><b>${b}</b><span>${x}</span></div>`).join('');
    // confusion table
    $('q_tab').innerHTML = `<thead><tr><th>True object</th>${NAMES.map((n) => `<th>${n}</th>`).join('')}<th>not found</th></tr></thead><tbody>` +
      c.map((r, k) => `<tr><td><b>${NAMES[k]}</b></td>${r.map((v, j) => `<td class="n"${j === k ? ' style="color:var(--accent);font-weight:700"' : ''}>${v}</td>`).join('')}</tr>`).join('') + '</tbody>';
    const r = A.scenes[scene];
    $('q_scene').textContent = `Test plot ${scene + 1} of ${A.scenes.length}`;
    drawTop(r, css); draw3d(r, css);
  }

  // top view: what the drone found and what the classifier called it
  function drawTop(r, css) {
    const { g, w } = canvas($('q_top'), 1), W = r.sc.W, s = w / W, P = r.P;
    g.fillStyle = css('--panel'); g.fillRect(0, 0, w, w);
    for (let k = 0; k < P.n; k += 3) { // ground and crowns, faint
      g.fillStyle = P.kind[k] === 2 ? 'rgba(79,174,120,.18)' : 'rgba(138,90,43,.16)';
      g.fillRect(P.x[k] * s, w - P.y[k] * s, 1.2, 1.2);
    }
    for (const t of r.sc.objs) { // truth: dashed outline
      g.save(); g.translate(t.x * s, w - t.y * s); g.rotate(-t.yaw);
      g.setLineDash([3, 3]); g.strokeStyle = css('--muted'); g.lineWidth = 1;
      const ext = t.net ? 2 : 0; g.strokeRect(-(t.l + ext) / 2 * s, -(t.w + ext) / 2 * s, (t.l + ext) * s, (t.w + ext) * s); g.restore();
    }
    g.font = '600 12px "Red Hat Text", sans-serif';
    for (const o of r.G) {
      const col = COL[o.pred];
      g.fillStyle = col;
      for (const k of o.pts) g.fillRect(P.x[k] * s - 1, w - P.y[k] * s - 1, 2.2, 2.2);
      const ok = o.truth === o.pred, label = NAMES[o.pred] + (o.truth < 0 ? ' (false)' : ok ? '' : ' ✗');
      g.fillStyle = 'rgba(255,255,255,.85)'; const tw = g.measureText(label).width;
      const lx = Math.min(w - tw - 6, Math.max(2, o.x * s + 8)), ly = Math.max(14, w - o.y * s - 8);
      g.fillRect(lx - 2, ly - 11, tw + 4, 14);
      g.fillStyle = ok ? '#121833' : '#c62828'; g.fillText(label, lx, ly);
    }
    g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(6, w - 24, 10 * s + 46, 18);
    g.fillStyle = '#121833'; g.fillRect(10, w - 12, 10 * s, 3); g.font = '11px "Red Hat Text", sans-serif'; g.fillText('10 m', 14 + 10 * s, w - 9);
  }

  // 3D view from the side; trees can be hidden to see what is under them
  function draw3d(r, css) {
    const { S } = app(), { g, w, h } = canvas($('q_3d'), 1), P = r.P, W = r.sc.W;
    const az = 0.6, el = 0.55, ca = Math.cos(az), sa = Math.sin(az), ce = Math.cos(el), se = Math.sin(el), ids = [];
    const zt = S.q_hide ? 3 : 16;
    const raw = (x, y, z) => { const u = (x - W / 2) * ca - (y - W / 2) * sa, v = (x - W / 2) * sa + (y - W / 2) * ca; return [u, -(v * se + z * ce), v]; };
    const box = [[0, 0, 0], [W, 0, 0], [0, W, 0], [W, W, 0], [0, 0, zt], [W, W, zt], [W, 0, zt], [0, W, zt]].map(([x, y, z]) => raw(x, y, z));
    const u0 = Math.min(...box.map((p) => p[0])), u1 = Math.max(...box.map((p) => p[0])), v0 = Math.min(...box.map((p) => p[1])), v1 = Math.max(...box.map((p) => p[1]));
    const sc = Math.min(w / (u1 - u0), h / (v1 - v0)) * 0.96;
    const proj = (x, y, z) => { const p = raw(x, y, z); return [w / 2 + (p[0] - (u0 + u1) / 2) * sc, h / 2 + (p[1] - (v0 + v1) / 2) * sc, p[2]]; };
    const hide = S.q_hide;
    const pred = new Int8Array(P.n).fill(-1);
    for (const o of r.G) for (const k of o.pts) pred[k] = o.pred;
    for (let k = 0; k < P.n; k++) if (!(hide && P.kind[k] === 2) && (pred[k] >= 0 || k % 2 === 0)) ids.push(k);
    const pr = ids.map((k) => proj(P.x[k], P.y[k], r.hag[k]));
    const order = ids.map((_, i) => i).sort((a, b) => pr[b][2] - pr[a][2]);
    g.fillStyle = css('--panel'); g.fillRect(0, 0, w, h);
    for (const i of order) {
      const k = ids[i], [x, y] = pr[i];
      g.fillStyle = pred[k] >= 0 ? COL[pred[k]] : P.kind[k] === 2 ? 'rgba(47,125,79,.55)' : 'rgba(138,90,43,.35)';
      const d = pred[k] >= 0 ? 2.2 : 1.4; g.fillRect(x - d / 2, y - d / 2, d, d);
    }
  }

  const FIELDS = ['q_density', 'q_cover', 'q_closure', 'q_nets'];
  function init() {
    const { S } = app();
    for (const id of FIELDS) { $(id).value = S[id]; $(id).addEventListener('change', (ev) => { S[id] = +ev.target.value; app().save(); run(); }); }
    $('q_hide').checked = !!S.q_hide;
    $('q_hide').addEventListener('change', (ev) => { S.q_hide = ev.target.checked; app().save(); draw(); });
    $('q_run').addEventListener('click', run);
    $('q_next').addEventListener('click', () => { if (A) { scene = (scene + 1) % A.scenes.length; draw(); } });
  }
  async function show() { if (!A) await run(); else draw(); }
  window.BHU_DRONE = { init, show, get A() { return A; } };
}
