// How often does the truck avoid a test dummy that appears suddenly, 1 m beside the truck's path, steps in front and freezes?
// Usage: node test/crossing.js [trials per cell, default 100] [only conditions containing this text]
const fs = require('fs'), path = require('path');
const Sim = new Function(fs.readFileSync(path.join(__dirname, '..', 'sim.js'), 'utf8') + ';return Sim')(), { S } = Sim;
const n = +process.argv[2] || 100, only = (process.argv[3] || '').toLowerCase();
const BASE = { lidar: true, sonar: true, gps: true, noise: 3, traffic: 0, dust: .1, type: 'OS1', mh: 7.4, tilt: 0, corner: true, radar: true, thermal: true, weather: 'dry', gripAware: true, tarp: false, autoRoom: true, miss: 0, detector: true };
const CASES = [['Dry', {}], ['Heavy dust', { dust: 1 }], ['Rain', { weather: 'rain' }], ['Mud', { weather: 'mud' }], ['Fog', { weather: 'fog' }], ['Mud rain dust together', { weather: 'storm' }],
  ['Dry, half of detections missed', { miss: .5 }], ['Dry, 8 of 10 detections missed', { miss: .8 }], ['Dry, LiDAR only', { thermal: false, radar: false }], ['Dry, older assumed LiDAR', { detector: false }], ['Storm, LiDAR only', { weather: 'storm', thermal: false, radar: false, miss: 0 }], ['Storm, speed not reduced', { weather: 'storm', gripAware: false, reckless: true }]];
const out = [];
for (const [name, o] of CASES.filter(c => c[0].toLowerCase().includes(only))) for (const kind of ['adult', 'child', 'dog', 'cow']) {
  if (name.includes(',') && kind !== 'adult') continue;
  Object.assign(S.set, BASE, { reckless: false }, o); Sim.reset(); let k = 0, hit = 0, vs = 0, spd = 0; const by = [0,0,0,0,0].map(() => [0, 0]);
  const go = s => { for (let i = 0; i < s * 30; i++) { S.nextRock = 1e9; Sim.step(1 / 30); } };
  go(40);
  while (k < n) {
    go(4 + Math.random() * 14); const e = S.ego, off = [Sim.SHOVEL, Sim.CRUSHER].every(c => Math.abs(Sim.dS(c, e.s + 40)) > 45);
    if (S.hold || S.t - S.horn < 12 || !off || e.v < 2 || /ing$/.test(e.phase)) continue;
    const D = 5 + Math.random() * 35, b = D < 10 ? 0 : D < 15 ? 1 : D < 20 ? 2 : D < 30 ? 3 : 4, h0 = S.hits.length, v0 = e.v; Sim.cross(kind, D + e.hl, true, true); k++; spd += v0; by[b][0]++;
    for (let i = 0; i < 30 * 12; i++) { S.nextRock = 1e9; Sim.step(1 / 30); if (S.hits.length > h0) break; if (!S.dummies.length) break; }
    if (S.hits.length > h0) { hit++; vs += S.hits[S.hits.length - 1].v; by[b][1]++; } S.dummies = []; for (const a of S.alarms) a.closed ||= S.t; S.hold = null; S.tracks.clear();
  }
  out.push([name, kind, k, 100 * (1 - hit / k), spd / k * 3.6, hit ? vs / hit * 3.6 : 0, by.map(([a, h]) => a ? Math.round(100 * (1 - h / a)) : '-').join('/')]);
  console.log(`${name} | ${kind} | n ${k} | avoided ${out.at(-1)[3].toFixed(0)}% | avg speed ${out.at(-1)[4].toFixed(0)} km/h | hit speed ${out.at(-1)[5].toFixed(0)} | by distance 5-10/10-15/15-20/20-30/30-40 m: ${out.at(-1)[6]}`);
}
