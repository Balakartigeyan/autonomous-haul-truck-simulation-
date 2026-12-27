// Control room tab: truck state, alarm steps, breakdown and crossing tests, the message sent, and alarm history.
const Room = $ => {
  const { S } = Sim, { set, ego } = S, clock = t => `${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2, '0')}`;
  const STATE = { AUTO: ['Driving itself', 'Stay out of the driverless zone.', '#1f7a4d'], HORN: ['About to move', 'Two horn blasts. Keep clear.', '#b3541e'], STOPPING: ['Stopping', 'Keep clear until it is locked out.', '#b3541e'],
    PAUSED: ['Stopped, but not safe to approach', 'It could move again as soon as it is released. Nobody goes near it yet.', '#b98a00'], LOCKED: ['Locked out, safe to approach', 'It cannot move until the control room releases it.', '#2b63b8'] };
  $('brk').innerHTML = Object.entries({ tyre: 'Tyre', engine: 'Engine heat', brake: 'Brakes', steer: 'Steering', fire: 'Fire', radio: 'Radio lost' }).map(([k, n]) => `<button data-k="${k}">${n}</button>`).join('');
  $('crs').innerHTML = Object.entries({ adult: 'Adult', child: 'Child', dog: 'Dog', cow: 'Cow' }).map(([k, n]) => `<button data-c="${k}">${n}</button>`).join('');
  const note = m => { $('rnote').textContent = m; }; let key = '';
  $('brk').onclick = e => { const k = e.target.dataset.k; if (k) note(Sim.breakdown(k) ? `${Sim.FAULTS[k].name}. ${k === 'radio' ? 'The truck cannot report this itself. Watch the server notice after 5 seconds.' : 'Watch the alarm.'}` : 'Finish the current breakdown first.'); };
  $('crs').onclick = e => { const k = e.target.dataset.c; if (!k) return; if (ego.v < 1) return note('Wait until the truck is moving.'); Sim.cross(k, 32+Math.random()*18); note(`${Sim.BODY[k].label} is stepping out ahead of the truck.`); };
  $('auto').onclick = () => { set.autoRoom = !set.autoRoom; draw(); };
  $('alm').onclick = e => { const id = +e.target.dataset.go; if (id) { const q = S.alarms.find(a => a.id === id); if (q && !Sim.advance(q)) note('Not allowed yet: ' + why(q)); draw(); } };
  const why = q => { const id = (Sim.FLOW[q.flow][q.step]||[])[0]; return id === 'lock' || id === 'send' ? 'the truck is still moving.' : id === 'road' ? 'the road is still too dangerous.' : id === 'fix' ? 'the sensor is still off. Turn it on in Controls.' : 'someone or something is still too close.'; };
  const draw = () => {
    const [a, b, c] = S.fault && S.fault.key === 'fire' && Math.abs(ego.v) < .1 ? ['On fire, keep everyone away', S.ops === 'LOCKED' ? 'It is locked out, but only the fire crew may approach.' : 'It is not locked out yet.', '#c22a1a'] : STATE[S.ops] || STATE.AUTO, open = S.alarms.filter(q => !q.closed), st = $('ops'); st.style.background = c; st.children[0].textContent = a; st.children[1].textContent = b;
    $('auto').textContent = set.autoRoom ? 'Alarms answered: automatically' : 'Alarms answered: by you'; $('auto').setAttribute('aria-pressed', !set.autoRoom);
    const k = open.map(q => q.id+':'+q.step+Sim.can(q, (Sim.FLOW[q.flow][q.step]||[])[0])+q.name).join()+S.alarms.length; if (k === key) return; key = k;
    $('alm').innerHTML = open.length ? open.map(q => { const F = Sim.FLOW[q.flow], ok = Sim.can(q, F[q.step][0]); return `<div class="al p${q.p}"><h3>Priority ${q.p}: ${q.name}</h3><p>${q.does}.</p><ol>${F.map(([id, t], i) => `<li class="${i < q.step ? 'done' : i === q.step ? 'cur' : ''}">${t}${i < q.step ? `<b>${q.times[i] ? q.times[i][1].toFixed(0)+' s' : ''}</b>` : ''}</li>`).join('')}</ol>${q.flow === 'animal' ? '' : `<button data-go="${q.id}" class="${ok ? 'm' : 'no'}">${F[q.step][1]}</button>`}</div>`; }).join('') : '<p class="cap" style="margin:0 0 14px">No open alarms. Break something below and follow it through.</p>';
    const q = S.alarms[0]; $('msg').textContent = q ? JSON.stringify({ time: clock(q.at), from: q.from, tag: 'HT01.'+q.tag, value: q.val, priority: q.p, text: q.name, road_metre: q.where, action: q.does }, null, 1) : 'No alarm sent yet';
    $('his').innerHTML = S.alarms.filter(o => o.closed).slice(0, 6).map(o => `<li><time>${clock(o.at)}</time><span>${o.name}. Closed after ${(o.closed-o.at).toFixed(0)} s</span></li>`).join('') || '<li><time></time><span>Nothing closed yet</span></li>';
  };
  const badge = () => { const n = S.alarms.filter(q => !q.closed).length; $('t4').textContent = n ? `Alarms (${n})` : 'Alarms'; $('t4').classList.toggle('hot', n > 0 && S.alarms.some(q => !q.closed && q.p === 1)); };
  return { draw, badge, STATE };
};
