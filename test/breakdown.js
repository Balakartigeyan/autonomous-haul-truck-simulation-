// Runs every breakdown many times. Checks that the alarm is raised, the truck stops, never moves while locked, is repaired and released.
// Usage: node test/breakdown.js [runs per fault, default 10]
const fs = require('fs'), path = require('path');
const Sim = new Function(fs.readFileSync(path.join(__dirname, '..', 'sim.js'), 'utf8') + ';return Sim')(), { S } = Sim, n = +process.argv[2] || 10;
console.log('| Breakdown | Alarm after | Stopped after | Back to work after | Moved while locked | Contacts | Completed |\n|---|---|---|---|---|---|---|');
for (const k of Object.keys(Sim.FAULTS)) {
  let al = 0, st = 0, back = 0, moved = 0, con = 0, ok = 0;
  for (let r = 0; r < n; r++) {
    Object.assign(S.set, { weather: 'dry', dust: .1, traffic: 6, noise: 3, autoRoom: true }); Sim.reset();
    const w = 35 + Math.random() * 90; for (let i = 0; i < w * 30; i++) Sim.step(1 / 30);
    const c0 = S.contacts, t0 = S.t; Sim.breakdown(k); let a, s, b, m = 0;
    for (let i = 0; i < 30 * 260 && !b; i++) { Sim.step(1 / 30); const q = S.alarms.find(o => o.key === k); if (q && !a) a = S.t - t0; if (a && !s && Math.abs(S.ego.v) < .05 && S.hold) s = S.t - t0; if (S.ops === 'LOCKED' && Math.abs(S.ego.v) > .01) m = 1; if (q && q.closed && S.ops === 'AUTO' && !S.fault) b = S.t - t0; }
    for (let i = 0; i < 900; i++) Sim.step(1 / 30);
    al += a; st += s || 0; if (b) { ok++; back += b; } moved += m; con += S.contacts - c0;
  }
  console.log(`| ${Sim.FAULTS[k].name} | ${(al / n).toFixed(0)} s | ${(st / n).toFixed(0)} s | ${(back / Math.max(1, ok)).toFixed(0)} s | ${moved} | ${con} | ${ok} of ${n} |`);
}
