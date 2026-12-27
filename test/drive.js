// Runs the simulator without graphics and prints a Markdown table.
// Usage: node test/drive.js [minutes per scenario, default 15] [repeats, default 1] [only scenarios containing this text]
const fs = require('fs'), path = require('path');
const Sim = new Function(fs.readFileSync(path.join(__dirname, '..', 'sim.js'), 'utf8') + ';return Sim')(), { S } = Sim;
const minutes = +process.argv[2] || 15, repeats = +process.argv[3] || 1, only = (process.argv[4] || '').toLowerCase();
const BASE = { lidar: true, sonar: true, gps: true, noise: 3, traffic: 6, dust: .1, type: 'OS1', mh: 7.4, tilt: 0, corner: true, radar: true, weather: 'dry', gripAware: true, thermal: true, tarp: true, autoRoom: true, miss: 0 };
const SCENARIOS = [
  ['Normal: GPS noise 3 m, 6 machines', {}],
  ['GPS noise 8 m, 8 machines', { noise: 8, traffic: 8 }],
  ['GPS off', { gps: false }],
  ['Heavy dust', { dust: 1 }],
  ['Heavy dust, radar off', { dust: 1, radar: false }],
  ['Rain', { weather: 'rain' }],
  ['Mud', { weather: 'mud' }],
  ['Mud, truck assumes dry grip', { weather: 'mud', gripAware: false }],
  ['Fog', { weather: 'fog' }],
  ['Mud, rain and dust together', { weather: 'storm' }],
  ['Weather changing by itself', { weather: 'auto' }],
  ['Long-range LiDAR (22.5°)', { type: 'OS2' }],
  ['Wide LiDAR (90°, 35 m)', { type: 'OS0' }],
  ['Sonar off', { sonar: false }],
  ['LiDAR off, creep on sonar', { lidar: false }],
  ['LiDAR and sonar off', { lidar: false, sonar: false }]];
console.log('| Scenario | Trips | Contacts | Slides | Raw GPS error | Fused error, mean | Fused error, max |\n|---|---|---|---|---|---|---|');
for (const [name, o] of SCENARIOS.filter(s => s[0].toLowerCase().includes(only))) {
  let n = 0, g = 0, e = 0, m = 0, trips = 0, contacts = 0, slides = 0;
  for (let r = 0; r < repeats; r++) {
    Object.assign(S.set, BASE, o); Sim.reset();
    for (let i = 0; i < minutes * 1800; i++) { Sim.step(1 / 30); n++; g += S.gpsErr; e += S.estErr; m = Math.max(m, S.estErr); }
    trips += S.ego.trips; contacts += S.contacts; slides += S.slides;
  }
  console.log(`| ${name} | ${trips} | ${contacts} | ${slides} | ${S.set.gps ? (g / n).toFixed(1) + ' m' : 'off'} | ${(e / n).toFixed(2)} m | ${m.toFixed(1)} m |`);
}
