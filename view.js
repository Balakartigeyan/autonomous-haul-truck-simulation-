// Drawing, camera and control-room panel. All behaviour lives in sim.js.
{
const $ = i => document.getElementById(i), { S, L } = Sim, { set, ego, est } = S, T3 = window.THREE, V = (x, y, z) => new T3.Vector3(x, y, z);
const fail = m => { $('load').textContent = m; $('load').style.zIndex = 2; };
let gl; try { gl = new T3.WebGLRenderer({ canvas: $('gl'), antialias: true, powerPreference: 'high-performance' }); } catch (e) { fail(T3 ? 'This browser cannot show 3D. Try Chrome or Safari, or turn on hardware acceleration.' : 'The 3D library did not load. Check your connection and reopen the page.'); throw e; }
let ratio = Math.min(devicePixelRatio || 1, 2); gl.setPixelRatio(ratio); gl.shadowMap.enabled = true; gl.shadowMap.type = T3.PCFShadowMap;

// ---------- scene ----------
const DAY = new T3.Color('#dca488'), NIGHT = new T3.Color('#0d1416'), scene = new T3.Scene(), cam = new T3.PerspectiveCamera(55, 1, .5, 1400);
scene.fog = new T3.Fog(DAY, 180, 620);
const hemi = new T3.HemisphereLight('#cfeaf0', '#8a4630', 1.7), sun = new T3.DirectionalLight('#ffe3bd', 2.6); scene.add(hemi, sun, sun.target);
sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 10, far: 260 }); sun.shadow.bias = -.002; sun.shadow.normalBias = .4;
const mat = (c, o) => new T3.MeshLambertMaterial({ color: c, flatShading: true, ...o });
const M = { yellow: mat('#ffbe1f'), white: mat('#f3ece4'), dark: mat('#2b2422'), steel: mat('#7d7672'), tyre: mat('#1d1918'), ore: mat('#7c2a1c'), rust: mat('#a94c2e'), blue: mat('#2f8fa3'), rock: mat('#8f4a35'), post: mat('#ffffff', { emissive: '#3fe3e6', emissiveIntensity: .5 }) };
const WX = S.wx, GREY = new T3.Color('#999994'), MUD = new T3.Color('#6b3a28'), wxC = new T3.Color(), roadM = new T3.MeshLambertMaterial({ vertexColors: true, side: T3.DoubleSide });
const RN = 420, rain = new T3.LineSegments(new T3.BufferGeometry(), new T3.LineBasicMaterial({ color: '#e6eef0', transparent: true, fog: false, depthWrite: false })); { const p = new Float32Array(RN*6); for (let i = 0; i < RN; i++) { const a = Math.random()*6.283, r = 4+Math.random()*26, y = Math.random()*32-16; p.set([Math.cos(a)*r, y, Math.sin(a)*r, Math.cos(a)*r+.12, y+1.1, Math.sin(a)*r], i*6); } rain.geometry.setAttribute('position', new T3.BufferAttribute(p, 3)); rain.frustumCulled = false; scene.add(rain); }
const world = new T3.Group(); scene.add(world);

const sky = new T3.Mesh(new T3.SphereGeometry(1100, 24, 12), new T3.ShaderMaterial({ side: T3.BackSide, depthWrite: false, fog: false, uniforms: { g: { value: 0 } }, vertexShader: 'varying float h;void main(){h=normalize(position).y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'uniform float g;varying float h;void main(){vec3 a=vec3(.863,.643,.533),b=vec3(.95,.80,.66),c=vec3(.36,.66,.72);gl_FragColor=vec4(mix(mix(mix(a,b,smoothstep(.0,.12,h)),c,smoothstep(.08,.55,h)),vec3(.60,.60,.58),g),1.);}' })); world.add(sky);

{ // terrain: flat-shaded benches coloured by layer
  const n = 210, size = 860, g = new T3.PlaneGeometry(size, size, n, n).rotateX(-Math.PI/2).translate(0, 0, -95), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, Sim.terrain(p.getX(i), p.getZ(i)));
  const f = g.toNonIndexed(), q = f.attributes.position, col = new Float32Array(q.count*3), lay = ['#8a3320','#a5452a','#bd5e38','#98402b','#c97a4c','#b05a3a','#cf8a5c'].map(c => new T3.Color(c)), c = new T3.Color();
  for (let i = 0; i < q.count; i += 3) { const y = (q.getY(i)+q.getY(i+1)+q.getY(i+2))/3, x = q.getX(i), z = q.getZ(i), sl = Math.max(q.getY(i), q.getY(i+1), q.getY(i+2)) - Math.min(q.getY(i), q.getY(i+1), q.getY(i+2)), nn = Sim.noise(x/9, z/9);
    c.copy(lay[Math.floor(Math.max(0, y+nn*1.6)/4.2) % 7]); if (sl < 1.4) c.lerp(new T3.Color('#c4714a'), .65); c.multiplyScalar(.86+.24*nn);
    for (let k = 0; k < 3; k++) c.toArray(col, (i+k)*3); }
  f.setAttribute('color', new T3.BufferAttribute(col, 3)); f.computeVertexNormals();
  const m = new T3.Mesh(f, new T3.MeshLambertMaterial({ vertexColors: true })); m.receiveShadow = true; world.add(m);
}
{ // haul road with safety berms, one ribbon
  const cols = [[-26,-3],[-18.5,0],[-16.6,2.2],[-15.8,2.2],[-14,0],[-9.5,.05],[-3.5,.05],[0,.12],[3.5,.05],[9.5,.05],[14,0],[15.8,2.2],[16.6,2.2],[18.5,0],[26,-3]], pts = [], C = [], idx = [], st = 2, m = Math.floor(Sim.N/st), a = new T3.Color('#d69468'), b = new T3.Color('#b5663f'), k = new T3.Color('#9c472c'), c = new T3.Color();
  for (let i = 0; i < m; i++) { const s = i*st, g = Sim.gapAt(s); cols.forEach(([d, h]) => { const p = Sim.pos(s, d), A = Math.abs(d); pts.push(p.x, p.y + (A > 13 ? h*g + (A > 14 && A < 18 ? (Sim.noise(s*.7, d)-.5)*.5*g : 0) : h), p.z); c.copy(A > 14 ? k : [9.5, 3.5].includes(A) ? b : a).multiplyScalar(.9+.18*Sim.noise(s/5, d)); C.push(c.r, c.g, c.b); }); }
  const w = cols.length; for (let i = 0; i < m; i++) for (let j = 0; j < w-1; j++) { const A = i*w+j, B = ((i+1)%m)*w+j; idx.push(A, B, A+1, B, B+1, A+1); }
  const g = new T3.BufferGeometry(); g.setAttribute('position', new T3.Float32BufferAttribute(pts, 3)); g.setAttribute('color', new T3.Float32BufferAttribute(C, 3)); g.setIndex(idx); g.computeVertexNormals();
  const r = new T3.Mesh(g, roadM); r.receiveShadow = true; world.add(r);
}
const box = (g, m, w, h, l, x, y, z, rx = 0) => { const o = new T3.Mesh(new T3.BoxGeometry(w, h, l), m); o.position.set(x, y, z); o.rotation.x = rx; o.castShadow = true; g.add(o); return o; };
const cyl = (g, m, r, h, x, y, z, axis, r2 = r, seg = 14) => { const o = new T3.Mesh(new T3.CylinderGeometry(r2, r, h, seg), m); o.position.set(x, y, z); if (axis === 'x') o.rotation.z = Math.PI/2; if (axis === 'z') o.rotation.x = Math.PI/2; o.castShadow = true; g.add(o); return o; };
const wheel = (g, r, w, x, z) => { const o = new T3.Group(); cyl(o, M.tyre, r, w, 0, 0, 0, 'x', r, 16); cyl(o, M.steel, r*.52, w+.08, 0, 0, 0, 'x', r*.52, 7); o.position.set(x, r, z); g.add(o); (g.userData.wheels ||= []).push([o, r]); return o; };
{ // reflector posts
  const g = new T3.CylinderGeometry(.16, .16, 3.4, 6), i = new T3.InstancedMesh(g, M.post, Sim.posts.length), m = new T3.Matrix4(); Sim.posts.forEach((p, k) => i.setMatrixAt(k, m.makeTranslation(p.x, p.y+1.6, p.z))); world.add(i); }

// ---------- machines: none of them has a cab ----------
const mast = (g, x, y, z) => { cyl(g, M.dark, .14, 1.2, x, y, z); const p = cyl(g, M.blue, .42, .5, x, y+.8, z); box(p, M.dark, .5, .2, .12, 0, 0, .38); g.userData.spin = p; };
const haul = paint => { const g = new T3.Group(), u = g.userData; u.front = [wheel(g, 1.75, 1.5, 2.9, 3.8), wheel(g, 1.75, 1.5, -2.9, 3.8)]; for (const x of [2.2, -2.2]) wheel(g, 1.75, 2.6, x, -2.9);
  box(g, M.dark, 2.6, 1.2, 11.4, 0, 2.1, -.2); box(g, paint, 6.6, 1.9, 2.4, 0, 3.7, 5); box(g, M.dark, 3.4, 1.7, .2, 0, 3.5, 6.25); box(g, paint, 7.2, .3, 3.2, 0, 4.75, 4.7);
  box(g, M.white, 7.3, .5, .5, 0, 1.7, 6.3); for (const x of [2.8, -2.8]) box(g, new T3.MeshBasicMaterial({ color: '#fff6d8' }), .8, .4, .1, x, 3.5, 6.28);
  for (const x of [3.4, 2.6, -2.6, -3.4]) box(g, M.steel, .1, 1, .1, x, 5.4, 6.1); box(g, M.steel, 7, .1, .1, 0, 5.9, 6.1);
  const bed = new T3.Group(); bed.position.set(0, 3.1, -5.2); g.add(bed); u.bed = bed; // hinge at the rear
  box(bed, paint, 7.2, .4, 8.6, 0, .5, 3.6, -.07); for (const x of [3.6, -3.6]) { box(bed, paint, .35, 2.6, 9, x, 2, 3.7, -.05); for (let k = 0; k < 4; k++) box(bed, M.dark, .16, 2.4, .3, x*1.07, 1.8, .6+k*2.1); }
  box(bed, paint, 7.2, 3, .4, 0, 2.3, 8, -.25); box(bed, paint, 7.4, .35, 3.4, 0, 3.75, 9.3);
  const ore = new T3.Mesh(new T3.IcosahedronGeometry(1, 1), M.ore), q = ore.geometry.attributes.position; for (let i = 0; i < q.count; i++) { const k = 1+.18*(Sim.noise(q.getX(i)*3+9, q.getZ(i)*3+q.getY(i)*2+9)-.5); q.setXYZ(i, q.getX(i)*k, q.getY(i)*k, q.getZ(i)*k); } ore.geometry.computeVertexNormals(); ore.position.set(0, 1.4, 3.9); ore.castShadow = true; bed.add(ore); u.ore = ore;
  mast(g, 0, 5.4, 5.2); return g; };
const make = { truck: () => haul(M.white),
  water: () => { const g = new T3.Group(); for (const z of [3.2, -1.4, -3.6]) for (const x of [2.1, -2.1]) wheel(g, 1.1, 1.1, x, z); box(g, M.dark, 2.4, .7, 9.6, 0, 1.6, 0); cyl(g, M.blue, 1.9, 6.2, 0, 3.4, -1.6, 'z'); box(g, M.white, 5, 1.8, 2, 0, 2.7, 3.7); mast(g, 0, 4, 3.7); return g; },
  grader: () => { const g = new T3.Group(); for (const x of [1.3, -1.3]) { wheel(g, .95, .7, x, 4); wheel(g, .95, .7, x, -1.8); wheel(g, .95, .7, x, -3.8); } box(g, M.yellow, .8, .8, 6.4, 0, 2.4, 2); box(g, M.yellow, 2.2, 1.6, 4, 0, 2.2, -2.6); const b = box(g, M.steel, 4, .9, .25, 0, .7, 1.2); b.rotation.y = .5; mast(g, 0, 3, -1.6); return g; },
  dozer: () => { const g = new T3.Group(); for (const x of [1.6, -1.6]) box(g, M.tyre, .9, 1.3, 5, x, .7, -.4); box(g, M.yellow, 2.3, 1.7, 4, 0, 1.8, -.4); box(g, M.steel, 4.7, 1.7, .4, 0, 1, 3.2, -.15); mast(g, 0, 2.9, -.6); return g; },
  rover: () => { const g = new T3.Group(); for (const z of [1.5, -1.5]) for (const x of [1, -1]) wheel(g, .55, .45, x, z); box(g, M.blue, 1.9, .7, 4.4, 0, 1, 0); box(g, M.white, 1.5, .3, 3, 0, 1.45, 0); mast(g, 0, 1.4, 0); return g; } };
const truck = haul(M.yellow); world.add(truck);
const hw = new T3.Group(); truck.add(hw); { // the sensor hardware, at the positions in sensors.js
  const m = s => new T3.MeshLambertMaterial({ color: s.c, emissive: s.c, emissiveIntensity: .25 });
  SENSORS.forEach((s, i) => { if (!i) return; const k = m(s); for (const [f, l, z] of s.at) { const g = new T3.Group(); g.position.set(l, z, f); hw.add(g);
    if (i === 1) { cyl(g, M.dark, .4, .35, 0, -.25, 0); const d = new T3.Mesh(new T3.SphereGeometry(.38, 12, 8), k); g.add(d); } else if (i === 2) { box(g, M.dark, 1.3, .8, .2, 0, 0, 0); box(g, k, 1.1, .6, .3, 0, 0, 0); } else if (i === 3) cyl(g, k, .2, .3, 0, 0, 0, Math.abs(l) > 3 ? 'x' : 'z'); else if (i === 4) { cyl(g, M.dark, .08, .8, 0, -.4, 0); cyl(g, k, .42, .18, 0, .1, 0, '', .3); } else box(g, k, .5, .5, .5, 0, 0, 0); } }); }
const lidMast = truck.children.filter(o => o.position.x === 0 && o.position.z === 5.2);
const ringM = new T3.Mesh(new T3.RingGeometry(.985, 1, 72).rotateX(-Math.PI/2), new T3.MeshBasicMaterial({ color: '#ff3d2e', side: T3.DoubleSide, transparent: true, opacity: .9, fog: false, depthTest: false })); ringM.position.set(0, .5, 5.4); truck.add(ringM);
const cov = SENSORS.map((s, i) => { const g = new T3.Group(), a = o => new T3.MeshBasicMaterial({ color: s.c, transparent: true, opacity: o, side: T3.DoubleSide, depthWrite: false, fog: false });
  if (i === 1) for (const c of Sim.CORNERS) { const m = new T3.Mesh(new T3.CircleGeometry(14, 28, Math.PI/2-2.28, 4.56).rotateX(-Math.PI/2).rotateY(Math.PI), a(.2)); m.position.set(c.l, .7, c.f); m.rotation.y = c.b; g.add(m); }
  if (i === 2) for (const f of [6.6, -6.6]) { const m = new T3.Mesh(new T3.CircleGeometry(60, 28, Math.PI/2-1.05, 2.1).rotateX(-Math.PI/2).rotateY(Math.PI), a(.28)); m.position.set(0, 1.8, f); if (f < 0) m.rotation.y = Math.PI; g.add(m); }
  g.visible = false; truck.add(g); return g; }); const cars = new Map(), rocks = new Map();

{ // crusher, conveyor, stockpile
  const p = Sim.structures[1], g = new T3.Group(); g.position.set(p.x, p.y, p.z); g.rotation.y = p.a; world.add(g);
  box(g, M.blue, 13, 11, 14, 0, 5.5, 0); box(g, M.white, 13.8, 1, 15, 0, 11.5, 0); box(g, M.rust, 8, 5, 8, 0, 14.4, 0); box(g, M.dark, .2, 4, 5, -6.6, 3, 0); for (let k = 0; k < 4; k++) box(g, M.white, .15, 1.5, 1.8, -6.6, 8.5, -5+k*3.3);
  const c = new T3.Group(); c.position.set(20, 11, 0); c.rotation.z = .28; g.add(c); box(c, M.white, 34, 2.4, 3, 0, 0, 0); for (let k = 0; k < 9; k++) box(c, M.blue, .3, 2.7, 3.2, -16+k*4, 0, 0); for (const x of [16, 30]) for (const z of [1.3, -1.3]) box(g, M.steel, .5, 13, .5, x, 5, z);
  cyl(g, M.ore, 15, 13, 40, 5, 0, '', .6, 18); cyl(g, M.ore, 10, 8, 52, 3, 12, '', .5, 16);
  const q = Sim.pos(Sim.CRUSHER-9, Sim.LANE), gr = new T3.Group(); gr.position.set(q.x, q.y+.13, q.z); gr.rotation.y = q.a; world.add(gr); box(gr, M.dark, 9, .1, 7, 0, 0, 0); for (let k = 0; k < 6; k++) box(gr, M.steel, 9, .2, .35, 0, .05, -2.9+k*1.15); }
const shovel = new T3.Group(), house = new T3.Group(), boom = new T3.Group(), bucket = new T3.Group();
{ const p = Sim.structures[0]; shovel.position.set(p.x, p.y, p.z); shovel.rotation.y = p.a; world.add(shovel); for (const x of [2.6, -2.6]) box(shovel, M.tyre, 1.7, 1.9, 9, x, 1, 0); shovel.add(house); house.position.y = 2.2;
  box(house, M.rust, 7, 4.2, 7.5, 0, 2.4, -1.4); box(house, M.white, 7.2, .5, 7.8, 0, 4.7, -1.4); box(house, M.dark, 5, 2, 1.4, 0, 1.6, -5.6); mast(house, 2.4, 5.5, .8);
  boom.position.set(0, 2.6, 2.4); house.add(boom); box(boom, M.rust, 1.3, 1.5, 11, 0, 3, 4.8, -.55); bucket.position.set(0, 6, 9.6); boom.add(bucket); box(bucket, M.rust, 1, 1.1, 8.5, 0, -3, 1.6, 1); box(bucket, M.dark, 3.4, 2.4, 2.8, 0, -6.6, 4); bucket.userData.ore = box(bucket, M.ore, 3, 1.4, 2.4, 0, -5.2, 4);
  const a = Sim.pos(Sim.SHOVEL, 47); for (const [r, h, dx, dz] of [[17,13,0,0],[12,9,18,5],[13,8,-17,4]]) cyl(world, M.ore, r, h, a.x+dx, a.y+h/2-1, a.z+dz, '', 1.5, 14); }

// ---------- what the sensors see ----------
const pg = new T3.BufferGeometry(), pc = new Float32Array(L.CAP*3), pp = new Float32Array(L.CAP*3).fill(-999); pg.setAttribute('position', new T3.BufferAttribute(pp, 3)); pg.setAttribute('color', new T3.BufferAttribute(pc, 3));
const pm = new T3.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: .85, fog: false }), cloud = new T3.Points(pg, pm); cloud.frustumCulled = false; scene.add(cloud);
const KC = ['#000000', '#1d8f98', '#8fb4ff', '#ffe14d', '#b9a49a', '#3fe3e6'].map(c => new T3.Color(c)); let drawn = 0;
const wire = new T3.EdgesGeometry(new T3.BoxGeometry(1, 1, 1)), wL = new T3.LineBasicMaterial({ color: '#3fe3e6', fog: false }), wR = new T3.LineBasicMaterial({ color: '#ff9a4d', fog: false }), wS = new T3.LineBasicMaterial({ color: '#d9b3ff', fog: false }), boxes = Array.from({ length: 14 }, () => { const b = new T3.LineSegments(wire, wL); b.visible = false; scene.add(b); return b; });
const cones = S.sonar.map(u => { const g = new T3.CircleGeometry(1, 8, Math.PI/2-.28, .56).rotateX(-Math.PI/2).rotateY(Math.PI), m = new T3.Mesh(g, new T3.MeshBasicMaterial({ color: '#d9b3ff', transparent: true, opacity: .3, side: T3.DoubleSide, depthWrite: false, fog: false })); m.position.set(u.l, 1.1, u.f); m.rotation.y = u.b; truck.add(m); return m; });
const beam = new T3.Mesh(new T3.CircleGeometry(1, 6, Math.PI/2, .3).rotateX(-Math.PI/2).rotateY(Math.PI), new T3.MeshBasicMaterial({ color: '#3fe3e6', transparent: true, opacity: .13, side: T3.DoubleSide, depthWrite: false, fog: false })); beam.position.set(0, 6.6, 5.2); truck.add(beam);
const fix = Array.from({ length: 14 }, (_, i) => { const m = new T3.Mesh(new T3.SphereGeometry(.65, 8, 6), new T3.MeshBasicMaterial({ color: '#ff7fb0', transparent: true, opacity: 1-i/15, fog: false, depthTest: false })); m.position.y = -999; scene.add(m); return m; }); let fixN = 0, fixI = 0;
const path = new T3.Line(new T3.BufferGeometry().setAttribute('position', new T3.BufferAttribute(new Float32Array(26*3), 3)), new T3.LineBasicMaterial({ color: '#ffffff', fog: false })); path.frustumCulled = false; scene.add(path);
// dust puffs
const pt = document.createElement('canvas'); pt.width = pt.height = 64; { const c = pt.getContext('2d'), g = c.createRadialGradient(32,32,2,32,32,31); g.addColorStop(0, 'rgba(235,185,150,.55)'); g.addColorStop(1, 'rgba(235,185,150,0)'); c.fillStyle = g; c.fillRect(0,0,64,64); }
const puffT = new T3.CanvasTexture(pt), puffs = Array.from({ length: 46 }, () => { const s = new T3.Sprite(new T3.SpriteMaterial({ map: puffT, transparent: true, depthWrite: false, opacity: 0 })); s.userData.t = 9; world.add(s); return s; }); let puffI = 0, puffC = 0;
const puff = (x, y, z, k = 1) => { const p = puffs[puffI++ % puffs.length]; p.position.set(x+Math.random()*3-1.5, y+1, z+Math.random()*3-1.5); p.userData.t = 0; p.userData.k = k; };
// ore falling through the grate
const chunks = new T3.InstancedMesh(new T3.IcosahedronGeometry(.45, 0), M.ore, 40), cm = new T3.Matrix4(); chunks.frustumCulled = false; world.add(chunks);

const pose = (g, o, dt) => { g.position.set(o.x, o.y, o.z); g.rotation.set(-Math.atan(o.g||0), o.a, 0, 'YXZ'); for (const [w, r] of g.userData.wheels||[]) w.children.forEach(c => c.rotation.x += o.v*dt/r); if (g.userData.spin) g.userData.spin.rotation.y += dt*9;
  if (g.userData.bed) { g.userData.bed.rotation.x = -(o.bed||0)*.85; const f = o.load||0; g.userData.ore.visible = f > .03; g.userData.ore.scale.set(3.1, 2.3*f+.1, 3.7*Math.min(1, f*1.6)+.1); } };

// ---------- camera ----------
let mode = 'chase', yaw = .45, pitch = .33, dist = 40, W = 1, H = 1; const eye = V(0, 60, 60), look = V(0, 0, 0); let first = true;
const presets = { chase: [.45, .33, 40], above: [0, 1.25, 105], sensor: [0, .62, 46], rig: [2.4, .32, 24] }; let pick = 0, sub = 0;
const view = m => { mode = m; [yaw, pitch, dist] = presets[m]; document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.view === m)); const s = m === 'sensor'; world.visible = !s; scene.background = s ? NIGHT : null; if (s) scene.add(truck); else world.add(truck); pm.opacity = s ? 1 : .8; };
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => view(b.dataset.view));
const ptr = new Map(); let pinch = 0; const C = $('gl');
C.onpointerdown = e => { ptr.set(e.pointerId, [e.clientX, e.clientY]); C.setPointerCapture(e.pointerId); pinch = 0; };
C.onpointermove = e => { const p = ptr.get(e.pointerId); if (!p) return; const dx = e.clientX-p[0], dy = e.clientY-p[1]; p[0] = e.clientX; p[1] = e.clientY; if (ptr.size === 1) { yaw -= dx*.007; pitch = Sim.clamp(pitch+dy*.006, .06, 1.5); } else { const [a, b] = [...ptr.values()], d = Math.hypot(a[0]-b[0], a[1]-b[1]); if (pinch) dist = Sim.clamp(dist*pinch/d, 12, 190); pinch = d; } };
C.onpointerup = C.onpointercancel = e => { ptr.delete(e.pointerId); pinch = 0; }; C.addEventListener('wheel', e => { e.preventDefault(); dist = Sim.clamp(dist*Math.exp(e.deltaY*.001), 12, 190); }, { passive: false });
const size = () => { const r = $('stage').getBoundingClientRect(); W = r.width; H = r.height; gl.setSize(W, H, false); cam.aspect = W/H; cam.fov = W < H ? 62 : 52; cam.updateProjectionMatrix(); }; const ro = new ResizeObserver(size); ro.observe($('stage')); size();

const pins = Array.from({ length: 10 }, () => { const d = document.createElement('div'); d.className = 'pin on'; d.hidden = true; $('pins').append(d); return d; });
const tags = Array.from({ length: 5 }, () => { const d = document.createElement('div'); d.className = 'tag'; d.hidden = true; $('tags').append(d); return d; }), v3 = V(0, 0, 0);
const draw = dt => {
  pose(truck, ego, dt); for (const w of truck.userData.front) w.rotation.y = ego.steer;
  for (const c of S.cars) { let g = cars.get(c.name); if (!g) { g = make[c.kind](); cars.set(c.name, g); world.add(g); } pose(g, c, dt); g.visible = true; }
  for (const [n, g] of cars) if (!S.cars.some(c => c.name === n)) { world.remove(g); cars.delete(n); }
  for (const r of S.rocks) if (!rocks.has(r.name)) { const m = new T3.Mesh(new T3.DodecahedronGeometry(1, 0), M.rock); m.castShadow = true; m.position.set(r.x, r.y+r.h*.45, r.z); m.scale.set(r.hl*1.15, r.h*.7, r.hw*1.15); m.rotation.y = r.d; world.add(m); rocks.set(r.name, m); puff(r.x, r.y, r.z, 2); }
  for (const [n, m] of rocks) if (!S.rocks.some(r => r.name === n)) { world.remove(m); m.geometry.dispose(); rocks.delete(n); }
  // shovel swings between ore pile and truck while a truck is loading
  const busy = S.t-S.shovelT < .3 && S.shovelT > 0, ph = busy ? (S.t % 3.4)/3.4 : 0, sw = busy ? Sim.smooth(.1, .4, ph)-Sim.smooth(.6, .95, ph) : 0; house.rotation.y = Math.PI/2 - sw*Math.PI; bucket.rotation.x = .12-sw*.3; bucket.position.y = 6+sw*4.6; bucket.userData.ore.visible = ph > .05 && ph < .5;
  let ci = 0; for (const t of [ego, ...S.cars]) if (t.phase === 'dumping' && t.timer > 1.8 && t.timer < 6.6) for (let i = 0; i < 20 && ci < 40; i++) { const u = (S.t*1.3+i*.137)%1, s = Math.sin(t.a), c = Math.cos(t.a), b = -6-u*2.6, l = (Math.sin(i*7.3))*2.8; chunks.setMatrixAt(ci++, cm.makeTranslation(t.x+s*b+c*l, t.y+3.4-u*u*3.4, t.z+c*b-s*l)); if (i === 0 && Math.random() < .3) puff(t.x-s*8, t.y, t.z-c*8, 1.8); }
  while (ci < 40) chunks.setMatrixAt(ci++, cm.makeTranslation(0, -999, 0)); chunks.instanceMatrix.needsUpdate = true;
  puffC += dt; if (puffC > .16) { puffC = 0; for (const o of [ego, ...S.cars]) if (o.v > 3 && Math.random() < .3+WX.dust*.5-WX.wet && Math.hypot(o.x-ego.x, o.z-ego.z) < 120) puff(o.x-Math.sin(o.a)*o.hl, o.y, o.z-Math.cos(o.a)*o.hl, .7+WX.dust); }
  for (const p of puffs) { const u = p.userData; u.t += dt; const f = u.t/2.6; p.visible = f < 1; if (f < 1) { p.scale.setScalar((3+f*9)*u.k); p.position.y += dt*1.1; p.material.opacity = (1-f)*.75; } }
  // sensors
  const rigOn = mode === 'rig'; for (const o of lidMast) { o.userData.y0 ??= o.position.y; o.position.y = o.userData.y0+set.mh-6.2; } truck.userData.pole ||= box(truck, M.dark, .3, 1, .3, 0, 0, 5.2); { const h = set.mh-4.9, q = truck.userData.pole; q.visible = h > .2; q.scale.y = Math.max(.1, h); q.position.y = 4.8+h/2; }
  { const b = Sim.blind(); ringM.visible = set.lidar && (rigOn && sub === 0); ringM.scale.set(b.ring, 1, b.ring); } cov.forEach((g, i) => g.visible = rigOn && sub === 1 && pick === i);
  const n = Math.min(L.n-drawn, L.CAP); for (let k = L.n-n; k < L.n; k++) { const i = k%L.CAP, c = KC[L.kind[i]]; pp[i*3] = L.world[i*3]; pp[i*3+1] = L.world[i*3+1]+.06; pp[i*3+2] = L.world[i*3+2]; pc[i*3] = c.r; pc[i*3+1] = c.g; pc[i*3+2] = c.b; } if (n > 0) pg.attributes.position.needsUpdate = pg.attributes.color.needsUpdate = true; drawn = L.n; cloud.visible = set.lidar; pm.size = (mode === 'sensor' ? 2.4 : 2)*(ratio > 1.4 ? 1.35 : 1);
  beam.visible = set.lidar && !rigOn; cloud.visible = set.lidar && !(rigOn && sub === 1); beam.position.y = set.mh-.6; beam.scale.setScalar(Math.min(L.range*.6, 45)); beam.rotation.y = L.angle;
  S.sonar.forEach((u, i) => { cones[i].visible = set.sonar && (u.hit || mode === 'sensor' || (rigOn && sub === 1 && pick === 3)) && !(rigOn && sub === 1 && pick !== 3); cones[i].scale.setScalar(Math.max(.3, u.r)); cones[i].material.opacity = u.hit ? (u.obj ? .75 : .34) : rigOn ? .3 : .08; });
  const seen = [...S.tracks.values()].filter(k => S.t-k.last < 8).sort((a, b) => a.dist-b.dist); const TW = est.a-ego.a;
  boxes.forEach((b, i) => { const k = seen[i]; b.visible = !!k; if (k) { const p = Sim.pos(k.s, k.d); b.position.set(p.x, p.y+k.h/2, p.z); b.scale.set(k.hw*2+.5, k.h+.5, k.hl*2+.5); b.rotation.y = k.a; b.material = k.src === 'Sonar' ? wS : k.src === 'Radar' ? wR : wL; } });
  if (S.gpsFix && S.gpsN !== fixN) { fixN = S.gpsN; const m = fix[fixI++ % fix.length]; m.position.set(S.gpsFix.x, ego.y+1.2, S.gpsFix.z); } fix.forEach((m, i) => { m.visible = set.gps && mode !== 'sensor' && mode !== 'rig'; m.material.opacity = 1-((fixI-1-i+fix.length*2)%fix.length)/fix.length; });
  { const a = path.geometry.attributes.position; for (let i = 0; i < 26; i++) { const g = 7+i*1.6, d = S.plan.d+(est.d-S.plan.d)*Math.exp(-g/12), p = Sim.pos(est.s+g, d); a.setXYZ(i, p.x, p.y+.35, p.z); } a.needsUpdate = true; path.visible = ego.v >= 0 && !/ing$/.test(ego.phase); }
  // camera
  const hd = mode === 'above' ? Math.PI : ego.a, A = hd+Math.PI+yaw, cp = Math.cos(pitch), d = dist*(W < H ? 1.12 : 1), rig = mode === 'rig' && sub === 1, sp = SENSORS[pick].at[0], t = rig ? truck.localToWorld(V(sp[1]*.5, pick ? sp[2]+.6 : set.mh, sp[0]*.6)) : V(ego.x, ego.y+3, ego.z), e = V(t.x+Math.sin(A)*cp*d, t.y+Math.sin(pitch)*d, t.z+Math.cos(A)*cp*d); e.y = Math.max(e.y, Sim.ground(e.x, e.z)+3);
  const kf = first ? 1 : 1-Math.exp(-dt*(ptr.size ? 14 : 4)); first = false; eye.lerp(e, kf); look.lerp(t, Math.min(1, kf*2.2)); cam.position.copy(eye); cam.lookAt(look); sky.position.copy(eye);
  sun.position.set(ego.x+70, ego.y+95, ego.z+45); sun.target.position.set(ego.x, ego.y, ego.z);
  scene.fog.near = Sim.lerp(Sim.lerp(190, 20, WX.dust), 4, WX.fog)*(1-.5*WX.rain); scene.fog.far = Sim.lerp(Sim.lerp(680, 170, WX.dust), 105, WX.fog)*(1-.4*WX.rain); const grey = Math.min(1, WX.rain+WX.fog*1.2); scene.fog.color.copy(mode === 'sensor' ? NIGHT : wxC.copy(DAY).lerp(GREY, grey));
  sky.material.uniforms.g.value = grey; sun.intensity = 2.6*(1-.75*grey); hemi.intensity = 1.7-.35*grey; roadM.color.setScalar(1-.42*WX.wet).lerp(MUD, WX.mud*.45);
  rain.visible = WX.rain > .05 && mode !== 'sensor'; if (rain.visible) { rain.position.set(eye.x, eye.y, eye.z); rain.material.opacity = .42*WX.rain; const a = rain.geometry.attributes.position; for (let i = 0; i < RN; i++) { let y = a.getY(i*2)-dt*34; if (y < -16) y += 32; a.setY(i*2, y); a.setY(i*2+1, y+1.1); } a.needsUpdate = true; }
  gl.render(scene, cam);
  { let n = 0; if (rigOn && sub === 1) SENSORS[pick].at.forEach(([f, l, z]) => { v3.copy(truck.localToWorld(V(l, pick ? z : set.mh, f))).project(cam); const p = pins[n++]; p.hidden = v3.z > 1; p.style.background = SENSORS[pick].c; p.style.transform = `translate(${(v3.x+1)/2*W}px,${(1-v3.y)/2*H}px)`; }); for (; n < pins.length; n++) pins[n].hidden = true; }
  tags.forEach((g, i) => { const k = seen[i]; let on = !!k; if (k) { const p = Sim.pos(k.s, k.d); v3.set(p.x, p.y+k.h+1.5, p.z).project(cam); const x = (v3.x+1)/2*W, y = (1-v3.y)/2*H; on = v3.z < 1 && x > 45 && x < W-45 && y > 74 && y < H-66; if (on) { g.textContent = `${k.name}, ${k.dist.toFixed(0)} m`; g.className = 'tag'+(k.src === 'Sonar' ? ' sonar' : ''); g.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`; } } g.hidden = !on; });
};

// ---------- control room ----------
const ctx = c => { const w = c.clientWidth, h = +c.dataset.h || (c.dataset.h = c.height), r = Math.min(devicePixelRatio||1, 2); if (c.width !== Math.round(w*r)) { c.width = Math.round(w*r); c.height = h*r; c.style.height = h+'px'; } const x = c.getContext('2d'); x.setTransform(r, 0, 0, r, 0, 0); x.clearRect(0, 0, w, h); return [x, w, +h]; };
const FN = '13px Barlow, sans-serif', put = (i, t) => { const e = $(i); if (e.textContent !== t) e.textContent = t; };
const body = (x, cx, cy, k) => { x.fillStyle = '#ffc52e'; x.fillRect(cx-3.75*k, cy-6.5*k, 7.5*k, 13*k); };
const monitor = () => {
  put('kG', set.gps ? S.gpsErr.toFixed(1)+' m' : 'off'); put('kE', S.estErr.toFixed(2)+' m'); put('kT', S.tonnes.toLocaleString('en')+' t'); put('kC', `ore moved, ${S.contacts} contact${S.contacts === 1 ? '' : 's'}`); put('lr', L.range.toFixed(0));
  { const [x, w, h] = ctx($('cL')), k = h*.46/45, cx = w/2, cy = h*.62; x.strokeStyle = '#4a2a22'; for (const r of [15, 30, 45, 60]) { x.beginPath(); x.arc(cx, cy, r*k, 0, 7); x.stroke(); }
    if (set.lidar) { const n = Math.min(L.n, L.PER), col = ['', '#236d73', '#8fb4ff', '#ffe14d', '#8d776d', '#3fe3e6']; for (let q = L.n-n; q < L.n; q++) { const i = q%L.CAP, t = L.kind[i]; if (!t || (t === 1 && q%2)) continue; x.fillStyle = col[t]; const s = t === 3 ? 2.4 : 1.5; x.fillRect(cx-L.local[i*2+1]*k, cy-L.local[i*2]*k, s, s); } x.strokeStyle = '#3fe3e6'; x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx-Math.sin(L.angle)*200, cy-Math.cos(L.angle)*200); x.stroke(); }
    else { x.fillStyle = '#ffb3a1'; x.font = FN; x.textAlign = 'center'; x.fillText('LiDAR is off', cx, 24); } body(x, cx, cy, k); }
  { const [x, w, h] = ctx($('cS')), k = h/29, cx = w/2, cy = h/2; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '600 13px Barlow, sans-serif'; if (set.sonar) for (const u of S.sonar) { const px = cx-u.l*k, py = cy-u.f*k, a = -Math.PI/2-u.b; x.beginPath(); x.moveTo(px, py); x.arc(px, py, u.r*k, a-.28, a+.28); x.closePath(); x.fillStyle = u.hit ? (u.obj ? '#ffffff' : '#d9b3ff') : '#3d2540'; x.fill(); }
    body(x, cx, cy, k); if (set.sonar) { const f = S.sonar; x.fillStyle = '#fff4ec'; const lab = (a, X, Y) => { const h = f.slice(...a).filter(u => u.hit); if (h.length) x.fillText(Math.min(...h.map(u => u.r)).toFixed(1), X, Y); }; lab([0,3], cx, 10); lab([3,5], 16, cy); lab([5,7], w-16, cy); lab([7,10], cx, h-9); } else { x.fillStyle = '#ffb3a1'; x.fillText('Sonar is off', cx, 24); } }
  const cl = S.sonar.filter(u => u.hit).sort((a, b) => a.r-b.r)[0]; put('capL', !set.lidar ? 'No laser returns.' : `${[...S.tracks.values()].filter(k => S.t-k.last < 1).length} objects tracked, ${S.posts||0} posts in sight`); put('capS', !set.sonar ? 'No echoes.' : cl ? `Closest: ${cl.r.toFixed(1)} m, ${cl.name.toLowerCase()}` : 'Nothing within 6 m');
  { const [x, w, h] = ctx($('cE')), y0 = h-8, top = Math.max(4, ...S.hist.map(p => Math.max(p.g||0, p.e)))*1.12, X = t => w-(S.t-t)/40*w, Y = v => y0-v/top*(y0-6); x.font = FN; x.textBaseline = 'alphabetic'; x.textAlign = 'left'; const st = top > 12 ? 5 : top > 6 ? 3 : 2; for (let v = st; v < top; v += st) { x.strokeStyle = '#4a2a22'; x.beginPath(); x.moveTo(0, Y(v)); x.lineTo(w, Y(v)); x.stroke(); x.fillStyle = '#e2b9a6'; x.fillText(v+' m', 6, Y(v)-3); }
    for (const [key, c] of [['g', '#ff7fb0'], ['e', '#ffc52e']]) { x.strokeStyle = c; x.lineWidth = key === 'e' ? 3 : 1.6; x.beginPath(); let up = true; for (const p of S.hist) { if (p[key] == null) { up = true; continue; } x[up ? 'moveTo' : 'lineTo'](X(p.t), Y(p[key])); up = false; } x.stroke(); } x.lineWidth = 1; }
  put('mode', `${S.mode}, limit ${(S.vmax*3.6).toFixed(0)} km/h`);
};
let logKey = ''; const logs = () => { const k = S.log.length+'|'+(S.log[0]?.t||0); if (k === logKey) return; logKey = k; $('log').replaceChildren(...S.log.slice(0, 14).map(l => { const li = document.createElement('li'), t = document.createElement('time'), s = document.createElement('span'); t.textContent = `${Math.floor(l.t/60)}:${String(Math.floor(l.t%60)).padStart(2, '0')}`; s.textContent = l.m; if (l.k === 'stop') s.className = 'stop'; li.append(t, s); return li; })); };
const explain = () => { const r = S.lidarNear || (S.berm && S.berm[0]) || 10, u = S.sonar.filter(q => q.hit).sort((a, b) => a.r-b.r)[0];
  put('fL', set.lidar ? `Now: ${(r*2/.299792458).toFixed(0)} billionths of a second = ${r.toFixed(1)} m` : 'Now: switched off'); put('fS', !set.sonar ? 'Now: switched off' : u ? `Now: ${(u.r*2/343*1000).toFixed(0)} thousandths of a second = ${u.r.toFixed(1)} m` : 'Now: no echo within 6 m');
  put('n1', `Now: GPS is ${set.gps ? S.gpsErr.toFixed(1)+' m out' : 'off'}, the truck is ${S.estErr.toFixed(2)} m out`); const t = [...S.tracks.values()].filter(k => S.t-k.last < 1).sort((a, b) => a.dist-b.dist)[0]; put('n2', t ? `Now: ${t.name} at ${t.dist.toFixed(0)} m, moving ${(Math.hypot(t.vs, t.vd)*3.6).toFixed(0)} km/h` : 'Now: nothing nearby'); put('n3', 'Now: '+S.plan.why); put('n4', `Now: ${(ego.v*3.6).toFixed(0)} km/h, wheels at ${(Math.abs(ego.steer)*57.3).toFixed(0)}° ${ego.steer > .02 ? 'left' : ego.steer < -.02 ? 'right' : ''}`.trim()); put('n5', 'Now: '+S.mode); };
let tab = 0; [0, 1, 2, 3].forEach(i => $('t'+i).onclick = () => { if (i === 3 && mode !== 'rig') { view('rig'); if (sub === 1) aim(); } if (i !== 3 && mode === 'rig') view('chase'); tab = i; [0, 1, 2, 3].forEach(j => { $('t'+j).setAttribute('aria-selected', i === j); $('p'+j).hidden = i !== j; }); });
const sync = () => { for (const [id, k] of [['sLidar','lidar'],['sSonar','sonar'],['sGps','gps']]) { $(id).setAttribute('aria-pressed', set[k]); $(id).querySelector('small').textContent = set[k] ? 'on' : 'off'; }
  $('rN').value = set.noise; $('rT').value = set.traffic; $('rD').value = Math.round(set.dust*100); put('oN', set.noise ? `about ${set.noise} m` : 'none'); put('oT', String(set.traffic)); put('oD', set.weather === 'dry' ? Math.round(set.dust*100)+'%' : 'set by weather'); $('rD').parentElement.style.opacity = set.weather === 'dry' ? 1 : .6;
  document.querySelectorAll('[data-w]').forEach(b => b.setAttribute('aria-pressed', b.dataset.w === set.weather)); put('wxt', { auto: 'Dry, dusty, rain, mud, then fog, about 4 minutes for a full cycle.', dry: 'Set the dust level with the slider below.', rain: 'Shorter LiDAR range and a wet road.', mud: 'Low grip and dirty LiDAR windows. The washer runs by itself.', fog: 'LiDAR range drops hard. Radar still sees vehicles.' }[set.weather]);
  put('tip', !set.lidar && !set.sonar ? 'Blind. The truck stops and waits.' : !set.lidar ? 'Creeping on sonar. It can only see 6 m, so it crawls. Other trucks may brush past closely.' : !set.sonar ? 'No close-range backup, so it slows down. The corner LiDARs still watch the ring around the truck.' : !set.gps ? 'No GPS. It holds its place from the berms and reflector posts.' : 'All sensors healthy. Try switching LiDAR off.'); };
for (const [id, k] of [['sLidar','lidar'],['sSonar','sonar'],['sGps','gps']]) $(id).onclick = () => { set[k] = !set[k]; if (k === 'lidar') pp.fill(-999); sync(); };
$('rN').oninput = e => { set.noise = +e.target.value; sync(); }; $('rT').oninput = e => { set.traffic = +e.target.value; sync(); }; $('rD').oninput = e => { set.dust = e.target.value/100; set.weather = 'dry'; sync(); }; document.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { set.weather = b.dataset.w; sync(); });
$('rock').onclick = () => { const b = $('rock'), ok = Sim.dropRock(48) || Sim.dropRock(75); b.textContent = ok ? 'Rock dropped' : 'No room, try again'; setTimeout(() => b.textContent = 'Drop a rock ahead', 1300); };
// ---------- sensor engineering tab ----------
const esc = s => s, aim = () => { [yaw, pitch, dist] = SENSORS[pick].cam; };
$('chips').replaceChildren(...SENSORS.map((s, i) => { const b = document.createElement('button'); b.innerHTML = `<i style="background:${s.c}"></i>${s.name}`; b.onclick = () => { pick = i; view('rig'); aim(); device(); b.scrollIntoView({ block: 'nearest', inline: 'center' }); }; return b; }));
const device = () => { const s = SENSORS[pick], co = v => (v > 0 ? '+' : '')+v.toFixed(1).replace('-', '−'), pos = (pick ? s.at : [[5.4, 0, set.mh]]).map(p => `${co(p[0])}, ${co(p[1])}, ${co(p[2])}`); [...$('chips').children].forEach((b, i) => b.setAttribute('aria-pressed', i === pick)); $('card').style.background = s.c;
  $('card').innerHTML = `<h2>${s.name}</h2><p>${s.job}</p><p style="margin:0;font-weight:600">${s.id}. Quantity ${s.qty}.</p>`;
  $('spec').innerHTML = [['What to buy', s.type], ['Where: X forward, Y left, Z up, in metres', pos.join('<br>')], ['Why there', s.why], ['Signal', s.io], ['Power', s.pwr], ['Dust and water', s.env], ['Calibrate', s.cal], ['How you know it failed', s.fault], ['What the truck does', s.act]].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join(''); };
$('flow').innerHTML = WIRING.map(([a, b, c]) => `<li style="--c:${c}"><b>${a}</b>${b}</li>`).join(''); $('com').innerHTML = COMMISSION.map(([a, b], i) => `<li><b>${i+1}. ${a}</b>${b}</li>`).join('');
[...$('seg').children].forEach((b, i) => b.onclick = () => { sub = i; [...$('seg').children].forEach((c, j) => { c.setAttribute('aria-pressed', i === j); $('s'+j).hidden = i !== j; }); view('rig'); if (i === 1) aim(); $('p3').scrollTop = 0; refresh(); });
const mA = u => !set.sonar ? 0 : 4+16*(u.r-Sim.SONAR_DEAD)/(Sim.SONAR_RANGE-Sim.SONAR_DEAD);
const TAGS = [ // tag, unit, meaning and limit, value, alarm test
  ['LID01.RETURN_PCT', '%', 'Beams that came back. Below 50: dirty window or heavy dust', () => set.lidar ? (S.returns||0)*100 : 0, v => v < 50, 0],
  ['LID01.RANGE_M', 'm', 'Usable range now. Must stay above stopping distance', () => set.lidar ? L.range : 0, v => v < stopD(ego.v), 0],
  ['LID01.HIDDEN_M', 'm', 'Ground hidden ahead of bumper. Alarm if corner units are off', () => Sim.blind().ground, () => !set.corner && !set.sonar, 1],
  ['LID02_05.HEALTHY', 'of 4', 'Corner LiDARs online', () => set.corner && set.lidar ? 4 : 0, v => v < 4, 0],
  ['RAD.TARGETS', '', 'Vehicles seen by front and rear radar. Alarm if offline', () => set.radar ? S.radar||0 : 0, () => !set.radar, 0],
  ['SON02.CURRENT', 'mA', 'Front centre sonar. Under 3.6 or over 21: device fault', () => mA(S.sonar[1]), v => v < 3.6 || v > 21, 1],
  ['SON.CLOSEST_M', 'm', 'Shortest of 10 units. Under 1.0: stop', () => set.sonar ? Math.min(...S.sonar.map(u => u.r)) : 0, v => v < 1, 2],
  ['GNS01.JUMP_M', 'm', 'GPS against fused position. Over 10: GPS set aside', () => S.gpsFix ? Math.hypot(S.gpsFix.x-est.x, S.gpsFix.z-est.z) : 0, v => v > 10 || !set.gps, 1],
  ['NAV.SIGMA_M', 'm', 'Position uncertainty. Over 2.6: slow. Over 5: stop', () => S.sigma, v => v > 2.6, 2],
  ['IMU01.YAW_RATE', '°/s', 'Turn rate. Compare with steering', () => (ego.w||0)*57.3, v => Math.abs(v) > 20, 1],
  ['ENC.SPEED', 'km/h', 'Wheel speed', () => ego.v*3.6, v => v > 45, 1],
  ['STR01.ANGLE', '°', 'Steering, left is positive', () => ego.steer*57.3, v => Math.abs(v) > 35, 1],
  ['RD.GRIP_EST', '', 'Friction estimated from wheel slip. Under 0.35: low grip', () => S.grip, v => v < .35, 2],
  ['BRK.AVAILABLE', 'm/s²', 'Braking left after grip and slope. Under 1.2: slow down', () => S.canBrake||0, v => v < 1.2, 2],
  ['LID01.WINDOW_DIRT', '%', 'Estimated window dirt. Washer starts at 55', () => WX.dirt*100, v => v > 55, 0],
  ['PAY.TOTAL_T', 't', 'Sum of four struts. Over 240: overload', () => ego.load*220, v => v > 240, 0],
  ['BED01.ANGLE', '°', 'Tray angle. Above 2 while moving: stop', () => (ego.bed||0)*48.7, v => v > 2 && Math.abs(ego.v) > .5, 0],
  ['DRV.SPEED_LIMIT', 'km/h', 'Limit set by sensor health', () => S.plan.why.startsWith('Safe stop') ? 0 : (S.vmax||0)*3.6, v => v < 15, 0]];
$('tagl').innerHTML = TAGS.map(([n, , d], i) => `<div class="t" id="g${i}"><code>HT01.${n}</code><b></b><span>${d}</span></div>`).join('');
$('copy').onclick = async () => { const b = $('copy'), csv = 'Tag,Unit,Description\n'+TAGS.map(([n, u, d]) => `HT01.${n},${u},"${d}"`).join('\n'); try { await navigator.clipboard.writeText(csv); b.textContent = 'Copied, paste into Excel'; } catch { b.textContent = 'Copying is blocked here'; } setTimeout(() => b.textContent = 'Copy tag list', 1800); };
const stopD = v => v*.5+v*v/5.2, minus = s => s.replace('-', '−');
const engineer = () => { const b = Sim.blind();
  if (sub === 0) { put('bG', b.ground.toFixed(1)+' m'); put('bR', b.rock.toFixed(1)+' m'); const need = stopD(11.1), far = Math.min(b.dark, set.lidar ? L.range/Math.min(140, b.dark)*b.dark : 0); put('bS', need.toFixed(0)+' m'); put('oH', set.mh.toFixed(1)+' m'); put('oA', set.tilt+'°'); put('bC', 'Corner LiDARs: '+(set.corner ? 'on' : 'off')); put('bRd', 'Radar: '+(set.radar ? 'on' : 'off')); $('bC').setAttribute('aria-pressed', set.corner); $('bRd').setAttribute('aria-pressed', set.radar); document.querySelectorAll('[data-t]').forEach(q => { const on = q.dataset.t === set.type; q.setAttribute('aria-pressed', on); q.style.background = on ? 'var(--lidar)' : ''; });
    const bad = !set.lidar ? 'LiDAR is off. Turn it on in Controls.' : far < need*1.3 ? `Not enough range for 40 km/h: ${far.toFixed(0)} m seen, ${(need*1.3).toFixed(0)} m wanted with 30% margin. The truck slows down.` : !set.corner ? `A 1.2 m rock closer than ${b.rock.toFixed(0)} m is hidden from the main LiDAR. Only sonar covers the last 6 m.` : ''; put('vd', bad || `Good fit. It sees ${far.toFixed(0)} m, and the corner units cover the hidden ring.`); $('vd').className = 'vd '+(bad ? 'bad' : 'ok');
    const [x, w, h] = ctx($('cB')), span = 62, k = w/span, gy = h-18, X = f => (f+14)*k, Y = z => gy-z*k, lx = X(5.4), ly = Y(set.mh), lo = b.low*Math.PI/180, up = Math.max(-.6, (Sim.LIDARS[set.type].half-set.tilt)*Math.PI/180), R = 80*k; x.fillStyle = '#3fe3e633'; x.beginPath(); x.moveTo(lx, ly); const gx = X(5.4+b.ring); if (gx < w*3) x.lineTo(gx, gy); else x.lineTo(lx+R*Math.cos(lo), ly+R*Math.sin(lo)); x.lineTo(lx+R*3, gy); x.lineTo(lx+R*3, ly-Math.tan(up)*R*3); x.closePath(); x.fill(); x.fillStyle = '#7a3322'; x.fillRect(0, gy, w, h-gy); x.fillStyle = '#ff5a48'; const hx = X(6.5), hw2 = Math.max(0, b.ground*k); x.fillRect(hx, gy, Math.min(hw2, w-hx), 5);
    x.fillStyle = '#ffc52e'; x.fillRect(X(-6.3), Y(5.2), 8.6*k, 3*k); x.fillRect(X(3), Y(4.8), 3.5*k, 2.8*k); x.fillStyle = '#0c0504'; for (const f of [3.8, -2.9]) { x.beginPath(); x.arc(X(f), Y(1.75), 1.75*k, 0, 7); x.fill(); } x.strokeStyle = '#fff4ec'; x.lineWidth = 2; x.beginPath(); x.moveTo(lx, Y(4.8)); x.lineTo(lx, ly); x.stroke(); x.lineWidth = 1; x.fillStyle = '#3fe3e6'; x.fillRect(lx-4, ly-4, 8, 8);
    const rx = 6.5+b.rock+.8; if (rx < 46) { x.fillStyle = '#d98a66'; x.beginPath(); x.arc(X(rx), Y(.6), Math.max(3, .6*k), 0, 7); x.fill(); } x.font = FN; x.fillStyle = '#ff9f90'; x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.fillText('hidden ground', hx+4, h-3); }
  if (sub === 2) { const u = S.sonar[1]; put('ma', !set.sonar ? '0.0 mA: device fault' : u.hit ? `${mA(u).toFixed(1)} mA = ${u.r.toFixed(2)} m` : '20.0 mA = clear to 6 m'); }
  if (sub === 3) TAGS.forEach(([, u, , f, al, dp], i) => { const v = f(), g = $('g'+i), b2 = g.children[1], s = minus((Math.abs(v) < .5*10**-dp ? 0 : v).toFixed(dp))+(u ? ' '+u : ''); if (b2.textContent !== s) b2.textContent = s; g.classList.toggle('al', al(v)); }); };
$('rH').value = set.mh; $('rH').oninput = e => { set.mh = +e.target.value; engineer(); }; $('rA').oninput = e => { set.tilt = +e.target.value; engineer(); }; document.querySelectorAll('[data-t]').forEach(q => q.onclick = () => { set.type = q.dataset.t; sync(); engineer(); }); $('bC').onclick = () => { set.corner = !set.corner; engineer(); }; $('bRd').onclick = () => { set.radar = !set.radar; engineer(); };
let speed = 1, paused = matchMedia('(prefers-reduced-motion:reduce)').matches; $('fast').onclick = () => { speed = speed === 1 ? 3 : 1; $('fast').setAttribute('aria-pressed', speed === 3); };
const playB = () => $('play').textContent = paused ? 'Play' : 'Pause'; $('play').onclick = () => { paused = !paused; playB(); }; playB();
$('reset').onclick = () => { Sim.reset(); first = true; fix.forEach(m => m.position.y = -999); };

// ---------- loop ----------
let last = 0, accu = 0, ui = 0, slow = 0, cnt = 0; const frame = (dt, steps) => { for (let i = 0; i < steps; i++) Sim.step(1/30); draw(dt); };
const gripW = g => g > .5 ? 'good' : g > .35 ? 'reduced' : 'low';
const refresh = () => { put('why', S.plan.why); put('wx', `${WX.name}, grip ${gripW(S.grip)}${WX.washing > 0 ? ', washing LiDAR' : ''}`); put('kmh', String(Math.round(Math.abs(ego.v)*3.6))); if (tab === 0) { monitor(); logs(); } if (tab === 2) explain(); if (tab === 3) engineer(); };
const loop = now => { requestAnimationFrame(loop); if (document.hidden) { last = now; return; } const real = (now-last)/1000; last = now; const dt = Math.min(.1, real);
  if (!paused) accu += dt*speed; const n = Math.min(10, Math.floor(accu*30)); accu = Math.min(accu-n/30, .1); frame(paused ? 0 : dt*speed, n);
  if (now-ui > 120) { ui = now; refresh(); }
  // weak phone: lower the resolution first, then drop shadows
  if (real < .5) { slow += real; if (++cnt === 60) { if (slow/60 > .034) { if (ratio > 1) { ratio = Math.max(1, ratio-.5); gl.setPixelRatio(ratio); size(); } else if (sun.castShadow) sun.castShadow = false; } slow = cnt = 0; } } };
const boot = d => { if (d && d.set) Object.assign(set, d.set); $('rH').value = set.mh; $('rA').value = set.tilt; device(); sync(); view('chase'); for (let i = 0; i < 90; i++) Sim.step(1/30); $('load').remove(); refresh(); if (location.hash !== '#still') requestAnimationFrame(t => { last = t; loop(t); }); else window.Still = { frame, refresh, view, cam: (y, p, d) => { yaw = y; pitch = p; dist = d; first = true; } }; };
const hot = window.claude && window.claude.hot; if (hot && hot.snapshot) hot.snapshot(() => ({ set: { ...set } })); hot && hot.ready ? hot.ready(boot) : boot(hot && hot.data);
}
