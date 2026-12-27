// Haul truck health twin: machine physics, wear, early warning. No graphics, so it also runs in Node.
// SPEC holds published Cat 793 figures. ASSUME holds engineering estimates that are NOT published values.
const Twin = (() => {
  const SPEC = { chassis: 132007, body: 32072, payload: 240000, gmw: 404000, net: 1886, gross: 1976, rpm: 1750,
    gears: [12, 16, 22, 30, 41, 60], loaded: [.33, .67], empty: [.51, .49], raise: 22, lower: 23, cool: 1074, brakeOil: 1315, tkph: { standard: 950, heat: 1201 } };
  const ASSUME = { eta: .87, etaConv: .75, thermal: .42, uaRad: 22, cCool: 10000, cTrans: 2500, uaTrans: 12, cBr: 1500, uaBr: 10, qFd: .02, cFd: 1200, uaFd: .35, tyreRise: 52, tyreTau: 3*3600, engBrake: 300, boost: 250, egt0: 210, egt1: 310, p0: 6.6, strut: [205, 110] };
  const G = 9.81, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const EMPTY = SPEC.chassis+SPEC.body, FLAT = 300, TOP = 500;
  const rng = seed => () => { seed = seed+0x6D2B79F5 | 0; let t = Math.imul(seed^seed>>>15, 1|seed); t = t+Math.imul(t^t>>>7, 61|t)^t; return ((t^t>>>14)>>>0)/4294967296; };

  // Each fault grows from 0 (healthy) to 1 (failed)
  const FAULTS = {
    rad:   { name: 'Radiator clogging', part: 'radiator', sig: 'cool', cause: 'Dust and mud pack the fins, so less heat leaves the engine.', fix: 'Wash the radiator, check fan and belts', plan: 5, trip: 14, fail: 60 },
    turbo: { name: 'Turbo losing boost', part: 'engine', sig: 'boost', cause: 'A leak or worn turbo gives the engine less air. It burns hotter and pulls less.', fix: 'Pressure-test the air side, change the turbo', plan: 10, trip: 24, fail: 72 },
    brake: { name: 'Rear right brake dragging', part: 'brakeR', sig: 'br', cause: 'A piston does not release fully, so the brake makes heat all the time.', fix: 'Overhaul the brake group', plan: 12, trip: 28, fail: 72 },
    fd:    { name: 'Left final drive bearing wear', part: 'finalL', sig: 'fd', cause: 'A damaged bearing adds friction. The oil gets hotter and carries metal.', fix: 'Oil sample, magnetic plug check, change the final drive', plan: 14, trip: 36, fail: 96 },
    strut: { name: 'Front left strut losing gas', part: 'strutL', sig: 'strut', cause: 'Nitrogen leaks out, so the strut sits lower and the frame takes harder hits.', fix: 'Recharge with nitrogen, change the seal', plan: 4, trip: 10, fail: 40 },
    tyre:  { name: 'Rear right tyre leaking', part: 'tyreR', sig: 'tyre', cause: 'A slow leak. A soft tyre bends more, heats up and can separate.', fix: 'Repair or change the tyre, check the valve', plan: 3, trip: 9, fail: 24 }
  };
  // dir +1: trouble reads high, -1: trouble reads low. floor = smallest change worth a warning
  const SIGNALS = [
    { k: 'cool', name: 'Engine coolant', unit: '°C', tag: 'ENG01.COOLANT_TEMP', dir: 1, floor: 1.5, limit: 107, noise: .5, dp: 1 },
    { k: 'boost', name: 'Turbo boost', unit: 'kPa', tag: 'ENG01.BOOST', dir: -1, floor: 5, limit: 170, noise: 4, dp: 0, when: i => i.full > 25 },
    { k: 'egt', name: 'Exhaust gas', unit: '°C', tag: 'ENG01.EXHAUST_TEMP', dir: 1, floor: 10, limit: 610, noise: 5, dp: 0, when: i => i.full > 25 },
    { k: 'trans', name: 'Transmission oil', unit: '°C', tag: 'TRN01.OIL_TEMP', dir: 1, floor: 2.5, limit: 129, noise: .5, dp: 1 },
    { k: 'br', name: 'Rear right brake oil', unit: '°C', tag: 'BRK04.OIL_TEMP', dir: 1, floor: 2, limit: 121, noise: .6, dp: 1 },
    { k: 'fd', name: 'Left final drive oil', unit: '°C', tag: 'FDR01.OIL_TEMP', dir: 1, floor: 2, limit: 100, noise: .5, dp: 1 },
    { k: 'strut', name: 'Front left strut height', unit: 'mm', tag: 'STR01.EXTENSION', dir: -1, floor: 8, limit: 45, noise: 9, dp: 0, when: i => i.load > .9 && i.v > 1 },
    { k: 'tyre', name: 'Rear right tyre pressure', unit: 'bar', tag: 'TYR06.PRESSURE', dir: -1, floor: .12, limit: 5.6, noise: .04, dp: 2 }
  ];

  const fresh = amb => ({ cool: 84, trans: 88, br: [85, 85, 85, 85], fd: [amb+25, amb+25], ty: Array(6).fill(amb+30), boost: 0, egt: 250, strut: 200, tyre: 7 });
  // One heat-and-pressure step. The real truck and its twin use the same equations with different constants.
  const thermo = (m, i, c, x, dt) => {
    const fuel = i.p/ASSUME.thermal, open = clamp((m.cool-82)/8, .08, 1);
    const qT = i.p*(1-ASSUME.eta), toCool = c.uaTrans*(m.trans-m.cool); m.trans += (qT-toCool)/ASSUME.cTrans*dt;
    let qb = 0; m.br.forEach((t, k) => { const share = k < 2 ? .2 : .3, drag = k === 3 ? 48*(x.brake||0)*i.v : 0, out = c.uaBr*(t-m.cool); qb += out; m.br[k] += (i.retard*share+drag-out)/ASSUME.cBr*dt; });
    m.cool += (.22*fuel + 12 + toCool + qb - c.uaRad*(1-.7*(x.rad||0))*open*(m.cool-i.amb))/ASSUME.cCool*dt;
    m.fd.forEach((t, k) => { m.fd[k] += (i.p*c.qFd/2 + .004*i.retard + (k ? 0 : 40*(x.fd||0)*Math.min(1, i.v/4)) - c.uaFd*(t-i.amb))/ASSUME.cFd*dt; });
    const W = EMPTY+SPEC.payload*i.load, sh = i.load > .5 ? SPEC.loaded : SPEC.empty, leak = .4*(x.tyre||0);
    m.ty.forEach((t, k) => { const q = W*(k < 2 ? sh[0]/2 : sh[1]/4)/1000*i.v*3.6/950, soft = k === 5 ? Math.pow(1/(1-leak), 1.5) : 1; m.ty[k] += (c.tyreRise*q*soft-(t-i.amb))/ASSUME.tyreTau*dt; });
    m.boost += (c.boost*i.u*(1-.4*(x.turbo||0))-m.boost)*Math.min(1, dt/4); m.egt += (c.egt0+c.egt1*i.u+130*(x.turbo||0)*i.u-m.egt)*Math.min(1, dt/15);
    m.strut = c.strut[0]+(c.strut[1]-c.strut[0])*i.load - 130*(x.strut||0); m.tyre = c.p0*(1-leak)*(m.ty[5]+273)/303;
  };
  const value = (m, k) => k === 'br' ? m.br[3] : k === 'fd' ? m.fd[0] : m[k];

  const create = (seed = 1, mis = .03) => {
    const R = rng(seed), gauss = () => Math.sqrt(-2*Math.log(1-R()))*Math.cos(6.28318*R()), about = (v, s) => v*(1+s*gauss());
    const consts = s => ({ uaRad: about(ASSUME.uaRad, s), uaTrans: about(ASSUME.uaTrans, s), uaBr: about(ASSUME.uaBr, s), qFd: about(ASSUME.qFd, s), uaFd: about(ASSUME.uaFd, s), tyreRise: about(ASSUME.tyreRise, s), boost: about(ASSUME.boost, s), egt0: ASSUME.egt0, egt1: about(ASSUME.egt1, s), p0: about(ASSUME.p0, s/2), strut: ASSUME.strut.map(v => about(v, s)) });
    const S = { set: { amb: 32, grade: 8, rr: 2, payload: 100, tyre: 'heat', policy: 'early', grow: 30, care: false },
      t: 0, phase: 'load', timer: 0, s: 0, dir: 1, v: 0, a: 0, load: 0, bed: 0, gear: 1, rpm: 700, i: null, amb: 32, retarder: 0, L: 0, R: 1500,
      trips: 0, tonnes: 0, fuel: 0, work: 0, down: 0, km: 0, fault: null, x: {}, warn: null, trip: null, stop: null, log: [], hist: [], tkph: 0, learnt: 0, need: '' };
    const real = consts(.03), guess = consts(mis); let full = 0, M = fresh(32), T = fresh(32), want = 1, wob = 0, day = R()*6.28, hw = [], minute = null;
    S.sig = SIGNALS.map(d => ({ d, now: 0, exp: 0, res: null, off: 0, n: 0, mean: 0, sum: 0, sq: 0, lim: d.floor, peak: null, hist: [], over: 0, high: 0 })); S.M = M; S.T = T;
    const log = m => { S.log.unshift({ t: S.t, m }); if (S.log.length > 40) S.log.pop(); };
    S.L = FLAT+S.R+TOP; const gradeAt = s => s > FLAT && s < FLAT+S.R ? S.set.grade/100 : 0; S.gradeAt = gradeAt;
    const relearn = () => S.sig.forEach(q => { q.res = null; q.n = q.mean = q.sum = q.sq = q.over = q.high = 0; q.hist = []; });

    const start = key => { if (S.fault || S.stop) return false; S.fault = { key, t0: S.t, x: 0, ...FAULTS[key] }; S.warn = S.trip = null; return true; };
    const service = kind => { const f = S.fault, h = !f ? 2 : kind === 'plan' ? f.plan : kind === 'trip' ? f.trip : f.fail; S.stop = { kind, h, left: h*3600, name: f ? f.name : 'Inspection' }; S.v = 0;
      log(kind === 'plan' ? `Planned workshop stop, ${h} h` : kind === 'trip' ? `Stopped on alarm limit. Unplanned repair, ${h} h` : `Breakdown: ${f.name}. Repair ${h} h`); S.ask = false; };

    const step = dt => {
      S.t += dt; const set = S.set; S.amb = set.amb+4*Math.sin(S.t/86400*6.28318+day);
      if (S.stop) { S.down += dt; S.stop.left -= dt; S.i = { v: 0, load: S.load, p: 0, u: 0, retard: 0, amb: S.amb }; thermo(M, S.i, real, {}, dt); thermo(T, S.i, guess, {}, dt); S.gear = 0; S.rpm = 0;
        if (S.stop.left <= 0) { log('Back in service'); S.stop = null; S.fault = S.warn = S.trip = null; S.x = {}; S.sig.forEach(q => { q.res = null; q.hist = []; q.over = q.high = 0; q.slope = 0; }); hold = 3600; } return; }
      S.work += dt; const f = S.fault; if (f) { f.x += dt/(set.grow*3600)*(S.set.care ? .5 : 1); S.x = { [f.key]: Math.pow(f.x, 1.5) }; }
      const x = S.x, W = EMPTY+SPEC.payload*S.load; let p = 0, u = 0, ret = 0;
      if (S.phase === 'load') { S.timer += dt; if (S.timer < dt*1.5) { want = clamp(set.payload/100*(S.set.care ? .85 : 1)*about(1, .03), .5, 1.2); wob = about(set.rr/100, .1); } const k = Math.floor(S.timer/42); S.load = want*Math.min(4, k)/4; if (S.timer > 172) { S.phase = 'haul'; S.timer = 0; S.dir = 1; S.load = want; } }
      else if (S.phase === 'dump') { S.timer += dt; const a = S.timer-25; S.bed = a < 0 ? 0 : a < SPEC.raise ? a/SPEC.raise : Math.max(0, 1-(a-SPEC.raise)/SPEC.lower); if (a > SPEC.raise*.75) S.load = Math.max(0, S.load-dt/6); if (a > SPEC.raise+SPEC.lower) { S.phase = 'return'; S.timer = 0; S.dir = -1; S.load = S.bed = 0; S.trips++; S.tonnes += want*SPEC.payload/1000; } }
      else {
        const g = gradeAt(S.s)*S.dir, end = S.dir > 0 ? S.L-S.s : S.s, slow = S.set.care ? .85 : 1, lim = (g < 0 ? (S.load > .5 ? 18 : Math.min(40, 320/set.grade)) : S.load > .5 ? 42 : 50)/3.6*slow, vt = Math.min(lim, Math.sqrt(2*.45*Math.max(0, end-1))+.4);
        const resist = W*G*(Math.sin(Math.atan(g))+wob) + 48*(x.brake||0)*1000, ask = clamp((vt-S.v)/dt, -.7, .5), need = resist+W*ask, kmh = S.v*3.6;
        // best gear: the one that gives most power at this speed
        let best = 0, pw = 0; SPEC.gears.forEach((vg, k) => { const r = SPEC.rpm*kmh/vg; if (r > SPEC.rpm*1.02) return; const q = k ? r < 1150 ? 0 : 1-.3*Math.pow((SPEC.rpm-r)/600, 2) : Math.max(.7, 1-.3*Math.pow(Math.max(0, SPEC.rpm-r)/600, 2)); if (q > pw+.004) { pw = q; best = k; } });
        const eta = kmh < 8 ? ASSUME.etaConv : ASSUME.eta, full = SPEC.net*pw*(1-.3*(x.turbo||0)), grip = .45*W*G*(S.load > .5 ? .67 : .49), Fmax = Math.min(full*eta*1000/Math.max(S.v, 1.2), grip);
        let F = need; if (need > 0) { F = Math.min(need, Fmax); p = F*Math.max(S.v, 1.2)/1000/eta; u = clamp(p/full, 0, 1); } else { const b = -need*S.v/1000; ret = Math.max(0, b-ASSUME.engBrake); }
        S.a = (F-resist)/W; S.v = Math.max(.2, S.v+S.a*dt); S.s += S.v*S.dir*dt; S.km += S.v*dt/1000; S.gear = best+1; S.rpm = kmh < 8 ? 1500 : clamp(SPEC.rpm*S.v*3.6/SPEC.gears[best], 800, SPEC.rpm);
        if (end < 1.5) { S.v = 0; S.phase = S.dir > 0 ? 'dump' : 'load'; S.timer = 0; S.s = S.dir > 0 ? S.L : 0; if (S.phase === 'load') { if (S.ask) return service('plan'); } }
      }
      if (S.phase === 'load' || S.phase === 'dump') { S.v = 0; S.gear = 0; S.rpm = S.phase === 'dump' ? 1500 : 700; p = S.phase === 'dump' ? 250 : 0; u = p/SPEC.net; }
      S.retarder = ret; S.power = p; S.fuel += (p/ASSUME.thermal/35800+.011)*dt;
      full = u > .95 ? full+dt : 0; const i = S.i = { full, v: S.v, load: S.load, p, u, retard: ret, amb: S.amb }; thermo(M, i, real, x, dt); thermo(T, i, guess, {}, dt);
      watch(i, dt);
      if (S.stop) return;
      if (f && (S.x[f.key] >= 1 || M.cool > 116)) return service('fail');
      if (S.trip && set.policy !== 'none' && set.policy !== 'manual') return service('trip');
      if (S.warn && set.policy === 'early' && !S.ask) { S.ask = true; log('Workshop booked for the end of this trip'); }
    };

    let hold = 0;
    // Once a minute: compare each reading with the twin, learn what is normal, then look for drift
    const watch = (i, dt) => {
      minute ||= { t: 0, a: S.sig.map(() => [0, 0, 0]) }; minute.t += dt;
      S.sig.forEach((q, k) => { const r = value(M, q.d.k), e = value(T, q.d.k), a = minute.a[k]; q.now = r; q.exp = e; if (!q.d.when || q.d.when(i)) { a[0] += r; a[1] += e; a[2]++; } });
      if (minute.t < 60) return; const m = minute; minute = null; S.learnt = S.work/3600; if (hold > 0) hold -= 60;
      S.sig.forEach((q, k) => { const a = m.a[k]; if (!a[2] || S.work < 2*3600 || hold > 0) return; const r = a[0]/a[2]+q.d.noise*gauss()*.5, e = a[1]/a[2], diff = r-e; q.read = r;
        if (S.work < 12*3600) { q.n++; const d = diff-q.mean; q.mean += d/q.n; q.sq += d*(diff-q.mean); q.off = q.mean; q.sd = Math.sqrt(q.sq/Math.max(1, q.n-1)); q.lim = Math.max(q.d.floor, 3*q.sd); return; }
        const z = diff-q.off, w = 1/45; q.res = q.res == null ? 0 : q.res+(z-q.res)*w; q.hist.push([S.t, q.res]); if (q.hist.length > 1500) q.hist.shift();
        q.peak = q.peak == null ? r : q.d.dir*r > q.d.dir*q.peak ? r : q.peak+(r-q.peak)*.004;
        q.over = q.res*q.d.dir > q.lim ? q.over+1 : 0; q.high = (r-q.d.limit)*q.d.dir > 0 ? q.high+1 : 0;
        if (q.over === 10 && !S.warn) { S.warn = { t: S.t, k: q.d.k, res: q.res }; log(`Early warning: ${q.d.name.toLowerCase()} is ${Math.abs(q.res).toFixed(q.d.dp)} ${q.d.unit} ${q.d.dir > 0 ? 'above' : 'below'} normal`); }
        if (q.high === 2 && !S.trip) { S.trip = { t: S.t, k: q.d.k }; log(`Alarm limit reached: ${q.d.name.toLowerCase()} ${r.toFixed(q.d.dp)} ${q.d.unit}`); }
      });
      // TKPH over the last 2 hours: mean tyre load x mean speed. Worst position is a front tyre
      hw.push([S.km, S.t]); if (hw.length > 120) hw.shift(); if (hw.length > 20) { const h = (S.t-hw[0][1])/3600, load = (EMPTY*SPEC.empty[0]/2+(EMPTY+SPEC.payload*S.set.payload/100)*SPEC.loaded[0]/2)/2000; S.tkph = load*(S.km-hw[0][0])/h; }
      const t = Math.floor(S.t/60); if (t%5 === 0) { S.hist.push([S.t, ...S.sig.map(q => [q.now, q.exp+q.off])]); if (S.hist.length > 600) S.hist.shift(); }
    };
    // Straight-line guess: hours until this signal meets its fixed limit
    const rul = k => { const q = S.sig.find(o => o.d.k === k), h = q.hist; if (h.length < 60) return null; const a = h.slice(-240), n = a.length, mt = a.reduce((s, o) => s+o[0], 0)/n, mr = a.reduce((s, o) => s+o[1], 0)/n, sl = a.reduce((s, o) => s+(o[0]-mt)*(o[1]-mr), 0)/a.reduce((s, o) => s+(o[0]-mt)**2, 0)*3600*q.d.dir; const gap = (q.d.limit-q.peak)*q.d.dir; return sl <= 0 ? null : gap <= 0 ? 0 : gap/sl; };
    return Object.assign(S, { step, start, service, rul, log1: log, relearn, SIGNALS });
  };
  return { create, SPEC, ASSUME, FAULTS, SIGNALS, EMPTY, FLAT, TOP };
})();
if (typeof module !== 'undefined') module.exports = Twin;
