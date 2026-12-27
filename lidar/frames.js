// Raw LiDAR turns from the simulator's own mine, with true labels kept in a separate file.
//   node lidar/frames.js <out folder> <scenes> <seed> <condition> [train|test]
// Each scene is 3 turns, 0.1 s apart. The truck drives, people walk, dust clouds stay where they are.
// Output: <name>.bin  float32 x, y, z, channel, column, sensor for every return (truck frame: X forward, Y left, Z up, metres)
//                     sensor 0 = main LiDAR, 1 and 2 = front left and front right corner LiDARs
//         <name>.json true objects, road centre line from the map (with position error), truck movement from odometry
// The detector reads points, road and movement only. Labels are for training and scoring.
const fs = require('fs'), path = require('path');
const [out, nF, seed0, cond = 'dry', split = 'test'] = process.argv.slice(2);
let seed = +seed0 | 0; Math.random = () => { seed = seed+0x6D2B79F5 | 0; let t = Math.imul(seed^seed>>>15, 1|seed); t = t+Math.imul(t^t>>>7, 61|t)^t; return ((t^t>>>14)>>>0)/4294967296; };
const Sim = new Function(fs.readFileSync(path.join(__dirname, '..', 'sim.js'), 'utf8')+';return Sim')();
const R = Math.random, U = (a, b) => a+(b-a)*R(), G = () => Math.sqrt(-2*Math.log(1-R()))*Math.cos(6.28318*R()), pick = a => a[Math.floor(R()*a.length)], D2R = Math.PI/180;

// PUBLISHED (Ouster OS1 REV7): 128 channels, 45 deg vertical, 1024 columns per turn, 90 m on a 10 % target at 90 % detection
const CH = 128, HALF = 22.5, COLS = 1024, R10 = 90, FWD = 60, MOUNT = { x: 5.4, z: 7.4 }, TURNS = 3;
// PUBLISHED (Ouster OSDome): 180 deg view, 20 m on a 10 % target. ASSUMED here: 512 columns a turn, channels above the horizon not stored
const CORNER = [{ x: 6.3, y: 3.6, z: 2.4, b: 45 }, { x: 6.3, y: -3.6, z: 2.4, b: -45 }], C10 = 20, CCH = 64, CCOL = 214;
// ASSUMED: range multiplier, share of returns lost, stray returns per beam, dust clouds per frame
const COND = { dry: [1, .01, .0001, 0], dust: [.7, .06, .002, .7], heavy: [.4, .15, .006, 2], rain: [.75, .08, .003, 0], fog: [.32, .15, .006, 0], storm: [.44, .2, .008, 1.5],
  debris: [1, .01, .0001, 0], debrisdust: [.4, .15, .006, 2],
  dirty: [1, .01, .0001, 0], half: [1, .01, .0001, 0], tilt: [1, .01, .0001, 0], crouch: [1, .01, .0001, 0], dog: [1, .01, .0001, 0], pose: [1, .01, .0001, 0], empty: [1, .01, .0001, 0], emptydust: [.4, .15, .006, 2] };
const [reach, lost, stray, clouds] = COND[cond], REFL = { ground: .2, truck: .45, person: .25, rock: .15, animal: .2, debris: .25 };

// Shapes: boxes [f, l, z, half length, half width, half height] and ellipsoids. f = forward, l = left, z = centre height
const box = (f, l, z, a, b, c) => ({ f, l, z, a, b, c }), ball = (f, l, z, a, b, c) => ({ f, l, z, a, b, c, e: 1 });
const SHAPES = {
  haul: () => ({ cls: 'truck', parts: [box(0, 0, 2.6, 6.2, 1.6, .7), box(-1.6, 0, 4.6, 4.6, 3.7, 1.3), box(4.4, 0, 3.6, 1.6, 3.2, 1.2), box(4.6, 1.6, 5.4, 1, 1, .9), ...[[3.3, 2.8], [3.3, -2.8], [-2.8, 2.6], [-2.8, -2.6]].map(([f, l]) => ball(f, l, 1.75, 1.75, .9, 1.75))] }),
  cart: () => ({ cls: 'truck', parts: [ball(-1.4, 0, 3, 3.3, 1.7, 1.6), box(3.4, 0, 2.3, 1.3, 1.6, 1.4), box(0, 0, 1.2, 4.8, 1.3, .3), ...[[3.2, 1.6], [3.2, -1.6], [-2.4, 1.6], [-2.4, -1.6]].map(([f, l]) => ball(f, l, 1, 1, .5, 1))] }),
  ute: () => ({ cls: 'truck', parts: [box(0, 0, .85, 2.6, .92, .4), box(.2, 0, 1.5, 1.1, .85, .35), ...[[1.6, .8], [1.6, -.8], [-1.6, .8], [-1.6, -.8]].map(([f, l]) => ball(f, l, .4, .4, .15, .4))] }),
  person: h => ({ cls: 'person', parts: [box(U(-.12, .22)*h, .09*h/1.7, .24*h, .07*h, .06*h, .24*h), box(U(-.22, .12)*h, -.09*h/1.7, .24*h, .07*h, .06*h, .24*h), ball(0, 0, .65*h, .09*h, .14*h, .2*h), ball(U(-.08, .1), .16*h, .62*h, .05*h, .04*h, .17*h), ball(U(-.08, .1), -.16*h, .62*h, .05*h, .04*h, .17*h), ball(.02, 0, .92*h, .07*h, .06*h, .08*h)] }),
  crouch: () => ({ cls: 'person', parts: [ball(0, 0, .45, .3, .25, .4), ball(.15, 0, .85, .13, .11, .13), box(.15, 0, .15, .28, .18, .15)] }),
  rock: () => { const w = U(.4, 1.1); return { cls: 'rock', parts: [ball(0, 0, w*.35, w, w*U(.7, 1), w*U(.75, 1.05)), ball(w*U(-.4, .4), w*U(-.4, .4), w*.5, w*.6, w*.6, w*U(.5, .8))] }; },
  // odd things for training only, so that "solid but unknown" is learned from more than three classes. Dogs stay unseen
  debris: () => { const k = Math.floor(R()*6), h = U(.4, 1.6); return { cls: 'debris', parts: [[box(0, 0, h/2, U(.1, .5), U(.1, .5), h/2)], [box(0, 0, .3, U(.6, 1.8), .12, .15)], [ball(0, 0, .75, .75, .35, .75)], [box(0, 0, h/2, .06, .06, h/2), ball(0, 0, h, .25, .1, .25)], [box(0, 0, .5, .5, .12, .12), box(.4, 0, .2, .05, .12, .2), box(-.4, 0, .2, .05, .12, .2)], [ball(-.4, 0, .3, .4, .3, .3), ball(.4, .1, .45, .3, .3, .4)]][k] }; },
  dog: () => ({ cls: 'animal', parts: [ball(0, 0, .45, .42, .13, .16), ball(.45, 0, .62, .15, .09, .1), box(.3, 0, .16, .05, .1, .16), box(-.3, 0, .16, .05, .1, .16)] })
};
const hit = (p, ox, oy, oz, dx, dy, dz) => { // beam against one part, in the object's own frame
  const fx = ox-p.f, fy = oy-p.l, fz = oz-p.z;
  if (p.e) { const A = (dx/p.a)**2+(dy/p.b)**2+(dz/p.c)**2, B = fx*dx/p.a**2+fy*dy/p.b**2+fz*dz/p.c**2, C = (fx/p.a)**2+(fy/p.b)**2+(fz/p.c)**2-1, q = B*B-A*C; if (q < 0) return 1e9; const t = (-B-Math.sqrt(q))/A; return t > 0 ? t : 1e9; }
  let a = 0, b = 1e9; for (const [o, d, h] of [[fx, dx, p.a], [fy, dy, p.b], [fz, dz, p.c]]) { if (Math.abs(d) < 1e-9) { if (Math.abs(o) > h) return 1e9; continue; } let u = (-h-o)/d, v = (h-o)/d; if (u > v) [u, v] = [v, u]; a = Math.max(a, u); b = Math.min(b, v); } return a <= b && a > 0 ? a : 1e9;
};
// Small ruts and loose stones on top of the simulator's smooth ground. ASSUMED: about 4 cm
const rough = (x, z) => Sim.ground(x, z)+.05*(Sim.noise(x*1.7, z*1.7)-.5)+.06*(Sim.noise(x*.45+7, z*.45)-.5);
const CELL = .25, X0 = -215, Z0 = -320, NX = 1560, NZ = 1680, map = new Float32Array(NX*NZ); for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) map[j*NX+i] = rough(X0+i*CELL, Z0+j*CELL);
const ground = (x, z) => { const u = (x-X0)/CELL, v = (z-Z0)/CELL, i = u|0, j = v|0; if (u < 0 || v < 0 || i >= NX-1 || j >= NZ-1) return Sim.ground(x, z); const f = u-i, g = v-j, k = j*NX+i; return (map[k]*(1-f)+map[k+1]*f)*(1-g)+(map[k+NX]*(1-f)+map[k+NX+1]*f)*g; };

const TEST = s => Math.floor(s/60)%4 === 3; // every fourth 60 m of road is kept only for testing
const files = [], meta = { cond, seed: +seed0, split, frames: [] };
// One beam. Returns the measured range, or 0 for no return
const beam = (O, dx, dy, dz, objs, cl, r10, far, main, blocked) => {
  let t = far, who = null; for (const o of objs) { const rx = O[0]-o.x, rz = O[2]-o.z, ox = rx*o.sa+rz*o.ca, oy = rx*o.ca-rz*o.sa, hx = dx*o.sa+dz*o.ca, hy = dx*o.ca-dz*o.sa, b = ox*hx+oy*hy, L = hx*hx+hy*hy; if (b > 0 || ox*ox+oy*oy-b*b/L > (o.size+1.5)**2) continue; let q = 1e9; for (const p of o.parts) q = Math.min(q, hit(p, ox, oy, O[1]-o.y, hx, hy, dy)); if (q < far) o.solo[main]++; if (q < t) { t = q; who = o; } }
  if (dy < .15) { let a = main ? .8 : 6, ga = O[1]+dy*a-ground(O[0]+dx*a, O[2]+dz*a); for (let q = a+1; a < t; q += .35+q*.02) { q = Math.min(q, t+.01); const g = O[1]+dy*q-ground(O[0]+dx*q, O[2]+dz*q); if (g <= 0) { const h = a+(q-a)*ga/(ga-g); if (h < t) { t = h; who = 'g'; } break; } a = q; ga = g; } }
  if (who && who !== 'g') who.hits[main]++;
  for (const k of cl) { const rx = O[0]-k.x, ry = O[1]-k.y, rz = O[2]-k.z, b = rx*dx+ry*dy+rz*dz, m = k.r*k.r-(rx*rx+ry*ry+rz*rz-b*b); if (m > 0 && R() < k.q) { const h = -b+U(-1, 1)*Math.sqrt(m); if (h > 1 && h < t) { t = h; who = 'd'; } } }
  if (R() < stray) { const h = (main ? 1 : 3)-12*Math.log(1-R()); if (h < t) { t = h; who = 'd'; } }
  if (!who || blocked || R() < lost) return 0;
  if (who !== 'd') { let rho = REFL[who === 'g' ? 'ground' : who.cls]; if (who === 'g') rho *= Math.max(.25, Math.min(1, -dy*3)); const R90 = Math.min(170, r10*Math.sqrt(rho/.1))*reach; if (R() > 1/(1+Math.exp((t-R90)/(.08*R90)-2.2))) return 0; if (who !== 'g') who.got[main]++; }
  return t+G()*(.01+.0006*t);
};
for (let fr = 0; fr < +nF; fr++) {
  let s; do s = R()*Sim.N; while (TEST(s) !== (split === 'test')); const ed = Sim.LANE+U(-1.5, 1.5), v = U(2, 11), off = U(-.04, .04), objs = [];
  const put = (kind, near, far) => { for (let k = 0; k < 30; k++) { const ds = U(near, far), d = U(-12, 12), p = Sim.pos(s+ds, d), o = SHAPES[kind](kind === 'person' ? (R() < .4 ? U(.95, 1.3) : U(1.55, 1.9)) : 0); if (Sim.gapAt((s+ds)%Sim.N) < .9) continue; const size = Math.max(...o.parts.map(q => Math.abs(q.f)+q.a)); if (objs.some(q => Math.hypot(q.x-p.x, q.z-p.z) < q.size+size+.8)) continue; const h = kind === 'person' ? o.parts[5].z+o.parts[5].c : Math.max(...o.parts.map(q => q.z+q.c)), a = p.a+(o.cls === 'truck' ? pick([0, Math.PI])+U(-.15, .15) : R()*6.28); objs.push({ ...o, kind, x: p.x, z: p.z, a, size, h, v: o.cls === 'truck' ? U(0, 8) : kind === 'crouch' || o.cls === 'rock' || o.cls === 'debris' ? 0 : o.cls === 'animal' ? U(0, 3) : U(0, 1.6) }); return; } };
  if (!cond.startsWith('empty')) { if (R() < .75) put(pick(['haul', 'cart', 'ute']), 22, 85); const p = cond === 'crouch' ? 'crouch' : cond === 'dog' ? 'dog' : cond.startsWith('debris') ? 'debris' : 'person'; put(p, 9, 62); put(p, 9, 62); put(p === 'debris' ? 'debris' : 'rock', 9, 62); put('rock', 9, 62); }
  const cl = []; for (let k = Math.floor(clouds)+(R() < clouds%1 ? 1 : 0); k--;) { const p = Sim.pos(s+U(12, 55), U(-11, 11)); cl.push({ x: p.x, z: p.z, y: ground(p.x, p.z)+U(.5, 1.6), r: U(.8, 2.4), q: U(.1, .4), vx: U(-1.5, 1.5), vz: U(-1.5, 1.5) }); }
  const mis = cond === 'tilt' ? 1.5*D2R : 0, n = Math.round(COLS*FWD*2/360), dirt = U(-40, 40), big = cond === 'pose' ? 6 : 1, ex = G()*.12*big, ey = G()*.12*big, eh = G()*.004*big; let last = null;
  for (let turn = 0; turn < TURNS; turn++) {
    const e = Sim.pos(s+turn*v*.1, ed), ea = e.a+off, pitch = Math.atan(e.g), sa = Math.sin(ea), ca = Math.cos(ea), cp = Math.cos(pitch), sp = Math.sin(pitch), y0 = ground(e.x, e.z), pts = [];
    const W = (x, y, z) => { const f = x*cp-z*sp, u = x*sp+z*cp; return [e.x+f*sa+y*ca, y0+u, e.z+f*ca-y*sa]; }, toT = (X, Y, Z) => { const rx = X-e.x, rz = Z-e.z, f = rx*sa+rz*ca, l = rx*ca-rz*sa, u = Y-y0; return [f*cp+u*sp, l, -f*sp+u*cp]; };
    for (const o of objs) { if (turn) { o.x += Math.sin(o.a)*o.v*.1; o.z += Math.cos(o.a)*o.v*.1; } o.y = ground(o.x, o.z); o.sa = Math.sin(o.a); o.ca = Math.cos(o.a); o.hits = [0, 0]; o.solo = [0, 0]; o.got = [0, 0]; } if (turn) for (const k of cl) { k.x += k.vx*.1; k.z += k.vz*.1; }
    const O = W(MOUNT.x, 0, MOUNT.z);
    for (let c = 0; c < n; c++) { const az = (c-(n-1)/2)*360/COLS*D2R, sz = Math.sin(az), cz = Math.cos(az), blocked = cond === 'dirty' && Math.abs(az/D2R-dirt) < 15; for (let r = 0; r < CH; r++) { if (cond === 'half' && r%2) continue; const el = (HALF-r*2*HALF/(CH-1))*D2R, ce = Math.cos(el), P = W(MOUNT.x+ce*cz, ce*sz, MOUNT.z+Math.sin(el)), m = beam(O, P[0]-O[0], P[1]-O[1], P[2]-O[2], objs, cl, R10, 200, 0, blocked && R() < .97); if (m) { const c2 = Math.cos(el+mis); pts.push(MOUNT.x+m*c2*cz, m*c2*sz, MOUNT.z+m*Math.sin(el+mis), r, c, 0); } } }
    CORNER.forEach((q, k) => { const O = W(q.x, q.y, q.z); for (let c = 0; c < CCOL; c++) { const az = (q.b+(c-(CCOL-1)/2)*360/512)*D2R, sz = Math.sin(az), cz = Math.cos(az); if (Math.abs(az) > 75*D2R) continue; for (let r = 0; r < CCH; r++) { const el = (5-r*1.4)*D2R, ce = Math.cos(el), P = W(q.x+ce*cz, q.y+ce*sz, q.z+Math.sin(el)), m = beam(O, P[0]-O[0], P[1]-O[1], P[2]-O[2], objs, cl, C10, 40, 1, false); if (m) pts.push(q.x+m*ce*cz, q.y+m*ce*sz, q.z+m*Math.sin(el), r, c, k+1); } } });
    // the road centre line comes from the map through the ESTIMATED position, so it carries an error (mean about 0.2 m)
    const road = []; for (let q = -5; q <= 110; q += 3) { const p = Sim.at(s+q), [x, y] = toT(p.x, p.y, p.z); road.push([+(x+ex-y*eh).toFixed(3), +(y+ey+x*eh).toFixed(3)]); }
    // movement since the last turn, from wheel speed (1.5 % error) and gyro
    let move = [0, 0, 0]; if (last) { const rx = e.x-last.x, rz = e.z-last.z, k = 1+.015*G(); move = [(rx*last.sa+rz*last.ca)*k, (rx*last.ca-rz*last.sa)*k, ea-last.ea+.0005*G()]; } last = { x: e.x, z: e.z, sa, ca, ea };
    files.push(Buffer.from(new Float32Array(pts).buffer));
    meta.frames.push({ n: pts.length/6, scene: fr, turn, s: +s.toFixed(1), v: +v.toFixed(1), move, road, dirt: cond === 'dirty' ? +dirt.toFixed(1) : undefined, objects: objs.map(o => { const [x, y, z] = toT(o.x, o.y, o.z); return { cls: o.cls, kind: o.kind, x: +x.toFixed(2), y: +y.toFixed(2), z: +z.toFixed(2), a: +(o.a-ea).toFixed(3), size: +o.size.toFixed(2), h: +o.h.toFixed(2), solo: o.solo, hits: o.hits, got: o.got }; }) });
  }
}
const name = path.join(out, `${split}_${cond}_${seed0}`); fs.mkdirSync(out, { recursive: true }); fs.writeFileSync(name+'.bin', Buffer.concat(files)); fs.writeFileSync(name+'.json', JSON.stringify(meta)); console.log(name, nF, 'scenes');
