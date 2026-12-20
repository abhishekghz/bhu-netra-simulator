// Run every validation check from the command line:  node web/check.js
// Exit code 0 when all pass.
const B = require('./core.js');
require('./radar.js');
require('./data.js');
require('./reference.js');
require('./sites.js');
require('./terrain.js');
require('./drone.js');
require('./workbench.js');
require('./simulate.js');
const { build } = require('./checks.js');

let failed = 0;
for (const c of build(B, globalThis.BHU_REF)) {
  const t0 = Date.now();
  let r;
  try { r = c.run(); } catch (e) { r = { got: 'error: ' + e.message, expected: '', pass: false }; }
  if (!r.pass) failed++;
  console.log(`${r.pass ? 'PASS' : 'FAIL'}  [${c.group}] ${c.name}: got ${r.got}, expected ${r.expected}  (${Date.now() - t0} ms)`);
}
console.log(failed ? `${failed} check(s) failed` : 'all checks passed');
process.exit(failed ? 1 : 0);
