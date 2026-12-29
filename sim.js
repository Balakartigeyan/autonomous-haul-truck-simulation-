// Mine simulation: road, terrain, sensors, position filter, planner. No drawing in here.
// Units: metres, seconds, radians. A vehicle at heading a faces (sin a, cos a). d = metres LEFT of the road centre.
const Sim = (() => {
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(6.28318 * Math.random());
  const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));

  // ---------- haul road: closed loop, x / z / height ----------
  const P = [[0,40,0],[-68,18,0],[-116,-48,8],[-126,-124,18],[-97,-196,28],[-22,-236,34],[58,-228,34],[118,-172,27],[126,-96,15],[98,-22,4],[58,28,0]];
  const cat = (a, b, c, d, t) => .5 * (2*b + (c-a)*t + (2*a-5*b+4*c-d)*t*t + (3*b-a-3*c+d)*t*t*t);
  const raw = [];
  P.forEach((_, i) => { const q = k => P[(i + k + P.length) % P.length]; for (let j = 0; j < 200; j++) raw.push([0,1,2].map(m => cat(q(-1)[m], q(0)[m], q(1)[m], q(2)[m], j / 200))); });
  const road = []; let acc = 0;
  raw.forEach((p, i) => { const n = raw[(i + 1) % raw.length]; if (acc <= 0) { road.push({ x: p[0], z: p[1], y: p[2] }); acc += 1; } acc -= Math.hypot(n[0]-p[0], n[1]-p[1]); });
  const N = road.length;
  road.forEach((p, i) => { const a = road[(i+N-3)%N], b = road[(i+3)%N], l = Math.hypot(b.x-a.x, b.z-a.z); p.tx = (b.x-a.x)/l; p.tz = (b.z-a.z)/l; p.g = (b.y-a.y)/l; });
  const at = s => { s = ((s % N) + N) % N; const i = s | 0, f = s - i, a = road[i], b = road[(i+1)%N]; return { x: lerp(a.x,b.x,f), z: lerp(a.z,b.z,f), y: lerp(a.y,b.y,f), tx: a.tx, tz: a.tz, g: a.g, a: Math.atan2(a.tx, a.tz) }; };
  const pos = (s, d) => { const p = at(s); p.x += p.tz * d; p.z -= p.tx * d; return p; };
  const dS = (a, b) => (((a - b + N/2) % N) + N) % N - N/2;
  const project = (x, z, hint, span = 15) => {
    let bi = 0, bd = 1e9; const lo = hint == null ? 0 : Math.round(hint) - span, hi = hint == null ? N : lo + 2*span;
    for (let i = lo; i < hi; i++) { const p = road[((i%N)+N)%N], q = (p.x-x)**2 + (p.z-z)**2; if (q < bd) { bd = q; bi = i; } }
    const p = road[((bi%N)+N)%N], f = (x-p.x)*p.tx + (z-p.z)*p.tz;
    return { s: (((bi+f)%N)+N)%N, d: (x-p.x)*p.tz - (z-p.z)*p.tx };
  };
  const nearS = (x, z) => project(x, z).s;
  const HALF = 14, LANE = 6.5, SHOVEL = nearS(0, 40), CRUSHER = nearS(-22, -236);
  const CROSS = [nearS(-60, 21), nearS(50, -230)];
  const gapAt = s => { let g = 1; for (const c of CROSS) g = Math.min(g, smooth(6, 9, Math.abs(dS(s, c)))); return g; };

  // ---------- ground ----------
  const hash = (x, z) => { const s = Math.sin(x*127.1 + z*311.7) * 43758.5453; return s - Math.floor(s); };
  const noise = (x, z) => { const i = Math.floor(x), j = Math.floor(z), u = smooth(0,1,x-i), v = smooth(0,1,z-j); return lerp(lerp(hash(i,j),hash(i+1,j),u), lerp(hash(i,j+1),hash(i+1,j+1),u), v); };
  const BENCH = 8.5;
  const base = (x, z) => {
    const r0 = Math.hypot(x, z - 20), r = r0 * (.92 + .16 * noise(x/60+9, z/60+4)), q = clamp((r - 88) / 26, 0, 4), f = Math.min(Math.floor(q), 3);
    return BENCH * (f + smooth(0, .38, q - f)) + noise(x/14, z/14) * .8 + smooth(270, 420, Math.hypot(x, z+90)) * (12 + 62 * noise(x/75+3, z/75+7));
  };
  const G0X = -270, G0Z = -380, GN = 540, near = new Int16Array((GN/2)**2).fill(-1), nd = new Float32Array((GN/2)**2).fill(1e9);
  road.forEach((p, k) => { const ci = (p.x-G0X)/2, cj = (p.z-G0Z)/2; for (let j = Math.max(0,cj-27|0); j < Math.min(GN/2, cj+27); j++) for (let i = Math.max(0,ci-27|0); i < Math.min(GN/2, ci+27); i++) { const q = (G0X+i*2-p.x)**2 + (G0Z+j*2-p.z)**2, c = j*GN/2+i; if (q < nd[c]) { nd[c] = q; near[c] = k; } } });
  const rel = (x, z) => { const i = Math.round((x-G0X)/2), j = Math.round((z-G0Z)/2); if (i < 0 || j < 0 || i >= GN/2 || j >= GN/2) return null; const k = near[j*GN/2+i]; return k < 0 ? null : project(x, z, k, 3); };
  // terrain mesh height: sits just under the road surface, blends out to the benches
  const terrain = (x, z) => {
    let h = base(x, z); const r = rel(x, z); if (!r) return h;
    const y = at(r.s).y, a = Math.abs(r.d), c = 1 - gapAt(r.s);
    h = lerp(y - .9, h, smooth(22, 46, a));
    return c > 0 ? lerp(h, a < 21 ? y - .5 : y, c * (1 - smooth(46, 54, a))) : h;
  };
  const bermY = a => a < HALF ? 0 : a < 16.2 ? a - HALF : a < 18.5 ? 2.2 * (18.5 - a) / 2.3 : 0;
  const grid = new Float32Array(GN * GN);
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) { const x = G0X+i, z = G0Z+j, r = rel(x, z), a = r ? Math.abs(r.d) : 99; grid[j*GN+i] = a < 22 ? at(r.s).y + bermY(a) * gapAt(r.s) : terrain(x, z); }
  const ground = (x, z) => { const u = x-G0X, v = z-G0Z, i = u|0, j = v|0; if (u < 0 || v < 0 || i >= GN-1 || j >= GN-1) return base(x, z); const f = u-i, g = v-j, k = j*GN+i; return (grid[k]*(1-f)+grid[k+1]*f)*(1-g) + (grid[k+GN]*(1-f)+grid[k+GN+1]*f)*g; };

  // reflector posts: surveyed landmarks the LiDAR can recognise
  const posts = []; for (let s = 12, k = 0; s < N - 10; s += 32, k++) if (gapAt(s) > .9) { const p = pos(s, k % 2 ? 16.4 : -16.4); posts.push({ x: p.x, z: p.z, y: p.y + 2, seen: -9 }); }

  // ---------- state ----------
  const set = { lidar: true, sonar: true, gps: true, noise: 3, traffic: 6, dust: .1, type: 'OS1', mh: 7.4, tilt: 0, corner: true, radar: true, weather: 'auto', gripAware: true, thermal: true, tarp: true, autoRoom: true, miss: 0, detector: true };
  const ego = { name: 'HT-01', hl: 6.5, hw: 3.75, h: 6.5, v: 0, steer: 0, load: 0, bed: 0, phase: 'toShovel', timer: 0, trips: 0 };
  const est = { x: 0, z: 0, a: 0, y: 0, Py: 1, P: null, s: 0, d: LANE };
  const S = { t: 0, set, ego, est, rocks: [], cars: [], tracks: new Map(), log: [], contacts: 0, tonnes: 0, plan: { v: 0, d: LANE, why: 'Starting' }, mode: 'Full speed', gpsFix: null, gpsErr: 0, estErr: 0, sigma: 1, hist: [], sonar: [], dock: null, lidarNear: null, shovelT: 0, rays: 0 };
  const log = (m, k = '') => { if (S.log[0]?.m === m && S.t - S.log[0].t < 8) return; S.log.unshift({ t: S.t, m, k }); S.log.length = Math.min(S.log.length, 30); };
  const TYPES = [
    { name: 'Water cart', kind: 'water', dir: -1, hl: 5, hw: 3, h: 5, vm: 6 },
    { name: 'HT-02', kind: 'truck', dir: 1, hl: 6.5, hw: 3.75, h: 6.5, vm: 9 },
    { name: 'Survey rover', kind: 'rover', cross: 0, hl: 2.4, hw: 1.2, h: 2, vm: 4 },
    { name: 'Grader', kind: 'grader', dir: -1, hl: 5, hw: 1.9, h: 3.6, vm: 4.5 },
    { name: 'Dozer', kind: 'dozer', cross: 1, hl: 3.8, hw: 2.4, h: 3.6, vm: 3 },
    { name: 'HT-03', kind: 'truck', dir: 1, hl: 6.5, hw: 3.75, h: 6.5, vm: 9.5 },
    { name: 'Fuel tanker', kind: 'water', dir: -1, hl: 5, hw: 3, h: 5, vm: 7 },
    { name: 'HT-04', kind: 'truck', dir: 1, hl: 6.5, hw: 3.75, h: 6.5, vm: 8.5 }];
  const place = c => {
    if (c.dir) Object.assign(c, pos(c.s, c.d * c.dir), { a: at(c.s).a + (c.dir < 0 ? Math.PI : 0) });
    else { const p = pos(c.s, c.u); Object.assign(c, { x: p.x, z: p.z, y: p.y, a: p.a + (c.way > 0 ? Math.PI/2 : -Math.PI/2), g: 0 }); }
  };
  const fitTraffic = () => {
    while (S.cars.length > set.traffic) { const c = S.cars.pop(); S.tracks.delete(c.name); }
    while (S.cars.length < set.traffic) {
      const T = TYPES[S.cars.length], c = { ...T, v: 0, d: LANE, load: 0, bed: 0, timer: 0, phase: 'toShovel' };
      if (T.dir) { let s = 0; for (let k = 0; k < 60; k++) { s = Math.random() * N; if ([ego, ...S.cars].every(o => Math.abs(dS(o.s, s)) > 45)) break; } c.s = s; if (T.dir > 0) { const loaded = dS(s, SHOVEL) > 0; c.load = loaded ? 1 : 0; c.phase = loaded ? 'toCrusher' : 'toShovel'; } }
      else { c.s = CROSS[T.cross]; c.u = -46; c.way = 1; c.timer = 3; }
      place(c); S.cars.push(c);
    }
  };
  const structures = [[SHOVEL, 28, 5, 5, 8, 'Shovel'], [CRUSHER, 33, 8, 7, 16, 'Crusher']].map(([s, d, hl, hw, h, name]) => { const p = pos(s, d); return { x: p.x, z: p.z, y: p.y, a: p.a, hl, hw, h, name, fixed: true }; });

  const reset = () => {
    S.t = 0; S.rocks = []; S.cars = []; S.tracks.clear(); S.log = []; S.hist = []; S.contacts = S.tonnes = S.slides = 0; S.wasSlide = false; S.dock = null; S.nextRock = 25; S.gpsFix = null; S.dummies = []; S.alarms = []; S.hold = null; S.fault = null; S.horn = -99; S.hits = []; S.tested = 0; S.thermalSeen = 0; ego.spring = 0;
    Object.assign(ego, { s: SHOVEL - 95, d: LANE, v: 0, w: 0, steer: 0, commit: 0, load: 0, bed: 0, phase: "toShovel", timer: 0, trips: 0, stuck: 0, back: 0 }); for (const u of UNITS) u.next = 0; gps.next = radNext = spotNext = gps.bx = gps.bz = 0; S.bermT = null; for (const k in S) if (/^c(Rock|HT|Water|Survey|Grader|Dozer|Fuel)/.test(k)) delete S[k];
    const p = pos(ego.s, LANE); Object.assign(ego, { s: (ego.s+N)%N, x: p.x, z: p.z, y: p.y, a: p.a, g: p.g });
    W.phase = W.until = 0; weather(0, true); Object.assign(est, { x: p.x, z: p.z, a: p.a, y: p.y, Py: 1, s: ego.s, d: LANE, P: [[1,0,0],[0,1,0],[0,0,.01]] });
    fitTraffic(); log('HT-01 online. No operator on board.');
  };

  // ---------- weather, road grip and braking ----------
  // Friction figures are teaching values: about 0.60 dry, 0.38 wet, 0.27 muddy
  const W = S.wx = { name: 'Dry', dust: .1, rain: 0, fog: 0, wet: 0, mud: 0, dirt: 0, washing: 0, phase: 0, until: 0 };
  const CYCLE = [['Dry', 45], ['Dusty', 50], ['Rain', 60], ['Mud', 50], ['Fog', 40]];
  const TARGET = { Dry: { dust: .08 }, Dusty: { dust: .7 }, Rain: { rain: .85, wet: 1, mud: .45 }, Mud: { wet: .8, mud: 1 }, Fog: { fog: .75, wet: .35, mud: .1 }, Storm: { rain: .7, dust: .6, fog: .25, wet: 1, mud: 1 } };
  const FIXED = { rain: 'Rain', mud: 'Mud', fog: 'Fog', storm: 'Storm' }, FEEL = 5; // seconds for the grip estimate to settle
  const target = () => set.weather === 'auto' ? TARGET[CYCLE[W.phase][0]] : set.weather === 'dry' ? { dust: set.dust } : TARGET[FIXED[set.weather]];
  const slope = s => Math.sin(Math.atan(at(s).g)); // positive uphill in the haul direction
  const friction = () => lerp(lerp(.6, .38, W.wet), .27, W.mud);
  const usable = mu => Math.min(2.6, .75*mu*9.81);  // normal braking: brake system limit, or 75 % of tyre grip
  const planB = (mu, s, dir = 1) => { let low = 9; for (let k = 0; k <= 60; k += 12) low = Math.min(low, usable(mu) + 9.81*slope(s+k*dir)*dir); return clamp(low*.65, .12, 1.7); }; // worst grade in the next 60 m
  const weather = (dt, now) => {
    if (set.weather === 'auto') { if (!W.until) W.until = S.t + CYCLE[W.phase][1]; if (S.t > W.until) { W.phase = (W.phase+1) % CYCLE.length; W.until = S.t + CYCLE[W.phase][1]; } } else W.until = 0;
    const T = target(), nm = set.weather === 'auto' ? CYCLE[W.phase][0] : set.weather === 'dry' ? (set.dust > .4 ? 'Dusty' : 'Dry') : FIXED[set.weather];
    if (nm !== W.name) { W.name = nm; if (!now) log(nm === 'Storm' ? 'Weather: mud, rain and dust together' : `Weather: ${nm.toLowerCase()}`); }
    for (const [k, up, down] of [['dust', 6, 5], ['rain', 6, 6], ['fog', 9, 9], ['wet', 10, 22], ['mud', 16, 22]]) { const t = T[k]||0; W[k] = now ? t : W[k] + (t-W[k])*Math.min(1, dt/(t > W[k] ? up : down)); }
    if (now) { W.dirt = 0; W.washing = 0; S.mu = S.grip = friction(); }
    S.mu = friction();
    // the planner uses S.grip, a delayed and noisy copy of S.mu that stands in for a wheel-slip measurement
    if (Math.abs(ego.v) > .5) S.grip = clamp(S.grip + (S.mu-S.grip)*dt/FEEL + .012*Math.sqrt(dt)*gauss(), .1, .8);
    // window dirt builds up, the washer clears it
    W.dirt = Math.min(1, W.dirt + dt*(.014*W.mud + .008*W.dust + .001) * (W.rain > .5 ? .6 : 1)); if (W.washing > 0) { W.washing -= dt; W.dirt = Math.max(0, W.dirt-dt*.25); } else if (W.dirt > .55 && set.lidar) { W.washing = 2.6; log('LiDAR windows dirty. Washer and air knife on.'); }
  };

  // ---------- position filter (extended Kalman filter: x, z, heading) ----------
  const update = (y, H, R, gate) => { // one scalar measurement at a time
    const P = est.P, PH = P.map(r => r[0]*H[0]+r[1]*H[1]+r[2]*H[2]), q = H[0]*PH[0]+H[1]*PH[1]+H[2]*PH[2]+R;
    if (gate && y*y > gate*q) return false;
    const K = PH.map(v => v/q); est.x += K[0]*y; est.z += K[1]*y; est.a = wrapA(est.a + K[2]*y);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) P[i][j] -= K[i]*PH[j];
    return true;
  };
  // Sky view: share of the sky an antenna 5 m up can see past the pit walls, worked out from the terrain at 16 bearings
  const SKY = []; for (let s = 0; s < N; s += 6) { const p = at(s); let sum = 0; for (let k = 0; k < 16; k++) { const b = k*Math.PI/8; let t = 0; for (let q = 8; q < 160; q += 6) t = Math.max(t, (ground(p.x+Math.sin(b)*q, p.z+Math.cos(b)*q)-p.y-5)/q); sum += 1-t/Math.hypot(1, t); } SKY.push(sum/16); }
  const skyMean = SKY.reduce((a, b) => a+b, 0)/SKY.length, skyAt = s => SKY[Math.floor(((s%N)+N)%N/6)%SKY.length];
  // ASSUMED: hidden sky raises GPS error in proportion, and starts losing fixes when over 15 % of the sky is hidden
  const gpsK = sky => clamp(.4+.6*(1-sky)/(1-skyMean), .4, 2.5), lossAt = sky => clamp((.85-sky)*2, 0, .35);
  const ANT = { f: 4.4, l: 3, h: 5.1 }; // two antennas, 6 m apart, on the front deck
  const gps = { bx: 0, bz: 0, by: 0, next: 0 };
  const localise = dt => {
    const v = ego.v * (1 + .015*gauss()) + .03*gauss(), w = ego.w + .004*gauss() + .0008;
    est.a = wrapA(est.a + w*dt); const sn = Math.sin(est.a), cs = Math.cos(est.a); est.x += v*sn*dt; est.z += v*cs*dt;
    const F = [[1,0,v*cs*dt],[0,1,-v*sn*dt],[0,0,1]], P = est.P, A = F.map(r => [0,1,2].map(j => r[0]*P[0][j]+r[1]*P[1][j]+r[2]*P[2][j]));
    est.P = A.map((r, i) => [0,1,2].map(j => r[0]*F[j][0]+r[1]*F[j][1]+r[2]*F[j][2] + (i === j ? (i < 2 ? (.006 + .02*Math.abs(v))*dt : 4e-5*dt) : 0)));
    // Height: climb = speed x sine of the measured pitch, then corrected by GPS height and by the map at the present position
    const pitch = Math.atan(ego.g)+.0015*gauss(); est.y += v*Math.sin(pitch)*dt; est.Py += (.0004+.0004*Math.abs(v))*dt;
    const sky = S.sky = skyAt(ego.s), k = gpsK(sky), nz = set.noise*k; for (const b of ['bx', 'bz', 'by']) gps[b] += -gps[b]*dt/14 + nz*(b === 'by' ? .34 : .224)*Math.sqrt(dt)*gauss();
    if (S.t >= gps.next) { gps.next = S.t + .2; const lost = Math.random() < lossAt(sky); S.fix = !set.gps ? 'off' : lost ? 'lost' : k < .9 ? 'good' : k < 1.5 ? 'fair' : 'poor';
      if (set.gps && !lost) {
        // Each antenna: true place on the pitched deck + error both share + its own small error. Slope moves both backwards by height x sine of pitch
        const th = Math.atan(ego.g), sa = Math.sin(ego.a), ca = Math.cos(ego.a), cx = set.noise*.6*k*gauss(), cz = set.noise*.6*k*gauss(), own = (.015+.01*set.noise)*k, F = ANT.f*Math.cos(th)-ANT.h*Math.sin(th), up = ANT.f*Math.sin(th)+ANT.h*Math.cos(th);
        const [A, B] = [ANT.l, -ANT.l].map(l => [ego.x+F*sa+l*ca+gps.bx+cx+own*gauss(), ego.z+F*ca-l*sa+gps.bz+cz+own*gauss()]);
        const head = Math.atan2(-(A[1]-B[1]), A[0]-B[0]), Fe = ANT.f*Math.cos(pitch)-ANT.h*Math.sin(pitch); // the same shift, worked out from the measured pitch and removed
        const g = { x: (A[0]+B[0])/2-Fe*Math.sin(est.a), z: (A[1]+B[1])/2-Fe*Math.cos(est.a) }; S.gpsFix = g; S.gpsErr = Math.hypot(g.x-ego.x, g.z-ego.z); S.gpsN = (S.gpsN||0)+1;
        const high = ego.y+up+gps.by+set.noise*.9*k*gauss()-(ANT.f*Math.sin(pitch)+ANT.h*Math.cos(pitch)), Ry = 1+(nz*4.8)**2, Ky = est.Py/(est.Py+Ry); S.gpsHigh = Math.abs(high-ego.y); est.y += Ky*(high-est.y); est.Py *= 1-Ky;
        // GPS errors drift slowly, so repeated fixes are not independent: trust each one little
        const R = 1 + (nz*3.2)**2, okx = update(g.x-est.x, [1,0,0], R, 16), okz = update(g.z-est.z, [0,1,0], R, 16);
        update(wrapA(head - est.a), [0,0,1], .0004 + (own*.47)**2*8, 60); // heading from the antenna pair
        // GPS far from the estimate for 3 s means the estimate may be the one that is wrong: widen the uncertainty
        gps.far = okx && okz && Math.hypot(g.x-est.x, g.z-est.z) < 3+set.noise*3 ? 0 : (gps.far||0)+1; if (gps.far > 15) { gps.far = 0; est.P[0][0] += 9; est.P[1][1] += 9; } } else if (!set.gps) S.gpsFix = null; }
    const r = project(est.x, est.z, est.s, 25); est.s = r.s; est.d = r.d; S.sigma = Math.sqrt(est.P[0][0] + est.P[1][1]);
    { const my = at(est.s).y, Km = est.Py/(est.Py+4); if (S.sigma < 3) { est.y += Km*dt*5*(my-est.y); est.Py *= 1-Km*dt*5; } S.hErr = Math.abs(est.y-ego.y); }
  };
  const lateral = (d, R) => { const p = at(est.s); return update(d - est.d, [p.tz, -p.tx, 0], R, 25); };

  // ---------- ray tests ----------
  const hitBox = (o, x, y, z, dx, dy, dz) => { // horizontal slab test, then height
    const s = Math.sin(o.a), c = Math.cos(o.a), rx = x-o.x, rz = z-o.z, f = rx*s+rz*c, l = rx*c-rz*s, vf = dx*s+dz*c, vl = dx*c-dz*s;
    let t0 = 0, t1 = 1e9;
    for (const [p, v, h] of [[f, vf, o.hl], [l, vl, o.hw]]) { if (Math.abs(v) < 1e-6) { if (Math.abs(p) > h) return 1e9; continue; } let a = (-h-p)/v, b = (h-p)/v; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); }
    if (t0 > t1) return 1e9; const top = o.y + o.h, y0 = y + dy*t0;
    if (y0 <= top && y0 >= o.y - .5) return t0;
    if (y0 > top && dy < 0) { const t = (top-y)/dy; if (t < t1) return t; }
    return 1e9;
  };

  // ---------- spinning LiDAR ----------
  // Datasheet figures (Ouster REV7 family): half vertical field of view in degrees, range on a dark 10 % target in metres
  const LIDARS = { OS0: { half: 45, r: 35 }, OS1: { half: 22.5, r: 90 }, OS2: { half: 11.25, r: 200 } }, SIMCAP = 140;
  const RINGS = 16, AZ = 240, HZ = 5, CAZ = 36, CEL = [-70,-50,-34,-20,-8,4].map(d => d*Math.PI/180), PER = RINGS*AZ + 4*CAZ*CEL.length, CAP = PER*3, SENS = { f: 5.4 };
  const L = { az: 0, n: 0, world: new Float32Array(CAP*3), kind: new Uint8Array(CAP), local: new Float32Array(CAP*2), RINGS, AZ, CAP, PER, angle: 0, range: 90 };
  const CORNERS = [[6.3,3.6,45],[6.3,-3.6,-45],[-6.3,3.6,135],[-6.3,-3.6,-135]].map(([f,l,b]) => ({ f, l, b: b*Math.PI/180, y: 2.4 }));
  // geometry an installer needs: where the lowest beam lands, and how far a 1.2 m rock stays hidden (both from the front bumper)
  const blind = () => { const q = LIDARS[set.type], low = Math.min(89, q.half+set.tilt)*Math.PI/180, off = ego.hl-SENS.f; return { low: q.half+set.tilt, ring: set.mh/Math.tan(low), ground: Math.max(0, set.mh/Math.tan(low)-off), rock: Math.max(0, (set.mh-1.2)/Math.tan(low)-off), dark: q.r }; };
  const elev = r => { const q = LIDARS[set.type], lo = -(q.half+set.tilt), hi = Math.min(2.5, q.half-set.tilt); return (hi + (lo-hi)*Math.pow(1-r/(RINGS-1), 1.5))*Math.PI/180; };
  const cast = (ox, oy, oz, dx, dy, dz, range, list, t0 = 4) => { // first thing a laser beam meets
    let t = range, kind = 0, ob = null; for (const o of list) { const h = hitBox(o, ox, oy, oz, dx, dy, dz); if (h < t) { t = h; ob = o; kind = o.fixed ? 2 : 3; } }
    let pt = t0, pg = oy + dy*t0 - ground(ox+dx*t0, oz+dz*t0); if (pg <= 0) return t0 < t ? { t: t0, kind: 1, ob: null } : { t, kind, ob };
    for (let q = t0*1.5; pt < t; q += t0*.25 + q*.06) { const g = oy+dy*q - ground(ox+dx*q, oz+dz*q); if (g <= 0) { const h = pt + (q-pt)*pg/(pg-g); if (h < t) return { t: h, kind: 1, ob: null }; break; } pt = q; pg = g; }
    return { t, kind, ob };
  };
  const store = (c, x, y, z, f, l) => { const i = L.n++ % CAP; L.kind[i] = c; L.world[i*3] = x; L.world[i*3+1] = c ? y : -999; L.world[i*3+2] = z; L.local[i*2] = f; L.local[i*2+1] = l; };
  let sect = 0, targets = [], hits = new Map(), left = [], right = [], nearR = 1e9, good = 0, shot = 0;
  // sideways distance of a berm hit measured across the road, allowing for truck angle and bends
  const bermHit = (f, l, hg) => { const s = Math.sin(est.a), c = Math.cos(est.a), v = project(est.x+f*s+l*c, est.z+f*c-l*s, est.s+f, 6).d - est.d; if (Math.abs(v)-hg < 24) (v > 0 ? left : right).push(Math.abs(v)-hg); };
  // The pit wall stands behind the berm, so take the nearest solid cluster of hits, not the middle of all of them
  const berm = a => { a.sort((p, q) => p-q); for (let i = 0; i+4 < a.length; i++) if (a[i+4]-a[i] < .7) { const g = a.filter(v => v >= a[i] && v < a[i]+1), m = g[g.length >> 1]; return m > 3 && m < 25 ? m : null; } return null; };
  const seeTrack = (o, src, dt) => { // measured relative to the real truck, placed on the map with the ESTIMATED pose
    const rx = o.x-ego.x, rz = o.z-ego.z, s = Math.sin(ego.a), c = Math.cos(ego.a), f = rx*s+rz*c + .12*gauss(), l = rx*c-rz*s + .12*gauss(), S2 = Math.sin(est.a), C2 = Math.cos(est.a);
    const x = est.x + f*S2 + l*C2, z = est.z + f*C2 - l*S2, p = project(x, z, est.s + f, 40), ra = o.a - at(p.s).a, hs = Math.abs(Math.cos(ra))*o.hl + Math.abs(Math.sin(ra))*o.hw, hd = Math.abs(Math.sin(ra))*o.hl + Math.abs(Math.cos(ra))*o.hw;
    let k = S.tracks.get(o.name);
    if (!k) { if (o.living) { if (!(S.t-o.first < 1)) { o.first = S.t; return; } } S.tracks.set(o.name, k = { name: o.name, rock: !!o.rock, vs: 0, vd: 0, s: p.s, d: p.d, born: S.t, living: o.living }); log(`${src} found ${o.rock ? 'a rock' : o.living ? 'something moving on the road' : o.name} at ${Math.hypot(f, l).toFixed(0)} m`, src); }
    else { const h = Math.max(.1, S.t - k.last), es = dS(p.s, k.s), ed = p.d - k.d; k.s = (k.s + .7*es + N)%N; k.d += .7*ed; if (!k.rock) { const g = S.t-k.born < 1 ? .8 : .35; k.vs += g*es/h; k.vd += g*ed/h; if (h > .15) { k.vs = clamp(k.vs, -13, 13); k.vd = clamp(k.vd, -7, 7); if (Math.abs(k.vs) > 1.5 && Math.abs(k.vd) < 1.5) k.dir = Math.sign(k.vs); } } }
    Object.assign(k, { hs, hd, last: S.t, src, x, z, a: o.a - ego.a + est.a, hl: o.hl, hw: o.hw, h: o.h, y: o.y, f, l, dist: Math.max(0, Math.hypot(f, l) - ego.hl) });
  };
  const lidar = dt => {
    { const m = Math.min(SIMCAP, LIDARS[set.type].r); L.range = Math.min(m, lerp(m, 26, W.dust), lerp(m, 25, W.fog))*(1-.25*W.rain)*(1-.35*W.dirt); } if (!set.lidar) { L.n = 0; S.lidarNear = null; S.rays = 0; return; }
    sect += dt*HZ*AZ; const sa = Math.sin(ego.a), ca = Math.cos(ego.a), ox = ego.x+sa*SENS.f, oz = ego.z+ca*SENS.f, oy = ego.y+set.mh, all = [...S.cars, ...S.rocks, ...S.dummies, ...structures];
    for (; sect >= 1; sect--) {
      if (L.az === 0) { targets = all.filter(o => Math.hypot(o.x-ox, o.z-oz) < L.range+12); hits.clear(); left = []; right = []; nearR = 1e9; good = shot = 0; }
      const b = L.az/AZ*2*Math.PI, dirx = Math.sin(ego.a+b), dirz = Math.cos(ego.a+b); L.angle = b;
      for (let r = 0; r < RINGS; r++) {
        const el = elev(r) + Math.atan(ego.g)*Math.cos(b), ce = Math.cos(el), dx = dirx*ce, dz = dirz*ce, dy = Math.sin(el); let { t, kind, ob } = cast(ox, oy, oz, dx, dy, dz, L.range, targets); shot++;
        if (Math.random() < W.dust*.16 + W.rain*.03 + W.fog*.08) { const f = 3 + Math.random()*16; if (f < t) { t = f; ob = null; kind = 4; } }   // beam bounced off dust
        S.rays = PER*HZ; if (!kind) { store(0, 0, 0, 0, 0, 0); continue; } if (kind !== 4) good++;
        t += .03*gauss(); const x = ox+dx*t, y = oy+dy*t, z = oz+dz*t, f = SENS.f + t*ce*Math.cos(b), l = t*ce*Math.sin(b), hgt = y - ego.y;
        if (kind === 1 && hgt - f*ego.g > .6) kind = 5; store(kind, x, y, z, f, l);
        if (ob && !ob.fixed && !ob.living) { hits.set(ob, (hits.get(ob)||0)+1); if (t < nearR) nearR = t; }
        if (kind === 5 && Math.abs(f) < 9 && hgt < 2.4 && Math.abs(l) < 27) bermHit(f, l, hgt);
      }
      if (++L.az < AZ) continue; L.az = 0; S.returns = good/Math.max(1, shot);
      for (const [o, n] of hits) if (n >= 2) seeTrack(o, 'LiDAR');
      if (set.corner) { const found = new Map(), near = all.filter(o => Math.hypot(o.x-ego.x, o.z-ego.z) < 45);
        for (const c of CORNERS) { const x0 = ego.x+sa*c.f+ca*c.l, z0 = ego.z+ca*c.f-sa*c.l, y0 = ego.y+c.y+ego.g*c.f;
          for (let i = 0; i < CAZ; i++) { const b = c.b + ((i+.5)/CAZ-.5)*Math.PI*1.45, h = ego.a+b; for (const e of CEL) { const ce = Math.cos(e), q = cast(x0, y0, z0, Math.sin(h)*ce, Math.sin(e), Math.cos(h)*ce, Math.min(35, L.range), near, .8);
            if (!q.kind) { store(0, 0, 0, 0, 0, 0); continue; } const y = y0+Math.sin(e)*q.t, f = c.f+Math.cos(b)*ce*q.t, l = c.l+Math.sin(b)*ce*q.t, hg = y-ego.y-f*ego.g, k = q.kind === 1 && hg > .6 ? 5 : q.kind; store(k, x0+Math.sin(h)*ce*q.t, y, z0+Math.cos(h)*ce*q.t, f, l);
            if (q.ob && !q.ob.fixed && !q.ob.living) found.set(q.ob, (found.get(q.ob)||0)+1); if (k === 5 && Math.abs(f) < 9 && hg < 2.2 && Math.abs(l) < 27) bermHit(f, l, hg); } } }
        for (const [o, n] of found) if (n >= 2 && !hits.has(o)) seeTrack(o, 'Corner LiDAR'); }
      S.lidarNear = nearR < 1e9 ? nearR : null;
      const a = berm(left), c = berm(right); S.berm = [a, c];
      // both berms should add up to the road width; if not, or if only one is in view, trust the reading much less
      const fit = a != null && c != null && Math.abs(a+c-2*HALF) < 1.2, one = (a == null) !== (c == null), Rb = fit ? .12 : one ? 1 : 6;
      if (a != null) lateral(HALF - a, Rb); if (c != null) { const p = project(est.x, est.z, est.s); est.s = p.s; est.d = p.d; lateral(c - HALF, Math.max(.3, Rb)); }
      let seen = 0; for (const p of posts) { const rx = p.x-ego.x, rz = p.z-ego.z, D = Math.hypot(rx, rz); if (D > Math.min(60, L.range*.7) || D < 5) continue;
        if (targets.some(o => hitBox(o, ox, oy, oz, (p.x-ox)/D, (p.y+2-oy)/D, (p.z-oz)/D) < D-2)) continue;
        const ex = p.x-est.x, ez = p.z-est.z, q = Math.hypot(ex, ez), br = wrapA(Math.atan2(rx, rz)-ego.a) + .006*gauss(), eb = wrapA(Math.atan2(ex, ez)-est.a);
        update(D + .08*gauss() - q, [-ex/q, -ez/q, 0], .06, 60); update(wrapA(br-eb), [-ez/(q*q), ex/(q*q), -1], 2e-4, 60); p.seen = S.t; seen++; }
      S.posts = seen;
    }
  };

  // ---------- radar: 77 GHz, front and rear. Works through dust, measures speed directly, poor on rocks ----------
  let radNext = 0; const radar = () => { if (S.t < radNext) return; radNext = S.t + .1; S.radar = 0; if (!set.radar) return;
    for (const o of S.cars) { const rx = o.x-ego.x, rz = o.z-ego.z, D = Math.hypot(rx, rz), b = wrapA(Math.atan2(rx, rz)-ego.a); if (D > 150 || (Math.abs(b) > 1.05 && Math.abs(b) < 2.09)) continue;
      const f = (Math.abs(b) < 1.6 ? 1 : -1)*6.6, x0 = ego.x+Math.sin(ego.a)*f, z0 = ego.z+Math.cos(ego.a)*f, y0 = ego.y+2+ego.g*f, ex = o.x-x0, ez = o.z-z0, ey = o.y+o.h*.7-y0, d = Math.hypot(ex, ey, ez); let clear = true;
      for (let q = 4; q < d-4; q += 4) if (ground(x0+ex*q/d, z0+ez*q/d) > y0+ey*q/d) { clear = false; break; }
      if (!clear) continue; S.radar++; const k = S.tracks.get(o.name); if (!k || S.t-k.last > .3) seeTrack(o, 'Radar'); } };

  // ---------- people and animals. Test dummies stand in for them, as in real braking tests ----------
  // Walking speed m/s, size in m, and how well radar sees each one (range m, chance per scan). Radar and thermal figures are assumptions.
  const BODY = { adult: { label: 'Adult dummy', hl: .25, hw: .3, h: 1.75, v: 1.4, rr: 45, rp: .5 }, child: { label: 'Child dummy', hl: .18, hw: .2, h: 1.1, v: 2.2, rr: 30, rp: .35 }, dog: { label: 'Dog dummy', hl: .45, hw: .15, h: .6, v: 3.5, rr: 20, rp: .25, animal: true }, cow: { label: 'Cow dummy', hl: 1.1, hw: .35, h: 1.45, v: 1, rr: 60, rp: .6, animal: true } };
  let dumN = 0;
  const cross = (kind, ahead = 42, freeze = false, late = false) => { const b = BODY[kind], side = Math.random() < .5 ? 1 : -1, o = { ...b, kind, name: `${b.label} ${++dumN}`, living: true, s: (ego.s+ahead+N)%N, d: side*15.2, way: -side, freeze, a: 0, first: -9, born: S.t, wait: 0 }; if (late) { o.way = ego.d > 0 ? 1 : -1; o.d = ego.d-o.way*(ego.hw+1); } seat(o); S.dummies.push(o); S.tested++; return o; };
  const seat = o => { const p = pos(o.s, o.d); Object.assign(o, { x: p.x, y: p.y, z: p.z, a: p.a+o.way*Math.PI/2 }); };
  const walk = dt => { for (const o of S.dummies) { const inLane = Math.abs(o.d-ego.d) < .25; if (o.freeze && inLane && o.wait < 25) { o.wait += dt; o.still = true; } else { o.still = false; const near = Math.abs(dS(o.s, ego.s)) < ego.hl+1.2 && Math.abs(o.d+o.way*2-ego.d) < ego.hw+1 && ego.v < .2; if (near) o.s = (o.s+Math.sign(dS(o.s, ego.s)||1)*o.v*dt+N)%N; else o.d += o.way*o.v*dt; } seat(o); } S.dummies = S.dummies.filter(o => Math.abs(o.d) < 24 && dS(o.s, ego.s) > -60); };
  // Can this sensor see the dummy? Geometry first (blind ring, blocked view), then number of laser points or a chance per scan.
  // How often the Python detector (lidar/RESULTS.md) found people at 3-13, 13-20, 20-30, 30-40 and 40-55 m ahead of the bumper. MEASURED on simulated points
  const DETECT = { dry: [.96,.99,1,.99,.81], dust: [.96,.99,1,.97,.80], heavy: [.97,.99,.99,.89,.69], rain: [.97,1,1,.98,.80], fog: [.76,.97,.99,.90,.41], storm: [.96,.97,.98,.87,.69] }, DOG = [.90,.97,.94,.81,.35];
  const rate = (o, m) => { const k = m < 13 ? 0 : m < 20 ? 1 : m < 30 ? 2 : m < 40 ? 3 : m < 55 ? 4 : 5; if (k > 4) return 0; const c = W.fog > .5 ? 'fog' : W.rain > .5 ? W.dust > .4 ? 'storm' : 'rain' : W.dust > .75 ? 'heavy' : W.dust > .35 ? 'dust' : 'dry'; return o.kind === 'dog' ? DOG[k]*DETECT[c][k]/DETECT.dry[k] : DETECT[c][k]; };
  const LOW = .35*Math.PI/180; let spotNext = 0;
  const lineClear = (x, y, z, o, D) => { const ty = o.y+o.h*.7, ux = (o.x-x)/D, uz = (o.z-z)/D, uy = (ty-y)/D; for (let q = 3; q < D-1.5; q += 2) if (ground(x+ux*q, z+uz*q) > y+uy*q) return false; return ![...S.cars, ...S.rocks, ...structures].some(c => hitBox(c, x, y, z, ux, uy, uz) < D-1); };
  const spot = () => { if (S.t < spotNext) return; spotNext = S.t+.2; S.thermalSeen = 0; const sa = Math.sin(ego.a), ca = Math.cos(ego.a), at3 = (f, l, y) => [ego.x+sa*f+ca*l, ego.y+y+ego.g*f, ego.z+ca*f-sa*l];
    for (const o of S.dummies) { if (Math.random() < set.miss) continue; const b0 = wrapA(Math.atan2(o.x-ego.x, o.z-ego.z)-ego.a), rad = Math.hypot(o.x-ego.x, o.z-ego.z), wide = o.living ? 2*Math.max(o.hl, o.hw) : 1, lost = 1-.5*W.dust-.2*W.rain-.4*W.fog;
      const laser = (x, y, z, half, tilt, R) => { const D = Math.hypot(o.x-x, o.z-z); if (D > R) return false; const pit = Math.atan(ego.g)*Math.cos(b0), top = Math.atan2(o.y+o.h-y, D)-pit, foot = Math.atan2(o.y-y, D)-pit, lo = -(half+tilt)*Math.PI/180, seen = top-Math.max(foot, lo); if (seen <= 0) return false; const pts = wide/D/LOW * seen/(2*half*Math.PI/180/128) * lost; return pts >= 5 && Math.random() < .9 && lineClear(x, y, z, o, D); };
      // One draw per dummy, kept for the whole crossing: something the detector finds hard now is still hard a moment later
      const front = at3(SENS.f, 0, set.mh), ahead = rad-ego.hl, low = ahead < 13;
      if (set.lidar && set.detector && Math.abs(b0) < .96 && ahead > 0) { const eye = low && set.corner ? CORNERS.slice(0, 2).map(c => at3(c.f, c.l, c.y)) : [front], sees = !low || set.corner; if (sees && (o.luck ??= Math.random()) < rate(o, ahead) && eye.some(e => lineClear(...e, o, Math.max(3, Math.hypot(o.x-e[0], o.z-e[2]))))) seeTrack(o, low ? 'Corner LiDAR' : 'LiDAR'); }
      else if (set.lidar) { const m = front; if (laser(...m, LIDARS[set.type].half, set.tilt, L.range)) seeTrack(o, 'LiDAR');
        else if (set.corner && CORNERS.some(c => laser(...at3(c.f, c.l, c.y), 89, 0, Math.min(35, L.range)))) seeTrack(o, 'Corner LiDAR'); }
      if (set.radar && (Math.abs(b0) < 1.05 || Math.abs(b0) > 2.09) && rad < o.rr && Math.random() < o.rp*(o.still ? .5 : 1)*1.5 && lineClear(...at3(Math.abs(b0) < 1.6 ? 6.6 : -6.6, 0, 2), o, Math.max(2, rad-6.6))) seeTrack(o, 'Radar');
      if (set.thermal && Math.abs(b0) < .61 && rad > 9 && rad-6 < 80*(1-.3*W.rain)*(1-.35*W.dust)*(1-.5*W.fog)*(o.h < 1.2 ? .75 : 1) && Math.random() < .85 && lineClear(...at3(5.9, 1.2, 5.3), o, rad-5.9)) { seeTrack(o, 'Thermal camera'); S.thermalSeen++; const k = S.tracks.get(o.name); if (k) k.type = o.animal ? 'animal' : 'person'; }
      const k = S.tracks.get(o.name); if (k && !k.type && k.dist < 14 && S.t-k.last < .3 && set.lidar) k.type = o.animal && o.h < 1 ? 'animal' : 'person'; } };

  // ---------- breakdowns, alarms and the control room ----------
  const FAULTS = {
    tyre: { name: 'Tyre 3 pressure low', p: 2, tag: 'TYR03.PRESSURE', val: '480 kPa', act: 'park', does: 'Slows to 15 km/h and parks at the next flat place' },
    engine: { name: 'Engine too hot', p: 2, tag: 'ENG01.COOLANT_TEMP', val: '109 °C', act: 'park', does: 'Slows to 15 km/h and parks at the next flat place' },
    brake: { name: 'Brake pressure low', p: 1, tag: 'BRK01.PRESSURE', val: '62 bar', act: 'stop', does: 'Spring brakes apply and stop it where it is' },
    steer: { name: 'Steering not following command', p: 1, tag: 'STR01.DEVIATION', val: '7.5°', act: 'stop', does: 'Stops hard where it is' },
    fire: { name: 'Fire detected in engine bay', p: 1, tag: 'FIR01.DETECTED', val: 'TRUE', act: 'stop', does: 'Stops, shuts the engine down and sets off fire suppression' },
    radio: { name: 'Radio link lost', p: 1, tag: 'COM01.HEARTBEAT_AGE', val: '5.0 s', act: 'stop', does: 'Stops by itself. It cannot send this alarm, so the server raises it' } };
  // steps the controller works through: [id, button text, seconds the automatic controller takes]
  const FLOW = {
    repair: [['ack', 'Acknowledge', 5], ['lock', 'Lock the truck out', 5], ['send', 'Send technician', 4], ['fix', 'Confirm repair done', 20], ['go', 'Area clear, release truck', 6]],
    fire: [['ack', 'Acknowledge', 4], ['lock', 'Lock the truck out', 4], ['send', 'Send fire crew, clear everyone else', 5], ['fix', 'Confirm fire out and repaired', 26], ['go', 'Area clear, release truck', 6]],
    radio: [['ack', 'Acknowledge', 5], ['shut', 'Close the area to people', 5], ['fix', 'Confirm radio is back', 14], ['go', 'Area clear, release truck', 6]],
    person: [['ack', 'Acknowledge', 4], ['look', 'Check cameras: road is clear', 6], ['go', 'Release truck', 4]],
    animal: [['go', 'Road clear, truck resumes', 6]],
    weather: [['ack', 'Acknowledge', 5], ['road', 'Road graded and safe again', 8], ['go', 'Release truck', 4]],
    sensor: [['ack', 'Acknowledge', 5], ['fix', 'Sensor working again', 1]] };
  let almN = 0;
  const raise = (key, flow, a) => { if (S.alarms.some(q => q.key === key && !q.closed)) return; const q = { id: ++almN, key, flow, at: S.t, stepAt: S.t, step: 0, closed: 0, from: 'HT-01', times: [], where: Math.round(ego.s), ...a }; S.alarms.unshift(q); S.alarms.length = Math.min(S.alarms.length, 12); log(`Alarm P${q.p}: ${q.name}`, 'stop'); return q; };
  const roadClear = () => !S.dummies.some(o => Math.abs(dS(o.s, ego.s)) < 60 && Math.abs(o.d) < 16);
  // anyone alongside, or overtaking? A vehicle standing still behind us, or in its own lane, does not block the release
  const passing = () => S.cars.some(c => { if (!c.dir) return false; const g = dS(c.s, ego.s), side = Math.abs(c.d*c.dir-ego.d), near = Math.abs(g) < c.hl+ego.hl+1; return near ? c.v > .1 || side < c.hw+ego.hw+.3 : c.dir > 0 && c.v > .1 && g < 0 && g > -30 && side > 5; });
  const tarpRed = () => (S.grip < .32 && L.range < 45) || L.range < 14;
  const can = (q, id) => id === 'look' ? roadClear() : id === 'go' ? roadClear() && (q.flow !== 'weather' || !tarpRed()) && !(Math.abs(ego.v) > .2) && !passing() : id === 'road' ? !tarpRed() : id === 'lock' || id === 'send' ? Math.abs(ego.v) < .01 : id === 'fix' && q.flow === 'sensor' ? q.ok() : true;
  const advance = q => { const [id, text] = FLOW[q.flow][q.step] || []; if (!id || !can(q, id)) return false; q.times.push([id, S.t-q.at]); q.step++; q.stepAt = S.t; if (id !== 'go' && q.flow !== 'animal') log(`Control room: ${text.toLowerCase()}`);
    // locked means locked: once locked out, the truck may not even move off to park
    if (id === 'lock') { q.locked = true; if (S.hold) S.hold.act = 'stop'; } if (id === 'fix' && S.fault && S.fault.key === q.key) { S.fault = null; if (q.key === 'steer') { const u = pos(ego.s, LANE); Object.assign(ego, { x: u.x, z: u.z, a: u.a, d: LANE, steer: 0 }); Object.assign(est, { x: u.x, z: u.z, a: u.a, s: ego.s, d: LANE }); log('Technician drove the truck back to its lane by hand'); } }
    if (q.step >= FLOW[q.flow].length) { q.closed = S.t; if (id === 'go' && !S.alarms.some(o => !o.closed && o.holds)) { S.hold = null; S.horn = S.t; log('Released. Two horn blasts, then the truck moves.'); } } return true; };
  const breakdown = key => { if (S.fault || !FAULTS[key]) return false; S.fault = { ...FAULTS[key], key, at: S.t, told: false }; return true; };
  const room = dt => {
    const f = S.fault; if (f && !f.told) { if (key0(f) !== 'radio' || S.t-f.at > 5) { f.told = true; raise(f.key, f.key === 'fire' ? 'fire' : f.key === 'radio' ? 'radio' : 'repair', { ...f, at: S.t, from: f.key === 'radio' ? 'Server watchdog' : 'HT-01', holds: true }); } S.hold ||= { act: f.act, why: f.name }; }
    for (const [k, name, tag] of [['lidar', 'LiDAR offline', 'LID01.STATUS'], ['sonar', 'Sonar offline', 'SON.STATUS'], ['gps', 'GPS offline', 'GNS01.STATUS'], ['thermal', 'Thermal camera offline', 'CAM01.STATUS']]) if (!set[k]) raise('off-'+k, 'sensor', { name, p: k === 'lidar' ? 1 : 3, tag, val: 'BAD', does: k === 'lidar' ? 'Creeps on sonar only' : 'Carries on with the other sensors', ok: () => set[k] });
    if (set.tarp && tarpRed() && set.lidar && !S.hold && S.t > 8) { raise('weather', 'weather', { name: 'Haulage stopped by weather', p: 2, tag: 'ENV.TRIGGER_LEVEL', val: 'RED', does: 'Slows and parks at the next flat place until the road is safe', holds: true }); S.hold = { act: 'park', why: 'Weather is too bad to haul' }; }
    for (const q of S.alarms) { if (q.closed) continue; const st = FLOW[q.flow][q.step]; if ((set.autoRoom || q.flow === 'animal' || (q.flow === 'sensor' && st[0] === 'fix')) && S.t-q.stepAt > st[2]) advance(q); }
    S.ops = !S.hold ? (S.t-S.horn < 4 ? 'HORN' : 'AUTO') : Math.abs(ego.v) > .01 ? 'STOPPING' : S.alarms.some(q => !q.closed && q.locked) ? 'LOCKED' : 'PAUSED';
  };
  const key0 = f => f.key;

  // ---------- sonar: 10 ultrasonic units at bumper height ----------
  // Front and rear: 0.35 to 6 m, 10 readings a second. Sides: 0.8 to 10 m, 3 a second, because vehicles in the next lane pass 5 to 8 m away
  const RANGE = 6, DEAD = .35, UNITS = [['Front left',6.5,2.6,18],['Front',6.5,0,0],['Front right',6.5,-2.6,-18],['Left front',3.5,3.75,90],['Left rear',-3.5,3.75,90],['Right front',3.5,-3.75,-90],['Right rear',-3.5,-3.75,-90],['Rear left',-6.5,2.6,165],['Rear',-6.5,0,180],['Rear right',-6.5,-2.6,195]].map(([name,f,l,b]) => ({ name, f, l, b: b*Math.PI/180, side: Math.abs(b) === 90, max: Math.abs(b) === 90 ? 10 : RANGE, dead: Math.abs(b) === 90 ? .8 : DEAD, every: Math.abs(b) === 90 ? .3 : .1, next: 0, r: Math.abs(b) === 90 ? 10 : RANGE, hit: false }));
  S.sonar = UNITS;
  const sonar = () => {
    const sa = Math.sin(ego.a), ca = Math.cos(ego.a), objs = [...S.cars, ...S.rocks, ...S.dummies].filter(o => Math.hypot(o.x-ego.x, o.z-ego.z) < 28);
    for (const u of UNITS) { if (S.t < u.next && set.sonar) continue; u.next = S.t+u.every-.01; u.r = u.max; u.hit = u.obj = false; if (!set.sonar) continue; let ob = null; const x = ego.x+sa*u.f+ca*u.l, z = ego.z+ca*u.f-sa*u.l, y0 = ego.y + ego.g*u.f;
      for (let k = -2; k <= 2; k++) { const b = ego.a+u.b+k*.13, dx = Math.sin(b), dz = Math.cos(b);
        for (const o of objs) { const t = hitBox({ ...o, y: o.y-3, h: o.h+3 }, x, y0+.8, z, dx, 0, dz); if (t < u.r) { u.r = t; ob = o; u.hit = true; } }
        for (let t = .5; t < u.r; t += .5) { const sl = ego.g*Math.cos(b-ego.a); if (ground(x+dx*t, z+dz*t) > y0 + .9 + sl*t) { u.r = t; ob = null; u.hit = true; break; } } }
      if (u.hit) u.r = Math.max(u.dead, u.r + (.02+.08*W.rain)*gauss()); u.obj = !!ob;
      if (ob) { const k = S.tracks.get(ob.name); if (!k || S.t - k.last > .35) seeTrack(ob, 'Sonar'); } }
    if (set.sonar && !set.lidar) { const l = UNITS.filter(u => u.name.startsWith('Left') && u.hit && !u.obj); if (l.length === 2) lateral(HALF + .9 - (l[0].r + l[1].r)/2 - ego.hw, .5); }
  };

  // ---------- planner: shared by every machine. Everything is in the machine's own forward / left frame ----------
  const plan = (me, list, vmax) => {
    const out = { v: vmax, d: LANE, why: '' }, B = me.B, H = me.H, need = r => r.hd + me.hw + 1.3, rocks = list.filter(o => o.rock && o.ds > -(o.hs+me.hl+3) && o.ds < 62);
    if (rocks.length) {
      const opts = [LANE]; rocks.forEach(r => opts.push(r.d+need(r), r.d-need(r)));
      const ok = opts.filter(d => d < 9.5 && d > -7 && rocks.every(r => Math.abs(r.d-d) >= need(r)-.01)).sort((a, b) => Math.abs(a-LANE)-Math.abs(b-LANE));
      const first = Math.min(...rocks.map(r => r.ds-r.hs-me.hl));
      if (!ok.length) { out.stopAt = first-6; out.why = 'Road blocked by rocks'; }
      else if (ok[0] !== LANE) { out.d = ok[0];
        const onc = list.find(o => o.face < 0 && o.d < 2 && o.ds > -8 && o.ds < Math.max(45, first+55));
        if (out.d-me.hw < -2 && onc && !me.commit && first > 9) { out.d = LANE; out.stopAt = first-15; out.why = `Rock ahead. Giving way to ${onc.name}`; }
        else { me.commit = 1; out.why = 'Steering around a rock'; } }
    } else me.commit = 0;
    // someone else is using the middle: move over
    const mid = list.find(o => o.face < 0 && o.ds > -(o.hs+me.hl+1) && o.ds < 60 && o.d + o.hd > -1.9 && o.d < 5); if (mid && !me.commit) { out.d = 9.4; out.why = `Moving over for ${mid.name}`; }
    let hard = 0;
    for (const o of list) {
      const gap = o.ds-o.hs-me.hl; if (o.ds < 0 || gap > 75) continue;
      const dA = out.d + (me.d-out.d)*Math.exp(-Math.max(0, gap)/11), t = Math.min(4, Math.max(0, gap)/Math.max(me.v, 2)), f = Math.abs(o.vd) > .5 ? o.d+o.vd*t : o.d, m = o.rock ? .5 : .7;
      if (Math.max(o.d, f)+o.hd < dA-me.hw-m || Math.min(o.d, f)-o.hd > dA+me.hw+m) continue;
      const crossing = Math.abs(o.vd) > .8, vs = crossing ? 0 : Math.max(0, o.vs), mar = o.rock ? 4 : 6, v = gap < mar ? Math.max(0, vs-1) : vs + Math.sqrt(2*B*(gap-mar));
      if (v < out.v) { out.v = v; if (v < vmax*.9) out.why = o.rock ? `Slowing for a rock, ${gap.toFixed(0)} m` : crossing ? `Giving way to ${o.name}` : vs > 1 ? `Following ${o.name}, ${gap.toFixed(0)} m` : `Stopping for ${o.name}, ${Math.max(0, gap).toFixed(0)} m`; }
      if (gap < 3 + me.v*me.v/(2*H) - vs*vs/(2*H)) hard = 1; if (o.rock && gap < 10 && me.v < .3) out.blocked = 1;
    }
    if (out.stopAt != null) out.v = Math.min(out.v, out.stopAt <= 0 ? 0 : Math.sqrt(2*B*out.stopAt));
    out.hard = hard; return out;
  };
  const view = (o, s, dir) => ({ name: o.name, rock: o.rock, ds: dS(o.s, s)*dir, d: o.d*dir, vs: o.vs*dir, vd: o.vd*dir, face: (o.dir||0)*dir, hs: o.hs, hd: o.hd });
  const truth = o => o.rock ? { ...o, vs: 0, vd: 0, hs: o.hl, hd: o.hw } : o.dir ? { name: o.name, s: o.s, d: o.d*o.dir, vs: o.v*o.dir, vd: 0, dir: o.dir, hs: o.hl, hd: o.hw } : { name: o.name, s: o.s, d: o.u, vs: 0, vd: o.v*o.way, hs: o.hw, hd: o.hl };

  // haul cycle shared by all trucks: returns stopping speed for the next station
  const station = (m, s, dt) => {
    const going = m.phase === 'toShovel' ? SHOVEL : CRUSHER, gap = dS(going, s);
    if (m.phase === 'loading') { m.timer += dt; m.load = clamp(m.timer/10, 0, 1); S.shovelT = S.t; if (m.timer > 10.5) { m.phase = 'toCrusher'; if (m === ego) log('Loaded with 220 t. Heading for the crusher.'); } return 0; }
    if (m.phase === 'dumping') { m.timer += dt; m.bed = m.timer < 6 ? smooth(0, 4, m.timer) : 1-smooth(6, 9, m.timer); m.load = 1-smooth(2, 5.5, m.timer); if (m.timer > 9.2) { m.bed = 0; m.phase = 'toShovel'; if (m === ego) { ego.trips++; S.tonnes += 220; log('Dumped 220 t. Returning empty.'); } } return 0; }
    if (gap > -3 && gap < .5 && m.v < .35) { m.phase = m.phase === 'toShovel' ? 'loading' : 'dumping'; m.timer = 0; if (m === ego) { S.dock = Math.abs(dS(going, ego.s)); log(`Docked at the ${m.phase === 'loading' ? 'shovel' : 'crusher'}, ${S.dock.toFixed(1)} m off the mark`); } return 0; }
    return gap > -3 && gap < 80 ? Math.sqrt(2*Math.min(1.1, m.B*.7)*Math.max(0, gap)) : 99;
  };

  const step = dt => {
    S.t += dt; weather(dt); fitTraffic(); walk(dt); room(dt);
    if (S.t > S.nextRock) { S.nextRock = S.t + 38 + Math.random()*25; dropRock(65 + Math.random()*35); }
    S.rocks = S.rocks.filter(r => S.t - r.t0 < 80 || Math.abs(dS(r.s, ego.s)) < 30);
    const egoT = { name: ego.name, s: ego.s, d: ego.d, vs: ego.v, vd: 0, dir: 1, hs: ego.hl, hd: ego.hw }, zone = S.alarms.some(q => !q.closed && (q.flow === 'person' || q.flow === 'fire')), world = [egoT, ...S.cars.map(truth), ...S.rocks.map(truth)];
    // other driverless machines
    for (const c of S.cars) {
      if (c.dir) {
        c.B = planB(S.mu, c.s, c.dir); c.H = 2.5; const p = plan(c, world.filter(o => o.name !== c.name).map(o => view(o, c.s, c.dir)), Math.min(c.vm, Math.sqrt(2*c.B*40))); if (c.kind === 'truck') p.v = Math.min(p.v, station(c, c.s, dt));
        if ((zone && Math.abs(dS(c.s, ego.s)) < 150) || S.dummies.some(o => { const g = dS(o.s, c.s)*c.dir; return g > -8 && g < 50 && Math.abs(o.d) < 14.5; })) { p.v = 0; p.hard = 1; } // whole zone stops for a person
        c.v += clamp(p.v-c.v, -(p.hard ? 5 : 2.4)*dt, .9*dt); c.v = Math.max(0, c.v); c.s = (c.s+c.v*c.dir*dt+N)%N; c.d += clamp(p.d-c.d, -1, 1)*Math.max(.35, .3*c.v)*dt;
      } else {
        const edge = Math.abs(c.u), entering = c.u*c.way < -17 && c.u*c.way > -24, ahead = world.some(o => o.name !== c.name && Math.abs(dS(o.s, c.s)) < o.hs+c.hw+.4 && (o.d-c.u)*c.way > 0 && (o.d-c.u)*c.way < o.hd+c.hl+4), busy = entering && world.some(o => o.name !== c.name && Math.abs(dS(o.s, c.s)) < 27 && !o.rock);
        if (edge >= 46 && c.u*c.way > 0) { c.v = 0; c.timer -= dt; if (c.timer <= 0) { c.way *= -1; c.timer = 5+Math.random()*7; } }
        else c.v += clamp((ahead || busy ? 0 : c.vm)-c.v, -5*dt, 1.5*dt);
        c.jam = ahead ? (c.jam||0)+dt : 0; if (c.jam > 8) { c.jam = 0; c.way *= -1; } // blocked: back out the way it came
        c.u += c.v*c.way*dt;
      }
      place(c);
    }
    // --- our truck: sense, locate, decide, drive ---
    localise(dt); lidar(dt); radar(); sonar(); spot();
    const r = project(est.x, est.z, est.s, 25); est.s = r.s; est.d = r.d;
    for (const [k, o] of S.tracks) { o.s = (o.s+o.vs*dt+N)%N; o.d += o.vd*dt; if (S.t-o.last > (o.rock ? 60 : o.living ? 3 : 1.2) || dS(o.s, est.s) < -35) S.tracks.delete(k); }
    const me = ego; let vmax = ego.phase === 'toCrusher' ? 8.5 : 11, mode = 'Full speed';
    const mu = set.gripAware ? S.grip : .6; ego.B = planB(mu, est.s); ego.H = clamp(usable(mu)+9.81*slope(est.s), .4, 2.5);
    const seeV = Math.sqrt(2*ego.B*Math.max(4, L.range*.62-8)), gripV = Math.sqrt(2*ego.B*40); if (set.lidar && seeV < vmax) { vmax = seeV; mode = W.fog > .3 ? 'Slow: fog' : W.dust > .3 ? 'Slow: dust' : 'Slow: short LiDAR range'; } if (gripV < vmax) { vmax = gripV; mode = mu < .45 ? 'Slow: low grip' : 'Slow: downhill'; }
    if (!set.lidar) { vmax = 2.4; mode = 'Creep: sonar only'; } else if (!set.sonar && !set.corner) { vmax = Math.min(vmax, 5); mode = 'Reduced: blind ring open'; } else if (!set.sonar || !set.corner) { vmax = Math.min(vmax, 8); mode = !set.sonar ? 'Reduced: no sonar' : 'Reduced: no corner LiDAR'; }
    if (S.sigma > 2.6) { vmax = Math.min(vmax, 4); mode = 'Slow: unsure of position'; }
    // Intersections are on the map. The berm hides crossing vehicles, so arrive slowly enough to stop for one
    for (const c of CROSS) { const g = dS(c, est.s)-ego.hl; if (g > -4 && g < 110) { const v = Math.sqrt(5.6*5.6+2*.5*Math.max(0, g-16)); // gentle, 0.5 m/s2, so it never asks for more grip than a wet road has
      if (v < vmax) { vmax = v; mode = 'Slow: intersection ahead'; } } }
    if (set.reckless) { vmax = ego.phase === 'toCrusher' ? 8.5 : 11; mode = 'TEST ONLY: speed not reduced'; }
    let stop = ''; if (!set.lidar && !set.sonar) stop = 'Safe stop: truck is blind'; else if (S.sigma > (S.lost ? 3.5 : 5)) stop = 'Safe stop: position lost'; S.lost = stop.includes('lost');
    if (stop) mode = 'Safe stop';
    if (mode !== S.mode) { S.mode = mode; log(mode, stop ? 'stop' : ''); }
    const save = { d: est.d, v: ego.v, hl: ego.hl, hw: ego.hw, commit: ego.commit, B: ego.B, H: ego.H }, p = plan(save, [...S.tracks.values()].filter(o => !o.living).map(o => view(o, est.s, 1)), vmax); ego.commit = save.commit;
    const busy = ego.phase === 'loading' || ego.phase === 'dumping', st = station(ego, est.s, dt);
    if (st < p.v) { p.v = st; p.why = busy ? '' : p.why; if (!busy && st < vmax*.8) p.why = `Docking at the ${ego.phase === 'toShovel' ? 'shovel' : 'crusher'}`; }
    if (ego.phase === 'loading') p.why = `Loading ${Math.round(ego.load*220)} t`; if (ego.phase === 'dumping') p.why = 'Dumping ore';
    const front = UNITS[1]; let brake = p.hard ? 4 : 2.6;
    if (set.sonar && front.hit && front.obj && front.r < 2 + ego.v*ego.v/(2*ego.H) && !ego.back) { p.v = 0; brake = [...S.tracks.values()].some(k => k.living) ? 2.6 : 5; p.why = `Sonar brake: ${front.r.toFixed(1)} m ahead`; }
    // too close to a rock to steer round it: back up, watching the rear sonar
    ego.stuck = p.blocked && !busy && !stop ? ego.stuck+dt : 0; if (ego.stuck > 1.5 && !ego.back) { ego.back = S.t; log('Too tight to pass. Reversing.'); }
    if (ego.back) { const rear = Math.min(UNITS[7].r, UNITS[8].r, UNITS[9].r), block = [...S.tracks.values()].some(o => { const g = -dS(o.s, est.s)-o.hs-ego.hl; return g > -2 && g < 8 && Math.abs(o.d-est.d) < o.hd+ego.hw+1.5; }) || Math.abs(est.d) > 9.5, ahead = [...S.tracks.values()].filter(o => o.rock).reduce((m, o) => { const g = dS(o.s, est.s)-o.hs-ego.hl; return g > -2 ? Math.min(m, g) : m; }, 99);
      if (ahead > 19 || S.t-ego.back > 14 || block || (UNITS[8].obj && rear < 4)) { ego.back = 0; ego.stuck = 0; } else { p.v = -2; p.why = `Reversing, ${rear < RANGE ? rear.toFixed(1)+' m clear behind' : 'clear behind'}`; } }
    ego.wait = !busy && !stop && Math.abs(ego.v) < .3 && [...S.tracks.values()].some(o => o.rock) ? (ego.wait||0)+dt : Math.max(0, (ego.wait||0)-dt*.3);
    if (ego.wait > 18) { const k = [...S.tracks.values()].filter(o => o.rock).sort((a, b) => Math.abs(dS(a.s, est.s))-Math.abs(dS(b.s, est.s)))[0]; ego.wait = 0; if (k) { S.rocks = S.rocks.filter(o => o.name !== k.name); S.tracks.delete(k.name); log('Rock reported by radio. Cleared by the dozer.'); } }
    // a living thing on or beside the road: stop at once, whatever it is
    for (const k of S.tracks.values()) if (k.living) { const g = dS(k.s, est.s), gap = g-ego.hl; if (g < -9 || gap > 75 || Math.abs(k.d) > 14.8) continue; 
      p.v = 0; brake = 2.6; const an = k.type === 'animal'; p.why = `${an ? 'Animal' : k.type ? 'Person' : 'Unknown moving object'} on the road, ${Math.max(0, gap).toFixed(0)} m. Stopping`;
      if (!S.hold || S.hold.act !== 'living') { S.hold = { act: 'living', why: an ? 'Animal on the road' : 'Person on the road' }; raise('living', an ? 'animal' : 'person', { name: an ? 'Animal on the road' : k.type ? 'Person in the driverless zone' : 'Unknown moving object. Treated as a person', p: an ? 3 : 1, tag: 'OBS01.LIVING', val: `${Math.max(0, gap).toFixed(0)} m`, does: an ? 'Stops, sounds the horn and waits for the road to clear' : 'Stops at once. All machines within 150 m stop too', holds: true }); }
      else { const q = S.alarms.find(o => o.key === 'living' && !o.closed); if (q && q.flow === 'animal' && !an) { q.flow = 'person'; q.p = 1; q.name = 'Person in the driverless zone'; q.step = 0; q.stepAt = S.t; } } }
    if (S.hold && S.alarms.some(q => !q.closed && q.locked)) S.hold.act = 'stop';
    const H = S.hold; if (H && H.act === 'park' && !busy) { const flat = Math.abs(at(est.s).g) < .035 && [SHOVEL, CRUSHER, ...CROSS].every(c => Math.abs(dS(c, est.s)) > 24); if (!p.v || H.down) {} else if (flat) H.down = true; if (H.down) p.v = 0; else p.v = Math.min(p.v, 4.2); if (p.d === LANE) p.d = 9.2; p.why = H.down ? `${H.why}. Parked, waiting for the control room` : `${H.why}. Looking for a flat place to park`; ego.back = 0; }
    if (H && H.act === 'stop') { p.v = 0; ego.back = 0; const f = S.fault; brake = f && f.key === 'brake' ? 2 : f && f.key === 'steer' ? 4 : 2.6; p.why = `${H.why}. ${ego.v > .1 ? 'Stopping' : 'Stopped'}`; }
    if (H && H.act === 'living' && p.v > 0) { p.v = 0; p.why = `${H.why}. Waiting for ${S.alarms.some(q => !q.closed && q.flow === 'animal') ? 'the road to clear' : 'the control room'}`; }
    if (!H && S.t-S.horn < 4) { p.v = 0; p.why = 'Released. Sounding the horn before moving'; }
    if (stop) { p.v = 0; p.why = stop; }
    if (!p.why) p.why = ego.phase === 'toShovel' ? 'Returning empty to the shovel' : 'Hauling ore to the crusher';
    S.plan = p; S.vmax = vmax;
    // physics: tyres can only deliver what the real grip allows, and gravity adds or takes away
    const sl = slope(ego.s)*Math.sign(ego.v || 1), grab = Math.min(brake, S.mu*9.81), most = Math.max(.05, grab + 9.81*sl), ask = ego.v-p.v; S.slide = ego.v > 1 && ask > most*dt*1.5 && brake > S.mu*9.81; if (S.slide && !S.wasSlide) { S.slides++; log('Tyres sliding under hard braking', 'stop'); } S.wasSlide = S.slide; S.canBrake = Math.min(2.6, S.mu*9.81) + 9.81*slope(ego.s);
    if (ego.v < 0) ego.v += clamp(p.v-ego.v, -brake*dt, 2*dt); else ego.v += clamp(p.v-ego.v, -most*dt, clamp(1-2.5*sl, .5, 1.2)*dt); if (busy) ego.v = 0;
    const look = 9 + .9*Math.abs(ego.v), T = pos(est.s+look, est.d + (p.d-est.d)*.85), al = wrapA(Math.atan2(T.x-est.x, T.z-est.z)-est.a); S.aim = T;
    const want = ego.v < 0 ? clamp(-1.2*wrapA(at(est.s).a-est.a), -.4, .4) : clamp(Math.atan(2*6.5*Math.sin(al)/look), -.6, .6);
    if (!(S.fault && S.fault.key === 'steer')) ego.steer += clamp(want-ego.steer, -.7*dt, .7*dt); ego.w = ego.v/6.5*Math.tan(ego.steer); ego.a = wrapA(ego.a+ego.w*dt); ego.x += Math.sin(ego.a)*ego.v*dt; ego.z += Math.cos(ego.a)*ego.v*dt;
    const q = project(ego.x, ego.z, ego.s), lim = HALF-ego.hw+.8; ego.s = q.s; ego.d = q.d;
    if (Math.abs(ego.d) > lim) { const c = pos(ego.s, Math.sign(ego.d)*lim); ego.x = c.x; ego.z = c.z; if (!(S.t-S.bermT < 6)) { S.contacts++; log('Touched the berm', 'stop'); } S.bermT = S.t; }
    const g = at(ego.s); ego.y = g.y; ego.g = g.g;
    S.estErr = Math.hypot(est.x-ego.x, est.z-ego.z);
    for (const o of world) { if (o === egoT) continue; if (Math.abs(dS(o.s, ego.s)) < o.hs+ego.hl-.2 && Math.abs(o.d-ego.d) < o.hd+ego.hw-.2) { const key = 'c'+o.name; if (!(S.t-S[key] < 8)) { S.contacts++; log(`Contact with ${o.rock ? 'a rock' : o.name}`, 'stop'); } S[key] = S.t; if (o.rock) { S.rocks = S.rocks.filter(k => k.name !== o.name); S.tracks.delete(o.name); } } }
    for (const o of S.dummies) if (Math.abs(dS(o.s, ego.s)) < ego.hl+.2 && Math.abs(o.d-ego.d) < ego.hw+.2 && ego.v > .3 && !o.hit) { o.hit = true; S.hits.push({ kind: o.kind, v: ego.v }); log(`TEST FAILED: ${o.label.toLowerCase()} hit at ${(ego.v*3.6).toFixed(0)} km/h`, 'stop'); if (!S.hold) S.hold = { act: 'living', why: 'Dummy hit' }; raise('living', 'person', { name: `${o.label} hit in test`, p: 1, tag: 'OBS01.CONTACT', val: 'TRUE', does: 'Stops and stays stopped', holds: true }); }
    S.dummies = S.dummies.filter(o => !o.hit);
    if (!S.hist.length || S.t-S.hist[S.hist.length-1].t >= .25) { S.hist.push({ t: S.t, g: set.gps ? S.gpsErr : null, e: S.estErr }); if (S.hist.length > 160) S.hist.shift(); }
  };
  let rockN = 0;
  const dropRock = (ahead = 45) => { let s = (ego.s+ahead)%N; if ([SHOVEL, CRUSHER, ...CROSS].some(c => Math.abs(dS(c, s)) < 26)) s = (s+52)%N; if (S.cars.some(c => c.dir && Math.abs(dS(c.s, s)) < 16) || S.rocks.length > 3 || S.rocks.some(r => Math.abs(dS(r.s, s)) < 24)) return false;
    const w = .8+Math.random()*.9, d = 4+Math.random()*5, p = pos(s, d); S.rocks.push({ name: 'Rock '+(++rockN), rock: true, s, d, x: p.x, y: p.y, z: p.z, a: p.a, hl: w, hw: w, h: w*1.1, t0: S.t }); return true; };
  reset();
  return { S, L, step, reset, dropRock, cross, skyAt, pingSonar: () => { for (const u of UNITS) u.next = 0; sonar(); }, breakdown, advance, can, FAULTS, FLOW, BODY, tarpRed, road, N, at, pos, dS, terrain, ground, base, gapAt, posts, structures, SHOVEL, CRUSHER, CROSS, HALF, LANE, SONAR_RANGE: RANGE, SONAR_DEAD: DEAD, LIDARS, SENS, CORNERS, blind, noise, smooth, clamp, lerp };
})();
