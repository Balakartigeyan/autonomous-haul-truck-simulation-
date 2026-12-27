// Does estimating grip help? Same seeds, with and without it: node test/grip.js [simulated hours, default 10]. About 1 minute per hour and mode
const fs = require('fs'), path = require('path'), hours = +process.argv[2] || 10; let q; Math.random = () => { q = q+0x6D2B79F5 | 0; let t = Math.imul(q^q>>>15, 1|q); t = t+Math.imul(t^t>>>7, 61|t)^t; return ((t^t>>>14)>>>0)/4294967296; };
for (const aware of [true, false]) { q = 1; const Sim = new Function(fs.readFileSync(path.join(__dirname, '..', 'sim.js'), 'utf8')+';return Sim')(), { S } = Sim; let slides = 0, contacts = 0, trips = 0;
  for (let r = 0; r < hours*4; r++) { q = 100+r; Object.assign(S.set, { weather: 'mud', dust: .1, noise: 3, traffic: 6, gripAware: aware }); Sim.reset(); for (let i = 0; i < 27000; i++) Sim.step(1/30); slides += S.slides; contacts += S.contacts; trips += S.ego.trips; }
  console.log(`Mud, ${hours} h, ${aware ? 'grip estimated' : 'dry road assumed'}: ${trips} trips, ${slides} slides, ${contacts} contacts`); }
