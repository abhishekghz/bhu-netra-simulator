/* BHU-NETRA simulator: viewing geometry, revisit, and a spaceborne radar (SAR).
 * Spherical Earth. Browser: extends window.BHU. Node: require('./radar.js') after core.js.
 *
 * Geometry      slant range, off-nadir angle, incidence angle, ground distance, access width
 * Revisit       mean time between looks at a site for N satellites (random phasing)
 * SAR           resolution, swath, antenna gain, noise-equivalent sigma zero (NESZ)
 * Foliage       two-way loss through a tree canopy (Weissberger 1982)
 * Detection     a target under trees against forest clutter, CFAR (Swerling 1 in exponential clutter)
 */
(function (root) {
  'use strict';
  const B = root.BHU || (typeof require !== 'undefined' ? require('./core.js') : null);
  const Re = B.R_EARTH_MEAN, D2R = Math.PI / 180, R2D = 180 / Math.PI, K_BOLTZ = 1.380649e-23;
  const db = (x) => 10 * Math.log10(x), lin = (d) => 10 ** (d / 10);

  // ------------------------------------------------------------ geometry
  const orbitalVelocity = (h) => Math.sqrt(B.MU_EARTH / (Re + h));
  // distance from the satellite to a point seen at elevation angle e (deg) above the horizon
  const slantRange = (h, eDeg) => { const e = eDeg * D2R; return Math.sqrt((Re + h) ** 2 - (Re * Math.cos(e)) ** 2) - Re * Math.sin(e); };
  // off-nadir angle (deg) at the satellite for a point at elevation e
  const offNadirFromElevation = (h, eDeg) => Math.asin(Re * Math.cos(eDeg * D2R) / (Re + h)) * R2D;
  // elevation (deg) of the satellite seen from the ground when it looks eta (deg) off nadir
  const elevationFromOffNadir = (h, etaDeg) => Math.acos(Math.min(1, (Re + h) * Math.sin(etaDeg * D2R) / Re)) * R2D;
  // incidence angle on the ground (deg) for an off-nadir look angle eta
  const incidenceFromOffNadir = (h, etaDeg) => Math.asin(Math.min(1, (Re + h) / Re * Math.sin(etaDeg * D2R))) * R2D;
  // ground distance (m) from the point below the satellite to the point seen eta off nadir
  const groundDistance = (h, etaDeg) => Re * ((90 - elevationFromOffNadir(h, etaDeg) - etaDeg) * D2R);
  // width of ground (m) a satellite can look at when it may point up to eta off nadir, both sides
  const accessWidth = (h, etaDeg) => 2 * groundDistance(h, etaDeg);

  // ------------------------------------------------------------ revisit
  // looks per second at a point on latitude lat, for one satellite seeing a strip `width` (m) wide;
  // `perOrbit` = 2 counts both the northbound and the southbound pass, 1 only one of them
  function looksPerSecond(h, incDeg, latDeg, width, perOrbit) {
    const ci = Math.cos(incDeg * D2R), cl = Math.cos(latDeg * D2R);
    if (Math.abs(latDeg) > Math.min(incDeg, 180 - incDeg) + 1e-9) return 0;
    const cosAz = Math.sqrt(Math.max(1e-6, 1 - (ci / cl) ** 2));
    const share = Math.min(1, width / cosAz / B.latitudeCircumference(latDeg));
    return (perOrbit === undefined ? 2 : perOrbit) * share / B.orbitPeriod(h);
  }
  // mean hours between looks with n satellites in random phase
  const revisitHours = (n, h, incDeg, latDeg, width, perOrbit) => 1 / (n * looksPerSecond(h, incDeg, latDeg, width, perOrbit)) / 3600;
  // satellites needed for a mean revisit of `hours`
  const satellitesForRevisit = (hours, h, incDeg, latDeg, width, perOrbit) => Math.ceil(1 / (hours * 3600 * looksPerSecond(h, incDeg, latDeg, width, perOrbit)));
  // chance of at least one look within `hours`
  const chanceOfLook = (hours, n, h, incDeg, latDeg, width, perOrbit) => 1 - Math.exp(-n * looksPerSecond(h, incDeg, latDeg, width, perOrbit) * hours * 3600);

  // ------------------------------------------------------------ SAR
  const SAR_BANDS = {
    C: { freq_ghz: 5.405, bandwidth_mhz: 56, antenna_length_m: 12.3, antenna_width_m: 0.82, power_w: 360, forest_sigma0_db: -7 },  // Sentinel-1-like
    L: { freq_ghz: 1.257, bandwidth_mhz: 80, antenna_length_m: 12, antenna_width_m: 3, power_w: 150, forest_sigma0_db: -9 },        // NISAR-like
    P: { freq_ghz: 0.435, bandwidth_mhz: 6, antenna_length_m: 12, antenna_width_m: 6, power_w: 20, forest_sigma0_db: -10 },         // BIOMASS-like
  };
  const SAR_DEFAULT = Object.assign({ incidence_deg: 35, noise_figure_db: 3, losses_db: 4, temperature_k: 290, efficiency: 0.6 }, SAR_BANDS.L);
  const wavelength = (fGhz) => B.C_LIGHT / (fGhz * 1e9);
  const antennaGain = (La, Wa, lam, eff) => 4 * Math.PI * (eff === undefined ? 0.6 : eff) * La * Wa / lam ** 2;
  // look angle (deg) that gives incidence th on the ground
  const offNadirFromIncidence = (h, thDeg) => Math.asin(Re / (Re + h) * Math.sin(thDeg * D2R)) * R2D;
  function sar(p, h) {
    p = Object.assign({}, SAR_DEFAULT, p || {});
    const lam = wavelength(p.freq_ghz), th = p.incidence_deg * D2R, B_hz = p.bandwidth_mhz * 1e6;
    const eta = offNadirFromIncidence(h, p.incidence_deg), R = slantRange(h, elevationFromOffNadir(h, eta)), v = orbitalVelocity(h);
    const G = antennaGain(p.antenna_length_m, p.antenna_width_m, lam, p.efficiency);
    // NESZ = 256 pi^3 R^3 k T F L B v sin(theta) / (P G^2 lambda^3 c)   (stripmap, distributed target)
    const nesz = 256 * Math.PI ** 3 * R ** 3 * K_BOLTZ * p.temperature_k * lin(p.noise_figure_db) * lin(p.losses_db) * B_hz * v * Math.sin(th)
      / (p.power_w * G ** 2 * lam ** 3 * B.C_LIGHT);
    return {
      wavelength_m: lam, off_nadir_deg: eta, slant_range_m: R, velocity_ms: v, gain_db: db(G),
      slant_res_m: B.C_LIGHT / (2 * B_hz), ground_res_m: B.C_LIGHT / (2 * B_hz * Math.sin(th)), azimuth_res_m: p.antenna_length_m / 2,
      swath_m: lam * R / (p.antenna_width_m * Math.cos(th)), nesz_db: db(nesz),
    };
  }

  // ------------------------------------------------------------ foliage and detection
  // one-way loss (dB) through d metres of trees at f GHz (Weissberger 1982, 0.23-95 GHz)
  const foliageLossOneWay = (fGhz, d) => (d <= 14 ? 0.45 * fGhz ** 0.284 * d : 1.33 * fGhz ** 0.284 * d ** 0.588);
  // radar look through a crown layer `depth` m deep at incidence th: path = depth / cos(th), there and back
  const foliageLossTwoWay = (fGhz, depth, thDeg) => 2 * foliageLossOneWay(fGhz, depth / Math.cos(thDeg * D2R));
  // signal-to-clutter ratio for a target of rcs (dBsm) under trees, in a resolution cell of area (m2)
  function targetToClutter(o) {
    const sig = lin(o.rcs_dbsm - o.foliage_loss_db), clutter = (lin(o.sigma0_db) + lin(o.nesz_db)) * o.cell_m2;
    return sig / clutter;
  }
  // CFAR detection, Swerling 1 target in exponential clutter, one look: Pd = Pfa^(1 / (1 + SCR))
  const detectionCfar = (scr, pfa) => pfa ** (1 / (1 + scr));
  // at least one detection in k independent looks
  const detectionAfterLooks = (pd, k) => 1 - (1 - pd) ** k;
  // several independent sensors: found if any one of them finds it
  const fuse = (ps) => 1 - ps.reduce((a, p) => a * (1 - p), 1);

  Object.assign(B, { K_BOLTZ, db, lin, orbitalVelocity, slantRange, offNadirFromElevation, elevationFromOffNadir, incidenceFromOffNadir,
    groundDistance, accessWidth, looksPerSecond, revisitHours, satellitesForRevisit, chanceOfLook,
    SAR_BANDS, SAR_DEFAULT, wavelength, antennaGain, offNadirFromIncidence, sar,
    foliageLossOneWay, foliageLossTwoWay, targetToClutter, detectionCfar, detectionAfterLooks, fuse });
  if (typeof module !== 'undefined' && module.exports) module.exports = B;
})(typeof globalThis !== 'undefined' ? globalThis : this);
