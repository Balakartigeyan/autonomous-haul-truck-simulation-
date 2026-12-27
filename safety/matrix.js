// The one source for the safety controller. build.js writes the I/O list, cause-and-effect table and structured text from it. test.js runs it.
// All tag ranges, limits and times are ASSUMED engineering values for study.
const INPUTS = [
  // tag, meaning, signal, range, limit that trips, state when the wire breaks, time filter in ms
  { t: 'ESD01_OK', d: 'Emergency stop buttons, 4 around the truck, in series', sig: 'DI 24 V, 2 channels', r: '0/1', ok: '1', open: 'Trip', ms: 0 },
  { t: 'RMT01_OK', d: 'Remote emergency stop radio, healthy and not pressed', sig: 'Safety radio relay, 2 channels', r: '0/1', ok: '1', open: 'Trip', ms: 0 },
  { t: 'HB_DRIVE_MS', d: 'Age of the driving computer heartbeat', sig: 'Ethernet counter', r: '0 to 10000 ms', ok: 'at most 300', open: 'Trip', ms: 0, max: 300 },
  { t: 'HB_ROOM_MS', d: 'Age of the control room heartbeat', sig: 'Radio counter', r: '0 to 60000 ms', ok: 'at most 5000', open: 'Trip', ms: 0, max: 5000 },
  { t: 'BRK01_BAR', d: 'Brake accumulator pressure A', sig: '4–20 mA', r: '0 to 250 bar', ok: 'at least 130', open: 'Trip', ms: 200, min: 130, span: 250 },
  { t: 'BRK02_BAR', d: 'Brake accumulator pressure B', sig: '4–20 mA', r: '0 to 250 bar', ok: 'at least 130', open: 'Trip', ms: 200, min: 130, span: 250 },
  { t: 'STR01_DEV', d: 'Steering angle against command', sig: 'Two encoders, CAN', r: '0 to 40°', ok: 'at most 5', open: 'Trip', ms: 300, max: 5 },
  { t: 'LID00_OK', d: 'LiDAR self-test: window, channels, packets', sig: 'Safe Ethernet', r: '0/1', ok: '1', open: 'Trip', ms: 300 },
  { t: 'SON01_M', d: 'Front sonar distance, while moving over 1 km/h', sig: '4–20 mA', r: '0.35 to 6 m', ok: 'at least 2', open: 'Trip', ms: 100, min: 2, span: 6 },
  { t: 'FIR01_OK', d: 'Fire detection loop, engine bay', sig: 'DI 24 V, monitored loop', r: '0/1', ok: '1', open: 'Trip', ms: 0 },
  { t: 'LAD01_OK', d: 'Access ladder up and gate closed', sig: 'DI 24 V, 2 channels', r: '0/1', ok: '1', open: 'Trip', ms: 0 },
  { t: 'KEY01_RUN', d: 'Lockout key in RUN, removable only in LOCKED', sig: 'DI 24 V, 2 channels', r: '0/1', ok: '1', open: 'Trip', ms: 0 }
];
const OUTPUTS = [
  { t: 'PRP01_EN', d: 'Allow drive power', sig: 'Safety relay', safe: 0 },
  { t: 'SVB01_REL', d: 'Release service brake', sig: 'Safety valve', safe: 0 },
  { t: 'SPB01_REL', d: 'Release spring parking brake', sig: 'Safety valve', safe: 0 },
  { t: 'ENG01_RUN', d: 'Allow engine to run', sig: 'Fuel relay', safe: 0 },
  { t: 'SUP01_FIRE', d: 'Release fire suppression', sig: 'Monitored output, energise to act', safe: 0 },
  { t: 'HRN01', d: 'Horn', sig: 'DO 24 V', safe: 0 },
  { t: 'LMP01_BLUE', d: 'Blue lamp: locked out', sig: 'DO 24 V', safe: 0 }
];
// cause -> effect. S = service brake stop, P = spring brake at once, E = engine off, F = fire suppression
const CAUSES = [
  ['ESD01_OK', 'Emergency stop pressed', 'SPE'], ['RMT01_OK', 'Remote stop pressed or radio lost', 'S'], ['HB_DRIVE_MS', 'Driving computer silent', 'S'], ['HB_ROOM_MS', 'Control room link lost', 'S'],
  ['BRK01_BAR', 'Brake pressure A low', 'SP'], ['BRK02_BAR', 'Brake pressure B low', 'SP'], ['STR01_DEV', 'Steering not following', 'S'], ['LID00_OK', 'LiDAR self-test failed', 'S'], ['SON01_M', 'Something right in front', 'S'],
  ['FIR01_OK', 'Fire in the engine bay', 'SEF'], ['LAD01_OK', 'Ladder down or gate open', 'S'], ['KEY01_RUN', 'Lockout key not in RUN', 'SPE']
];
const RESTART = { horn: 2, gap: 4000 }; // two blasts, then 4 s wait

class Controller {
  constructor() { this.trips = new Set(); this.latched = true; this.state = 'STOPPED'; this.wait = 0; this.bad = {}; this.armed = false; }
  healthy(i, v, speed) {
    if (v === null || v === undefined || Number.isNaN(v)) return false;                                  // broken wire or no signal
    if (i.t === 'SON01_M' && speed < 1) return true;
    if (i.span && (v < 0 || v > i.span*1.05)) return false;                                              // outside 4-20 mA
    return i.max !== undefined ? v <= i.max && v >= 0 : i.min !== undefined ? v >= i.min : v === 1;
  }
  // x: inputs by tag, speed in km/h, areaClear and restart from the control room
  scan(x, ms) {
    for (const i of INPUTS) { const ok = this.healthy(i, x[i.t], x.speed); this.bad[i.t] = ok ? 0 : (this.bad[i.t]||0)+ms; if (!ok && this.bad[i.t] > i.ms) this.trips.add(i.t); }
    const live = INPUTS.some(i => !this.healthy(i, x[i.t], x.speed));
    if (x.FIR01_OK === 0) this.fire = true;                                                              // a real detection. A broken wire stops the truck but does not discharge the suppression
    if (this.trips.size) { this.latched = true; this.state = 'STOPPED'; this.wait = 0; }
    if (!x.restart) this.armed = true;                                                                   // the button must be released first: a stuck button cannot restart
    if (this.state === 'STOPPED' && x.restart && this.armed && x.areaClear && x.speed < .1 && !live) { this.trips.clear(); this.fire = false; this.state = 'WARNING'; this.wait = RESTART.gap; this.armed = false; }
    else if (this.state === 'WARNING') { if (!x.areaClear) { this.state = 'STOPPED'; this.wait = 0; } else if ((this.wait -= ms) <= 0) { this.state = 'RUN'; this.latched = false; } }
    const fx = [...this.trips].map(t => CAUSES.find(c => c[0] === t)[2]).join(''), run = this.state === 'RUN', slow = x.speed < .5, key = x.KEY01_RUN === 1;
    return { PRP01_EN: +run, SVB01_REL: +run, SPB01_REL: +(run || (!slow && !fx.includes('P'))), ENG01_RUN: +!fx.includes('E'), SUP01_FIRE: +(!!this.fire && slow), HRN01: +(this.state === 'WARNING' && Math.floor((RESTART.gap-this.wait)/500)%2 === 0 && RESTART.gap-this.wait < 2000), LMP01_BLUE: +(!key && !run && slow), state: this.state, trips: [...this.trips] };
  }
}
module.exports = { INPUTS, OUTPUTS, CAUSES, RESTART, Controller };
