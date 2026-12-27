// Ground and sky materials, time of day, geometry merging and the decorative mine site.
// Scenery is for looks only: the sensors in sim.js see the ground, berms, posts, machines, rocks, shovel and crusher.
const Scenery = (T3, Sim) => {
  // ---------- one small tiling noise texture, shared by ground, road, clouds and water ----------
  const SZ = 256, lattice = (n, seed) => { const r = Float32Array.from({ length: n*n }, (_, i) => { const s = Math.sin(i*127.1 + seed*311.7)*43758.5453; return s - Math.floor(s); }), e = t => t*t*(3-2*t); return (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = e(x-i), v = e(y-j), q = (a, b) => r[((b%n)+n)%n*n + ((a%n)+n)%n]; return (q(i,j)*(1-u)+q(i+1,j)*u)*(1-v) + (q(i,j+1)*(1-u)+q(i+1,j+1)*u)*v; }; };
  const layers = [4, 8, 16, 32, 64, 128].map((n, k) => [n, lattice(n, k+1)]), px = new Uint8Array(SZ*SZ*4);
  for (let y = 0; y < SZ; y++) for (let x = 0; x < SZ; x++) { const f = (a, b) => { let s = 0, w = 0; for (let k = a; k < b; k++) { const g = Math.pow(.55, k-a); s += layers[k][1](x/SZ*layers[k][0], y/SZ*layers[k][0])*g; w += g; } return s/w; }; const i = (y*SZ+x)*4; px[i] = 255*Sim.clamp((f(0, 5)-.5)*1.7+.5, 0, 1); px[i+1] = 255*Sim.clamp((f(3, 6)-.5)*1.5+.5, 0, 1); px[i+2] = 255*Sim.clamp((f(1, 4)-.5)*1.8+.5, 0, 1); px[i+3] = 255; }
  const nT = new T3.DataTexture(px, SZ, SZ); nT.wrapS = nT.wrapT = T3.RepeatWrapping; nT.minFilter = T3.LinearMipmapLinearFilter; nT.magFilter = T3.LinearFilter; nT.generateMipmaps = true; nT.anisotropy = 4; nT.needsUpdate = true;
  const U = { nT: { value: nT }, wet: { value: 0 }, mud: { value: 0 }, skyC: { value: new T3.Color('#a9c4cc') }, time: { value: 0 } };
  const v3 = h => { const c = new T3.Color(h); return `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`; };

  // ---------- ground materials: colour and bumps are calculated per pixel ----------
  const inject = (m, attr, colour, bump, end) => { m.onBeforeCompile = s => { Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP;varying vec3 vWN;${attr ? 'attribute vec2 rd;varying vec2 vRd;' : ''}`).replace('#include <project_vertex>', `#include <project_vertex>\nvWP=(modelMatrix*vec4(transformed,1.)).xyz;vWN=normalize(mat3(modelMatrix)*normal);${attr ? 'vRd=rd;' : ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D nT;uniform float wet;uniform float mud;uniform float time;uniform vec3 skyC;varying vec3 vWP;varying vec3 vWN;${attr ? 'varying vec2 vRd;' : ''}\nfloat h1(float k){return fract(sin(k*12.9898)*43758.5453);}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${colour}`).replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${bump}`).replace('#include <opaque_fragment>', `${end}\n#include <opaque_fragment>`); }; return m; };
  const terrainM = inject(new T3.MeshLambertMaterial(), false, `
    vec3 n1=texture2D(nT,vWP.xz*.013).rgb,n2=texture2D(nT,vWP.xz*.11).rgb,n3=texture2D(nT,vWP.xz*.47).rgb;
    vec2 wu=abs(vWN.x)>abs(vWN.z)?vWP.zy:vWP.xy;vec3 w1=texture2D(nT,wu*vec2(.09,.22)).rgb,w2=texture2D(nT,wu*vec2(.31,.05)).rgb;
    float steep=smoothstep(.95,.78,vWN.y),bd=vWP.y*.55+n1.r*1.8+w1.r*.7,k=floor(bd),h=mix(h1(k-1.),h1(k),smoothstep(0.,.22,fract(bd)));
    vec3 rock=mix(mix(${v3('#5f2318')},${v3('#a24327')},smoothstep(0.,.45,h)),mix(${v3('#c46a3c')},${v3('#dba36e')},smoothstep(.8,1.,h)),smoothstep(.5,.85,h));
    rock*=(.78+.36*w1.g)*(.84+.3*w2.r);
    vec3 flr=mix(${v3('#b5613a')},${v3('#d1905f')},n1.r)*(.68+.3*n2.g+.22*n3.r);
    float scrub=smoothstep(30.,35.,vWP.y)*smoothstep(.42,.72,n1.b+n2.r*.25-.1);flr=mix(flr,mix(${v3('#8f7a3f')},${v3('#5f6330')},n2.b)*(.6+.6*n3.g),scrub*.8);
    vec3 c=mix(flr,rock,steep);c=mix(vec3(dot(c,vec3(.3,.5,.2))),c,.76);diffuseColor.rgb=c*mix(1.,.62,wet);`,
    `{vec3 b=mix(vec3(n2.r-.5,0.,n2.g-.5)*.5+vec3(n3.g-.5,0.,n3.b-.5)*.35,vec3(w1.g-.5,w1.b-.5,w2.g-.5)*.8,steep);normal=normalize(normal+(viewMatrix*vec4(b,0.)).xyz);}`, '');
  const roadM = inject(new T3.MeshLambertMaterial({ side: T3.DoubleSide }), true, `
    vec3 n1=texture2D(nT,vWP.xz*.03).rgb,n2=texture2D(nT,vWP.xz*.16).rgb,n3=texture2D(nT,vWP.xz*.6).rgb;float D=abs(vRd.x),x=abs(abs(D-6.5)-2.45);
    float tr=smoothstep(1.25,.45,x+(n2.r-.5)*.5)*(.55+.45*n1.g),bank=smoothstep(13.4,14.6,D);
    float fine=1./(1.+20.*fwidth(vRd.y)),lug=tr*fine*(.5+.5*sin(vRd.y*7.+sign(vRd.x)*x*3.));
    vec3 c=mix(${v3('#c98755')},${v3('#dba573')},n1.r)*(.74+.26*n2.g+.16*n3.r);c=mix(c,${v3('#8f4f30')}*(.8+.4*n2.b),tr*.55);c*=1.-.16*lug;
    c=mix(c,mix(${v3('#83391f')},${v3('#b96a40')},n2.r)*(.55+.4*n3.g+.4*n2.b),bank);
    c=mix(c,${v3('#5a2d1c')}*(.75+.5*n2.g),mud*(1.-bank)*.62);
    float pud=(1.-smoothstep(12.2,13.4,D))*smoothstep(.0,.07,wet*(n1.b*.75+n2.r*.25+tr*.10+mud*.04)-.665);
    c=mix(vec3(dot(c,vec3(.3,.5,.2))),c,.8);diffuseColor.rgb=c*mix(1.,.56,wet)*mix(1.,.45,pud);`,
    `{vec3 b=vec3(n2.r-.5,0.,n2.g-.5)*(.35+bank*1.)+vec3(n3.g-.5,0.,n3.b-.5)*(.3+bank*.8);normal=normalize(normal+(viewMatrix*vec4(b*(1.-pud),0.)).xyz);}`,
    `{vec3 vd=normalize(cameraPosition-vWP);float fr=pow(1.-clamp(vd.y,0.,1.),3.);outgoingLight=mix(outgoingLight,skyC*(.9+.2*n2.r),clamp(pud*(.16+.72*fr)+wet*(1.-pud)*fr*.16*(1.-bank),0.,.9));}`);
  const waterM = inject(new T3.MeshLambertMaterial({ color: '#2f6b66', transparent: true, opacity: .93 }), false, 'vec3 r1=texture2D(nT,vWP.xz*.05+time*.004).rgb,r2=texture2D(nT,vWP.xz*.13-time*.006).rgb;diffuseColor.rgb*=.8+.4*r1.r;', '', '{vec3 vd=normalize(cameraPosition-vWP);float fr=pow(1.-clamp(vd.y+(r2.g-.5)*.18,0.,1.),2.2);outgoingLight=mix(outgoingLight,skyC,.12+.78*fr);}');

  const oreM = inject(new T3.MeshLambertMaterial({ color: '#7d3826' }), false, 'vec3 n2=texture2D(nT,vWP.xz*.12+vWP.y*.07).rgb,n3=texture2D(nT,vWP.xz*.55+vWP.y*.3).rgb;diffuseColor.rgb*=(.62+.5*n2.g+.35*n3.r)*mix(1.,.6,wet);', '{vec3 b=vec3(n2.r-.5,n3.g-.5,n2.g-.5)*1.3;normal=normalize(normal+(viewMatrix*vec4(b,0.)).xyz);}', '');

  // ---------- sky ----------
  const KU = { nT: U.nT, time: U.time, g: { value: 0 }, star: { value: 0 }, top: { value: new T3.Vector3() }, mid: { value: new T3.Vector3() }, low: { value: new T3.Vector3() }, sunD: { value: new T3.Vector3(0, 1, 0) }, sunC: { value: new T3.Vector3() } };
  const sky = new T3.Mesh(new T3.SphereGeometry(1100, 32, 20), new T3.ShaderMaterial({ side: T3.BackSide, depthWrite: false, fog: false, toneMapped: false, uniforms: KU, vertexShader: 'varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform sampler2D nT;uniform float g,star,time;uniform vec3 top,mid,low,sunD,sunC;varying vec3 vD;
    float hh(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453);}
    void main(){vec3 d=normalize(vD);float h=d.y;vec3 c=mix(low,mid,smoothstep(-.02,.2,h));c=mix(c,top,smoothstep(.12,.75,h));
      float s=max(dot(d,sunD),0.);c+=sunC*(pow(s,6.)*.22+pow(s,60.)*.35+smoothstep(.9994,.9998,s)*(1.-g));
      vec2 q=d.xz/(max(h,0.)+.16)*.075;float n=texture2D(nT,q+time*.0006).r*.6+texture2D(nT,q*2.7+time*.001).b*.4,cl=smoothstep(.5-.34*g,.8-.2*g,n)*smoothstep(.02,.16,h);
      vec3 lit=mix(mid*1.12+sunC*.12,low*.9,smoothstep(.6,.95,n)*.5);c=mix(c,lit,cl*.8);
      if(star>.01){vec3 p=floor(d*170.);c+=vec3(.9,.95,1.)*step(.9972,hh(p))*hh(p+3.)*star*(1.-cl)*smoothstep(.03,.2,h);}
      c=mix(c,vec3(dot(c,vec3(.33)))*1.02,g*.85);gl_FragColor=vec4(c,1.);}` }));

  // ---------- time of day ----------
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i+2), 16)/255);
  const mk = o => ({ ...o, top: rgb(o.top), mid: rgb(o.mid), low: rgb(o.low), sunC: rgb(o.sunC), lc: new T3.Color(o.light), hs: new T3.Color(o.hs), hg: new T3.Color(o.hg), dir: new T3.Vector3(...o.dir).normalize() });
  const TOD = {
    day: mk({ top: '#3f86ad', mid: '#a9cdd3', low: '#e6c6a8', sunC: '#fff0d0', light: '#fff0da', sun: 3.3, hs: '#d6e6ee', hg: '#a06a4e', hemi: 2.1, dir: [.62, .72, .4], lamp: .15, star: 0, exp: 1 }),
    dusk: mk({ top: '#33426f', mid: '#d98b6a', low: '#f7b267', sunC: '#ffc27a', light: '#ff9c56', sun: 3.6, hs: '#b7a3c4', hg: '#8a5240', hemi: 1.9, dir: [.86, .2, .36], lamp: .8, star: .12, exp: 1.05 }),
    night: mk({ top: '#070d1f', mid: '#13203a', low: '#2a3450', sunC: '#26304a', light: '#8fa9e0', sun: 1.5, hs: '#7f97cf', hg: '#4a3c52', hemi: 1.7, dir: [-.45, .7, -.35], lamp: 1, star: 1, exp: 1.25 }) };
  const N = { top: [...TOD.day.top], mid: [...TOD.day.mid], low: [...TOD.day.low], sunC: [...TOD.day.sunC], lc: TOD.day.lc.clone(), hs: TOD.day.hs.clone(), hg: TOD.day.hg.clone(), dir: TOD.day.dir.clone(), sun: TOD.day.sun, hemi: TOD.day.hemi, lamp: .15, star: 0, exp: 1, fog: new T3.Color(), fogS: [0,0,0] };
  const sceneLight = (name, k, grey) => { const T = TOD[name]; for (const c of ['top', 'mid', 'low', 'sunC']) for (let i = 0; i < 3; i++) N[c][i] += (T[c][i]-N[c][i])*k; N.lc.lerp(T.lc, k); N.hs.lerp(T.hs, k); N.hg.lerp(T.hg, k); N.dir.lerp(T.dir, k).normalize(); for (const c of ['sun', 'hemi', 'lamp', 'star', 'exp']) N[c] += (T[c]-N[c])*k;
    for (const c of ['top', 'mid', 'low', 'sunC']) KU[c].value.fromArray(N[c]); KU.sunD.value.copy(N.dir); KU.star.value = N.star*(1-grey); KU.g.value = grey;
    const lum = (N.low[0]+N.low[1]+N.low[2])/3; for (let i = 0; i < 3; i++) N.fogS[i] = N.low[i]*.75+N.mid[i]*.25 + (lum*1.02-(N.low[i]*.75+N.mid[i]*.25))*grey*.8; N.fog.setRGB(...N.fogS, T3.SRGBColorSpace); U.skyC.value.setRGB(...N.mid, T3.SRGBColorSpace).lerp(N.fog, .35+.4*grey); return N; };

  // ---------- merge many small meshes into one per material, so phones draw far fewer objects ----------
  const bake = g => { g.updateMatrix(); const by = new Map(); for (const o of [...g.children]) if (o.isMesh && !o.children.length && !o.userData.keep && !o.isInstancedMesh) { o.updateMatrix(); (by.get(o.material) || by.set(o.material, []).get(o.material)).push(o); g.remove(o); }
    for (const [m, list] of by) { const parts = list.map(o => { const q = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); q.applyMatrix4(o.matrix); return q; }), n = parts.reduce((s, q) => s+q.attributes.position.count, 0), out = new T3.BufferGeometry(); for (const [k, z] of [['position', 3], ['normal', 3], ['uv', 2]]) { const a = new Float32Array(n*z); let i = 0; for (const q of parts) { if (q.attributes[k]) a.set(q.attributes[k].array, i); i += q.attributes.position.count*z; } out.setAttribute(k, new T3.BufferAttribute(a, z)); } const r = new T3.Mesh(out, m); r.castShadow = list.some(o => o.castShadow); r.receiveShadow = true; g.add(r); } return g; };
  const sign = (text, bg, fg, w = 256, h = 96) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, w, h); x.fillStyle = fg; x.font = `700 ${h*.66}px "Barlow Semi Condensed","Arial Narrow",sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, w/2, h*.54, w*.92); const t = new T3.CanvasTexture(c); t.colorSpace = T3.SRGBColorSpace; t.anisotropy = 4; return new T3.MeshLambertMaterial({ map: t }); };

  // ---------- the site around the road ----------
  const build = (world, M, box, cyl, lampM) => {
    let seed = 7; const rnd = () => { seed = (seed*16807)%2147483647; return seed/2147483647; }, m4 = new T3.Matrix4(), q4 = new T3.Quaternion(), e3 = new T3.Euler(), far = (x, z, min) => Sim.road.every((p, i) => i%6 || Math.hypot(p.x-x, p.z-z) > min), T = Sim.terrain, flat = (x, z) => Math.abs(T(x+3, z)-T(x-3, z))+Math.abs(T(x, z+3)-T(x, z-3));
    const scatter = (geo, mats, n, pick) => { const spots = []; for (let i = 0; i < n*14 && spots.length < n; i++) { const p = pick(); if (p) spots.push(p); } const ms = geo.map((g, k) => { const I = new T3.InstancedMesh(g, mats[k], spots.length); I.castShadow = k === 0; I.receiveShadow = true; I.frustumCulled = false; world.add(I); return I; }), col = new T3.Color(); spots.forEach((p, i) => { e3.set(p.tx||0, p.a, p.tz||0); m4.compose(new T3.Vector3(p.x, p.y, p.z), q4.setFromEuler(e3), new T3.Vector3(p.s*(p.w||1), p.s*(p.h||1), p.s)); ms.forEach(I => { I.setMatrixAt(i, m4); I.setColorAt(i, col.setScalar(.78+.4*rnd())); }); }); return spots.length; };
    const lump = (r, d, sq, y = 0, x = 0, z = 0) => { const g = new T3.IcosahedronGeometry(r, d), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const k = .78+.44*Sim.noise(p.getX(i)*1.7+5, p.getZ(i)*1.7+p.getY(i)*1.3+5); p.setXYZ(i, p.getX(i)*k+x, p.getY(i)*k*sq+y, p.getZ(i)*k+z); } g.computeVertexNormals(); return g; };
    const join = L => { const a = new T3.Group(); L.forEach(g => a.add(new T3.Mesh(g, M.dark))); return bake(a).children[0].geometry; };
    const leaf = new T3.MeshLambertMaterial({ color: '#6f7f3a', flatShading: true }), bush = new T3.MeshLambertMaterial({ color: '#8a8446', flatShading: true }), bark = new T3.MeshLambertMaterial({ color: '#8d7460' });
    const keep = [[Sim.CRUSHER-70, 62, 44], [Sim.CRUSHER, 40, 34], [Sim.CRUSHER+4, 74, 26]].map(([s, d, r]) => { const p = Sim.pos(s, d); return [p.x, p.z, r]; }), open = (x, z) => keep.every(k => Math.hypot(k[0]-x, k[1]-z) > k[2]);
    const top = (rMin, min) => () => { const a = rnd()*6.283, r = rMin+rnd()*(330-rMin), x = Math.cos(a)*r, z = -95+Math.sin(a)*r, y = T(x, z); return y > 30 && flat(x, z) < 2.6 && open(x, z) && far(x, z, min) ? { x, z, y: y-.15, a: rnd()*6.28, s: .75+rnd()*.7, h: .85+rnd()*.4 } : null; };
    scatter([join([lump(2.5, 1, .62, 6.3), lump(1.9, 1, .6, 7.7, 1.5, .5), lump(1.7, 1, .6, 5.6, -1.7, -.6)]), join([new T3.CylinderGeometry(.13, .27, 5.6, 6).translate(0, 2.8, 0)])], [leaf, bark], 230, top(150, 30));
    scatter([lump(1, 1, .62, .4)], [bush], 420, top(140, 27));
    scatter([lump(1, 1, .75, .25)], [M.rock], 380, () => { const x = -250+rnd()*500, z = -350+rnd()*480, f = flat(x, z); return f > 1.2 && f < 7 && open(x, z) && far(x, z, 23) ? { x, z, y: T(x, z), a: rnd()*6.28, tx: rnd(), tz: rnd(), s: .4+rnd()*rnd()*2.6 } : null; });
    // pond in the pit floor: the uneven ground makes its shoreline
    const pond = new T3.Mesh(new T3.CircleGeometry(27, 40).rotateX(-Math.PI/2), waterM); pond.position.set(4, .46, -28); pond.scale.set(1.3, 1, .82); world.add(pond);
    const S0 = new T3.Group(); world.add(S0); const at = (x, z, a = 0) => { const g = new T3.Group(); g.position.set(x, T(x, z), z); g.rotation.y = a; world.add(g); return g; }, heads = [];
    // light towers
    for (const [s, d, turn] of [[Sim.SHOVEL-20, 24, 1], [Sim.SHOVEL+22, 24, 1], [Sim.CRUSHER-26, 23, 1], [Sim.CRUSHER+24, 23, 1], [Sim.CROSS[0]+16, -23, -1], [Sim.CROSS[1]+16, -23, -1], [170, 23, 1], [285, 23, 1], [560, 23, 1], [690, 23, 1]]) { const p = Sim.pos(s, d), g = new T3.Group(); g.position.set(p.x, Math.max(T(p.x, p.z), p.y-2), p.z); g.rotation.y = p.a - turn*Math.PI/2; world.add(g); box(g, M.yellow, 2.2, 1.1, 1.5, 0, .7, 0); cyl(g, M.steel, .11, 9.5, 0, 5.6, 0); box(g, M.dark, 2.6, .16, .2, 0, 10.2, 0); for (const x of [-.9, -.3, .3, .9]) box(g, lampM, .46, .42, .16, x, 10.2, .16, .5); bake(g); heads.push([p.x, g.position.y+10.2, p.z]); }
    // workshop, tanks, containers and radio mast on the rim beside the crusher
    { const c = Sim.pos(Sim.CRUSHER-70, 62), g = at(c.x, c.z, c.a), y = 0; box(g, M.white, 22, 8, 30, 0, 4+y, 0); for (let k = 0; k < 13; k++) box(g, M.steel, 22.2, .16, .3, 0, 8.1, -14+k*2.33); box(g, M.blue, 22.4, 1, 30.4, 0, 7.7, 0); for (const z of [-9, 0, 9]) box(g, M.dark, .3, 5.6, 6.4, -11.1, 2.8, z);
      for (const [x, z, r] of [[-3, 24, 3], [5, 24, 3], [-3, 32, 2.4]]) { cyl(g, M.white, r, 6, x, 3, z, '', r, 20); cyl(g, M.blue, r+.05, .5, x, 5.4, z, '', r+.05, 20); } [[M.rust, 9, -21], [M.blue, 9, -24.6], [M.yellow, 2, -22]].forEach(([m, x, z], i) => { box(g, m, 6.4, 2.7, 2.6, x, 1.35, z); if (!i) box(g, M.white, 6.4, 2.7, 2.6, x, 4.05, z); });
      for (let k = 0; k < 7; k++) { const w = 1.3-k*.15; for (const [a, b] of [[1,1],[1,-1],[-1,1],[-1,-1]]) box(g, k%2 ? M.white : M.rust, .14, 3.9, .14, -9+a*w, 1.9+k*3.8, -24+b*w); box(g, M.steel, w*2, .1, .1, -9, 3.8*(k+1), -24+w); box(g, M.steel, .1, .1, w*2, -9+w, 3.8*(k+1), -24); } cyl(g, M.white, .9, .4, -9, 25, -22.6, 'z'); bake(g); }
    // power line along the rim
    { let prev = null; const wires = []; for (let k = 0; k < 9; k++) { const a = -2.75+k*.29, x = Math.cos(a)*205, z = -95+Math.sin(a)*190; if (!far(x, z, 26)) { prev = null; continue; } const y = T(x, z), g = at(x, z, -a); cyl(g, bark, .2, 11, 0, 5.5, 0, '', .15, 7); box(g, bark, .2, .2, 4.2, 0, 10.2, 0); bake(g); const e = [-1.9, 0, 1.9].map(o => new T3.Vector3(x+Math.sin(-a)*o, y+10.4, z+Math.cos(-a)*o)); if (prev) e.forEach((p, i) => { for (let j = 0; j < 8; j++) for (const u of [j/8, (j+1)/8]) { const w = prev[i].clone().lerp(p, u); w.y -= 7*u*(1-u); wires.push(w); } }); prev = e; } world.add(new T3.LineSegments(new T3.BufferGeometry().setFromPoints(wires), new T3.LineBasicMaterial({ color: '#2b2422' }))); }
    // blast-hole drill on the pit floor
    { const g = at(-48, -22, .7); for (const x of [1.7, -1.7]) box(g, M.tyre, .9, 1.2, 6, x, .7, 0); box(g, M.yellow, 4.4, 2, 7, 0, 2.3, 0); box(g, M.dark, 3.4, .9, 2, 0, 3.6, -2); for (const [x, z] of [[.6,3.4],[-.6,3.4],[.6,4.4],[-.6,4.4]]) box(g, M.rust, .16, 14, .16, x, 8.4, z); for (let k = 0; k < 9; k++) { box(g, M.rust, 1.3, .12, .12, 0, 2.2+k*1.5, 3.4); box(g, M.rust, .12, .12, 1.1, .6, 2.9+k*1.5, 3.9); } cyl(g, M.steel, .14, 13, 0, 7, 3.9); bake(g); for (let k = 0; k < 14; k++) cyl(S0, M.ore, .9, .55, -60+(k%5)*6, .55, -36-Math.floor(k/5)*6, '', .1, 9); }
    // signs at the crossings, shovel and crusher
    for (const [s, t, bg, fg] of [[Sim.CROSS[0]-24, 'GIVE WAY', '#d9432f', '#ffffff'], [Sim.CROSS[1]-24, 'GIVE WAY', '#d9432f', '#ffffff'], [Sim.SHOVEL-42, 'SHOVEL', '#f3ece4', '#2a120d'], [Sim.CRUSHER-44, 'CRUSHER', '#f3ece4', '#2a120d'], [600, 'STEEP GRADE', '#ffc52e', '#2a120d'], [130, 'NO ENTRY ON FOOT', '#ffc52e', '#2a120d']]) { const p = Sim.pos(s, 16.6), g = new T3.Group(); g.position.set(p.x, p.y+1.9, p.z); g.rotation.y = p.a+Math.PI; world.add(g); box(g, M.steel, .14, 3.4, .14, 1.3, 1.2, 0); box(g, M.steel, .14, 3.4, .14, -1.3, 1.2, 0); box(g, M.dark, 4, 1.6, .1, 0, 2.6, 0); const f = new T3.Mesh(new T3.PlaneGeometry(3.85, 1.45), sign(t, bg, fg)); f.position.set(0, 2.6, .07); g.add(f); bake(g); }
    bake(S0); return { heads };
  };
  return { U, terrainM, roadM, oreM, sky, TOD, sceneLight, bake, sign, build, noiseTex: nT };
};
