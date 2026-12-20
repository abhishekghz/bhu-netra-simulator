/* BHU-NETRA simulator: outside data in the browser (same rules as bhunetra/data.py).
 *
 * readTLE     two-line element sets -> circular orbits for the simulation, carried to a
 *             common start (latest epoch) with the J2 drift of the node
 * readLAS     LAS 1.0-1.4 point clouds (uncompressed), any point format
 * readXYZ     text point clouds: x y z [class], comma or space separated, header allowed
 * summary     point count, area, density, height range
 */
(function (root) {
  'use strict';
  const B = root.BHU || (typeof require !== 'undefined' ? require('./core.js') : null);
  const D2R = Math.PI / 180, J2 = 1.08262668e-3;

  function tleEpoch(f) {
    const yy = +f.slice(0, 2), year = yy < 57 ? 2000 + yy : 1900 + yy;
    return Date.UTC(year, 0, 1) + (parseFloat(f.slice(2)) - 1) * 86400e3;
  }
  const gmstDeg = (ms) => ((280.46061837 + 360.98564736629 * (ms - Date.UTC(2000, 0, 1, 12)) / 86400e3) % 360 + 360) % 360;

  function readTLE(text, startMs) {
    const lines = String(text).split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim());
    const sats = [];
    let name = null;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l.startsWith('1 ') && lines[i + 1] && lines[i + 1].startsWith('2 ')) {
        const l2 = lines[i + 1], n = parseFloat(l2.slice(52, 63)) * 2 * Math.PI / 86400, a = Math.cbrt(B.MU_EARTH / n ** 2);
        sats.push({ name: name || l.slice(2, 7).trim(), inc: parseFloat(l2.slice(8, 16)), raanI: parseFloat(l2.slice(17, 25)),
          argp: parseFloat(l2.slice(34, 42)), M: parseFloat(l2.slice(43, 51)), n, a, h: (a - B.R_EARTH_MEAN) / 1e3, epoch: tleEpoch(l.slice(18, 32).trim()) });
        name = null; i++;
      } else name = l.startsWith('0 ') ? l.slice(2).trim() : l.trim();
    }
    if (!sats.length) throw new Error('No two-line element sets found');
    const t0 = startMs || Math.max(...sats.map((s) => s.epoch));
    for (const s of sats) {
      const dt = (t0 - s.epoch) / 1e3, rate = -1.5 * J2 * (B.R_EARTH_EQ / s.a) ** 2 * s.n * Math.cos(s.inc * D2R);
      s.raan = (((s.raanI + rate * dt / D2R - gmstDeg(t0)) % 360) + 360) % 360;
      s.u0 = (((s.argp + s.M + s.n * dt / D2R) % 360) + 360) % 360;
    }
    return { sats: sats.map(({ name, h, inc, raan, u0 }) => ({ name, h, inc, raan, u0 })), start: new Date(t0).toISOString() };
  }

  function readLAS(buf) {
    const dv = new DataView(buf), sig = String.fromCharCode(...new Uint8Array(buf, 0, 4));
    if (sig !== 'LASF') throw new Error('Not a LAS file');
    const minor = dv.getUint8(25), off = dv.getUint32(96, true), fmtByte = dv.getUint8(104), rec = dv.getUint16(105, true);
    if (fmtByte & 0x80) throw new Error('Compressed LAS (LAZ): save it as plain LAS first');
    const fmt = fmtByte & 0x3f;
    let n = dv.getUint32(107, true);
    if (minor >= 4 && n === 0) n = Number(dv.getBigUint64(247, true));
    n = Math.min(n, Math.floor((buf.byteLength - off) / rec));
    const s = [dv.getFloat64(131, true), dv.getFloat64(139, true), dv.getFloat64(147, true)];
    const o = [dv.getFloat64(155, true), dv.getFloat64(163, true), dv.getFloat64(171, true)];
    const x = new Float64Array(n), y = new Float64Array(n), z = new Float64Array(n), cls = new Uint8Array(n);
    for (let k = 0, p = off; k < n; k++, p += rec) {
      x[k] = dv.getInt32(p, true) * s[0] + o[0]; y[k] = dv.getInt32(p + 4, true) * s[1] + o[1]; z[k] = dv.getInt32(p + 8, true) * s[2] + o[2];
      cls[k] = fmt >= 6 ? dv.getUint8(p + 16) : dv.getUint8(p + 15) & 0x1f;
    }
    return { x, y, z, cls };
  }

  function readXYZ(text) {
    const X = [], Y = [], Z = [], C = [];
    for (const line of String(text).split(/\r?\n/)) {
      const p = line.split(/[\s,;]+/).filter(Boolean);
      if (p.length < 3) continue;
      const v = p.map(Number);
      if (!isFinite(v[0]) || !isFinite(v[1]) || !isFinite(v[2])) { if (X.length) throw new Error('Text in the middle of the numbers: ' + line.slice(0, 40)); continue; }
      X.push(v[0]); Y.push(v[1]); Z.push(v[2]); C.push(p.length > 3 && isFinite(v[3]) ? v[3] : 0);
    }
    if (!X.length) throw new Error('No x y z rows found');
    return { x: Float64Array.from(X), y: Float64Array.from(Y), z: Float64Array.from(Z), cls: Uint8Array.from(C) };
  }

  function summary(P) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let k = 0; k < P.x.length; k++) {
      const x = P.x[k], y = P.y[k], z = P.z[k];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const area = Math.max(1e-6, (x1 - x0) * (y1 - y0));
    return { n: P.x.length, x0, x1, y0, y1, z0, z1, area, density: P.x.length / area, spacing: Math.sqrt(area / P.x.length) };
  }

  // TLE text for circular orbits: sats = [{ name, h (km), inc, raan (inertial), M }] (deg), epoch in ms
  function writeTLE(sats, epochMs) {
    const e = new Date(epochMs), yy = String(e.getUTCFullYear() % 100).padStart(2, '0');
    const doy = (epochMs - Date.UTC(e.getUTCFullYear(), 0, 1)) / 86400e3 + 1;
    const f = (x, w, d) => x.toFixed(d).padStart(w), sum = (l) => [...l].reduce((a, ch) => a + (/\d/.test(ch) ? +ch : ch === '-' ? 1 : 0), 0) % 10;
    return sats.map((o, k) => {
      const num = String(90001 + k).padStart(5, '0'), n = Math.sqrt(B.MU_EARTH / (B.R_EARTH_MEAN + o.h * 1e3) ** 3) * 86400 / (2 * Math.PI);
      const l1 = `1 ${num}U 26001A   ${yy}${f(doy, 12, 8).replace(/ /g, '0')}  .00000000  00000-0  00000-0 0  999`;
      const l2 = `2 ${num} ${f(o.inc, 8, 4)} ${f(((o.raan % 360) + 360) % 360, 8, 4)} 0001000 ${f(0, 8, 4)} ${f(((o.M % 360) + 360) % 360, 8, 4)} ${f(n, 11, 8)}${f(1, 5, 0)}`;
      return `${o.name}\n${l1}${sum(l1)}\n${l2}${sum(l2)}`;
    }).join('\n') + '\n';
  }

  Object.assign(B, { writeTLE, readTLE, readLAS, readXYZ, pointsSummary: summary, gmstDeg });
  if (typeof module !== 'undefined' && module.exports) module.exports = B;
})(typeof globalThis !== 'undefined' ? globalThis : this);
