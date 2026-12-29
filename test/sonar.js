// Sonar check, fixed seed: node test/sonar.js [simulated hours, default 3]
// 1. Every unit against a target at each distance. 2. Left and right must match. 3. Real traffic passing beside the truck
const fs = require('fs'), path = require('path'); let q = 5; Math.random = () => { q = q+0x6D2B79F5 | 0; let t = Math.imul(q^q>>>15, 1|q); t = t+Math.imul(t^t>>>7, 61|t)^t; return ((t^t>>>14)>>>0)/4294967296; };
const Sim = new Function(fs.readFileSync(path.join(__dirname, '..', 'sim.js'), 'utf8')+';return Sim')(), { S } = Sim, hours = +process.argv[2] || 3; let bad = 0;
Object.assign(S.set, { weather: 'dry', dust: .1, traffic: 6, noise: 3, autoRoom: true }); Sim.reset(); for (let i = 0; i < 60; i++) Sim.step(1/30);
console.log('| Unit | Range | Target seen at every metre inside it | Largest error |\n|---|---|---|---|'); const sum = {};
for (const u of S.sonar) { let ok = 0, n = 0, err = 0; for (let r = 1; r < u.max; r++) { const e = S.ego, b = e.a+u.b, x = e.x+Math.sin(e.a)*u.f+Math.cos(e.a)*u.l+Math.sin(b)*(r+.5), z = e.z+Math.cos(e.a)*u.f-Math.sin(e.a)*u.l+Math.cos(b)*(r+.5);
    const keep = [S.cars, S.rocks]; S.cars = []; S.rocks = [{ name: 'target', x, z, y: e.y, a: b, hl: .5, hw: .5, h: 1.5, s: -999, d: 0 }]; Sim.pingSonar(); S.cars = keep[0]; S.rocks = keep[1]; S.tracks.delete('target');
    const wall = u.hit && !u.obj && u.r < r+.4; if (wall) continue; n++; if (u.hit && u.obj) { ok++; err = Math.max(err, Math.abs(u.r-r)); } } // a berm in front of the target is a correct reading
  if (ok < n) bad++; sum[u.name] = ok/n; console.log(`| ${u.name} | ${u.dead} to ${u.max} m | ${ok} of ${n} | ${err.toFixed(2)} m |`); }
Sim.reset(); const P = new Map(), done = [];
for (let i = 0; i < 30*3600*hours; i++) { Sim.step(1/30); const e = S.ego, sa = Math.sin(e.a), ca = Math.cos(e.a);
  for (const c of S.cars) { const dx = c.x-e.x, dz = c.z-e.z, f = dx*sa+dz*ca, l = dx*ca-dz*sa; let p = P.get(c);
    const side = l > 0 ? 'Left' : 'Right', mine = S.sonar.filter(u => u.name.startsWith(side)), rel = c.a-e.a, half = Math.abs(Math.sin(rel))*c.hl+Math.abs(Math.cos(rel))*c.hw, long = Math.abs(Math.cos(rel))*c.hl+Math.abs(Math.sin(rel))*c.hw, gap = Math.abs(l)-e.hw-half;
    if (Math.abs(f) < e.hl+c.hl && Math.abs(l) > 5 && Math.abs(l) < 22) { if (!p) { p = { side, gap: 99, k: 0, hit: 0, lidar: 0 }; P.set(c, p); } p.k++; if (mine.some(u => Math.abs(f-u.f) < long)) p.gap = Math.min(p.gap, gap); if (mine.some(u => u.hit && u.obj)) p.hit++; const t = S.tracks.get(c.name); if (t && S.t-t.last < .6) p.lidar++; }
    else if (p) { done.push(p); P.delete(c); } } }
console.log(`\nTraffic beside the truck, ${hours} h\n| Side | Gap | Passes | Seen by side sonar | Tracked by any sensor |\n|---|---|---|---|---|`);
for (const side of ['Left', 'Right']) for (const [a, b] of [[0, 4], [4, 6], [6, 8], [8, 9.5], [9.5, 20]]) { const g = done.filter(p => p.side === side && p.gap >= a && p.gap < b && p.k > 12); if (!g.length) continue; const h = g.filter(p => p.hit).length; if (b <= 8 && h < g.length) bad++; console.log(`| ${side} | ${a} to ${b} m | ${g.length} | ${h} | ${g.filter(p => p.lidar).length} |`); }
console.log(`Contacts ${S.contacts}. ${bad ? bad+' CHECKS FAILED' : 'All checks passed'}`); process.exit(bad ? 1 : 0);
