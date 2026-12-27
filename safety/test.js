// node safety/test.js   Runs every cause, broken wires, restart rules and lockout against the logic in matrix.js
const { INPUTS, CAUSES, Controller } = require('./matrix.js');
const good = () => ({ ESD01_OK: 1, RMT01_OK: 1, HB_DRIVE_MS: 50, HB_ROOM_MS: 800, BRK01_BAR: 190, BRK02_BAR: 190, STR01_DEV: 1, LID00_OK: 1, SON01_M: 6, FIR01_OK: 1, LAD01_OK: 1, KEY01_RUN: 1, speed: 0, areaClear: true, restart: false });
const run = (c, x, ms) => { let o; for (let t = 0; t < ms; t += 20) o = c.scan(x, 20); return o; };
const started = () => { const c = new Controller(), x = good(); run(c, x, 100); x.restart = true; run(c, x, 100); x.restart = false; run(c, x, 4500); x.speed = 30; return [c, x]; };
const bad = i => i.max !== undefined ? i.max*1.2 : i.min !== undefined ? i.min*.8 : 0; let pass = 0, fail = 0; const rows = [];
const ok = (name, v) => { v ? pass++ : fail++; rows.push([name, v]); };
{ const c = new Controller(); ok('Power up: everything held stopped', run(c, good(), 5000).PRP01_EN === 0); }
{ const [c, x] = started(), o = c.scan(x, 20); ok('Normal restart reaches RUN with brakes released', o.PRP01_EN && o.SVB01_REL && o.SPB01_REL); }
for (const [t, d, fx] of CAUSES) { const i = INPUTS.find(q => q.t === t);
  for (const [kind, v] of [['trip', bad(i)], ['broken wire', null]]) { const [c, x] = started(); x[t] = v; const o = run(c, x, i.ms+60); x.speed = 0; const s = run(c, x, 100);
    ok(`${d}: ${kind} cuts power and brakes within ${i.ms+60} ms`, !o.PRP01_EN && !o.SVB01_REL && (!fx.includes('P') || !o.SPB01_REL) && (fx.includes('E') ? !o.ENG01_RUN : o.ENG01_RUN)); ok(`${d}: ${kind} holds with the spring brake when stopped`, !s.SPB01_REL && (fx.includes('F') && kind === 'trip' ? s.SUP01_FIRE : !s.SUP01_FIRE)); }
  { const [c, x] = started(); x[t] = bad(i); x.restart = false; run(c, x, i.ms+60); x[t] = good()[t]; x.speed = 0; ok(`${d}: stays stopped after the cause clears`, run(c, x, 10000).PRP01_EN === 0); }
  if (i.ms >= 100) { const [c, x] = started(); x[t] = bad(i); run(c, x, i.ms-40); x[t] = good()[t]; ok(`${d}: a ${i.ms-40} ms glitch does not trip`, c.scan(x, 20).PRP01_EN === 1); }
}
{ const c = new Controller(), x = good(); x.restart = true; ok('A restart button stuck on cannot start the truck', run(c, x, 9000).PRP01_EN === 0); }
{ const c = new Controller(), x = good(); run(c, x, 100); x.areaClear = false; x.restart = true; ok('No restart while someone is near', run(c, x, 9000).PRP01_EN === 0); }
{ const c = new Controller(), x = good(); run(c, x, 100); x.restart = true; run(c, x, 100); x.restart = false; run(c, x, 2000); x.areaClear = false; ok('Someone walks in during the horn warning: cancelled', run(c, x, 9000).PRP01_EN === 0); }
{ const c = new Controller(), x = good(); run(c, x, 100); x.restart = true; let h = 0, was = 0, first = null; for (let t = 0; t < 6000; t += 20) { const o = c.scan(x, 20); if (o.HRN01 && !was) h++; was = o.HRN01; if (o.PRP01_EN && first === null) first = t; } ok('Two horn blasts, then at least 4 s before power', h === 2 && first >= 3980); }
{ const c = new Controller(), x = good(); x.KEY01_RUN = 0; run(c, x, 100); x.restart = true; const o = run(c, x, 9000); ok('Locked out: no restart, blue lamp on', !o.PRP01_EN && !o.SPB01_REL && o.LMP01_BLUE === 1); }
// Written by hand, not read from matrix.js, so a wrong table is caught too
{ const SPRING = ['ESD01_OK', 'BRK01_BAR', 'BRK02_BAR', 'KEY01_RUN'], ENGINE = ['ESD01_OK', 'FIR01_OK', 'KEY01_RUN'], FIRE = ['FIR01_OK'], has = e => CAUSES.filter(c => c[2].includes(e)).map(c => c[0]).sort().join();
  ok('Table: which causes apply the spring brake at once', has('P') === SPRING.sort().join()); ok('Table: which causes stop the engine', has('E') === ENGINE.sort().join()); ok('Table: only fire releases suppression', has('F') === FIRE.join()); ok('Table: every input has a cause', CAUSES.length === INPUTS.length && CAUSES.every(c => c[2].includes('S'))); }
{ const c = new Controller(), x = good(); run(c, x, 100); x.areaClear = false; x.restart = true; let horn = 0, left = 0; for (let t = 0; t < 3000; t += 20) { const o = c.scan(x, 20); horn |= o.HRN01; left |= o.state !== 'STOPPED'; } ok('Area not clear: the start sequence does not even begin', !horn && !left); }
{ const [c, x] = started(); x.KEY01_RUN = 0; const o = c.scan(x, 20); ok('Blue lamp stays off while still moving', o.LMP01_BLUE === 0); }
{ let v = 0, q = 11; const R = () => { q = q+0x6D2B79F5 | 0; let t = Math.imul(q^q>>>15, 1|q); t = t+Math.imul(t^t>>>7, 61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; const c = new Controller(); let x = good();
  for (let k = 0; k < 200000; k++) { if (R() < .02) { const i = INPUTS[Math.floor(R()*INPUTS.length)]; x[i.t] = R() < .75 ? good()[i.t] : R() < .5 ? null : bad(i); } if (R() < .02) x.restart = R() < .4; if (R() < .02) x.areaClear = R() < .8; const o = c.scan(x, 20); x.speed = o.PRP01_EN ? Math.min(40, x.speed+.2) : Math.max(0, x.speed-.6);
    if (o.PRP01_EN && (x.KEY01_RUN !== 1 || x.ESD01_OK !== 1 || x.LAD01_OK !== 1 || x.FIR01_OK !== 1 || !o.SVB01_REL)) v++; if (!o.PRP01_EN && o.SVB01_REL) v++; } ok('200,000 random scans: power never on with a stop, key, ladder or fire input open', v === 0); }
if (require.main === module) { rows.filter(r => !r[1]).forEach(r => console.log('FAIL', r[0])); console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); }
module.exports = { rows };
