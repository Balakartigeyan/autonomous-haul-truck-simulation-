// node safety/build.js   Writes IO_LIST.csv, SAFETY.st and README.md from matrix.js, so the documents cannot drift from the tested logic
const fs = require('fs'), path = require('path'), { INPUTS, OUTPUTS, CAUSES, RESTART } = require('./matrix.js'), { rows } = require('./test.js'), w = (n, s) => fs.writeFileSync(path.join(__dirname, n), s);
const card = ['SDI-1', 'SDI-1', 'SCN-1', 'SCN-1', 'SAI-1', 'SAI-1', 'SCN-1', 'SCN-1', 'SAI-1', 'SDI-2', 'SDI-2', 'SDI-2'];
const io = [['Tag', 'Direction', 'Description', 'Signal', 'Range', 'Healthy when', 'Filter ms', 'On broken wire or power loss', 'Card'], ...INPUTS.map((i, k) => [i.t, 'IN', i.d, i.sig, i.r, i.ok, i.ms, 'Trips the truck', card[k]]), ...OUTPUTS.map(o => [o.t, 'OUT', o.d, o.sig, '0/1', '', '', o.t === 'SUP01_FIRE' ? 'No discharge, line fault alarm' : o.t.startsWith('HRN') || o.t.startsWith('LMP') ? 'Off' : 'Off: truck brakes, no power', 'SDO-1'])];
w('IO_LIST.csv', io.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')+'\n');
const cond = i => i.t === 'SON01_M' ? `(SPEED_KMH < 1.0) OR (${i.t}_VALID AND ${i.t} >= ${i.min}.0)` : i.max !== undefined ? `${i.t}_VALID AND ${i.t} <= ${i.max}.0` : i.min !== undefined ? `${i.t}_VALID AND ${i.t} >= ${i.min}.0` : i.t, has = e => CAUSES.filter(c => c[2].includes(e)).map(c => `TRIP_${c[0]}`).join(' OR ');
w('SAFETY.st', `(* GENERATED from matrix.js by build.js. IEC 61131-3 structured text.
   Study code. Not compiled on a PLC, not assessed, not certified. The tested version is matrix.js.
   xxx_VALID is FALSE on a broken wire, a value outside 4-20 mA, or a lost message.
   SPEED_KMH comes from the safety encoders, not from the driving computer. *)
FUNCTION_BLOCK FB_TRUCK_SAFETY
VAR_INPUT
${INPUTS.map(i => `  ${i.t} : ${i.max !== undefined || i.min !== undefined ? 'REAL' : 'BOOL'}; ${i.max !== undefined || i.min !== undefined ? `${i.t}_VALID : BOOL; ` : ''}(* ${i.d} *)`).join('\n')}
  FIR01_WIRE_OK : BOOL; (* fire loop intact: tells a real fire from a broken wire *)
  SPEED_KMH : REAL; AREA_CLEAR : BOOL; RESTART_PB : BOOL;
END_VAR
VAR_OUTPUT
${OUTPUTS.map(o => `  ${o.t} : BOOL; (* ${o.d} *)`).join('\n')}
END_VAR
VAR
${INPUTS.map(i => `  TRIP_${i.t} : BOOL; T_${i.t} : TON;`).join('\n')}
  STATE : INT := 0; (* 0 stopped, 1 warning, 2 run *)
  ARMED, FIRE, ALL_OK, ANY_TRIP, RUN, SLOW : BOOL; T_WARN : TON;
END_VAR

(* 1. Each input must stay bad for its filter time before it trips. A trip is latched. *)
${INPUTS.map(i => `T_${i.t}(IN := NOT (${cond(i)}), PT := T#${i.ms}ms); IF T_${i.t}.Q THEN TRIP_${i.t} := TRUE; END_IF;`).join('\n')}
IF NOT FIR01_OK AND FIR01_WIRE_OK THEN FIRE := TRUE; END_IF;
ALL_OK := ${INPUTS.map(i => `(${cond(i)})`).join('\n  AND ')};
ANY_TRIP := ${INPUTS.map(i => `TRIP_${i.t}`).join(' OR ')};
SLOW := SPEED_KMH < 0.5;

(* 2. Restart: standing still, area clear, all inputs healthy, and a fresh press of the button. *)
IF ANY_TRIP THEN STATE := 0; END_IF;
IF NOT RESTART_PB THEN ARMED := TRUE; END_IF;
CASE STATE OF
  0: IF RESTART_PB AND ARMED AND AREA_CLEAR AND ALL_OK AND SPEED_KMH < 0.1 THEN
${INPUTS.map(i => `       TRIP_${i.t} := FALSE;`).join('\n')}
       FIRE := FALSE; ARMED := FALSE; STATE := 1;
     END_IF;
  1: IF NOT AREA_CLEAR THEN STATE := 0; ELSIF T_WARN.Q THEN STATE := 2; END_IF;
END_CASE;
T_WARN(IN := STATE = 1, PT := T#${RESTART.gap}ms);

(* 3. Outputs. Everything is off without power, which means brakes on. *)
RUN := STATE = 2;
PRP01_EN := RUN;
SVB01_REL := RUN;
SPB01_REL := RUN OR (NOT SLOW AND NOT (${has('P')}));
ENG01_RUN := NOT (${has('E')});
SUP01_FIRE := FIRE AND SLOW;
HRN01 := STATE = 1 AND (T_WARN.ET < T#500ms OR (T_WARN.ET >= T#1000ms AND T_WARN.ET < T#1500ms));
LMP01_BLUE := NOT KEY01_RUN AND NOT RUN AND SLOW;
END_FUNCTION_BLOCK
`);
const X = b => b ? '●' : '';
w('README.md', `# Safety controller: I/O, logic and tests

A small, separate controller that can always stop the truck. The driving computer asks to move. **This controller decides whether it may.**

> Study design. Ranges, limits and times are **ASSUMED**. Not compiled on a PLC, not assessed and not certified. ISO 17757 is a starting point, not something this claims to meet.

\`\`\`mermaid
stateDiagram-v2
  [*] --> Stopped: power on
  Stopped --> Warning: still, area clear, all healthy, fresh restart press
  Warning --> Run: two horn blasts, 4 s
  Warning --> Stopped: someone near, or any trip
  Run --> Stopped: any trip
\`\`\`

## Rules
1. **Off is safe.** With no power, the brakes are on.
2. **A broken wire counts as a trip.** So does a 4–20 mA signal outside its range.
3. **A trip stays latched.** The truck never restarts because a fault went away.
4. **Restart needs a fresh press**, so a stuck button cannot start the truck.
5. **The blue lamp needs the key out of RUN and the truck standing still.**
6. **A broken fire-loop wire stops the truck but does not discharge the suppression.**

## Cause and effect

| Input | Cause | Drive power off, service brake | Spring brake at once | Engine off | Fire suppression, once stopped |
|---|---|---|---|---|---|
${CAUSES.map(([t, d, f]) => `| \`${t}\` | ${d} | ${X(true)} | ${X(f.includes('P'))} | ${X(f.includes('E'))} | ${X(f.includes('F'))} |`).join('\n')}

Every cause also applies the spring brake once the truck has stopped.

## Inputs

| Tag | What | Signal | Range | Healthy when | Filter |
|---|---|---|---|---|---|
${INPUTS.map(i => `| \`${i.t}\` | ${i.d} | ${i.sig} | ${i.r} | ${i.ok} | ${i.ms} ms |`).join('\n')}

## Outputs

| Tag | What | Signal | Without power |
|---|---|---|---|
${OUTPUTS.map(o => `| \`${o.t}\` | ${o.d} | ${o.sig} | Off |`).join('\n')}

**Worked example, 4–20 mA.** Brake pressure 130 bar on a 0 to 250 bar transmitter: 4 + 16 × 130 ÷ 250 = **12.3 mA**. Below that for 200 ms, the truck stops. Under 3.6 mA is a broken wire.

## Tests

\`node safety/test.js\`: **${rows.filter(r => r[1]).length} passed, ${rows.filter(r => !r[1]).length} failed**.

| Test step | Pass when |
|---|---|
| Trip each input in turn, at 30 km/h | Power is off and brakes are on within the filter time + 60 ms |
| Break each input wire | Same result |
| Clear the cause without a restart press | Truck stays stopped for 10 s |
| Short glitch, 40 ms under the filter time | No trip |
| Hold the restart button from power on | No start |
| Walk into the area during the horn warning | Start is cancelled |
| 200,000 random scans, fixed seed | Drive power is never on with a stop, key, ladder or fire input open |

The logic was also broken on purpose in six ways. The tests caught all six.

## Remaining risks
- One controller and one program. A real design needs a hazard study, a required performance level and proof of each channel.
- Two brake pressure transmitters are used as "either one trips". That is safe, but one bad transmitter stops production.
- \`AREA_CLEAR\` is a person's judgement plus sensors. Lockout is still needed before anyone approaches.
- The structured text is generated and has not been run on a PLC.

## Files

| File | Job |
|---|---|
| \`matrix.js\` | The one source: inputs, outputs, causes and logic |
| \`test.js\` | The tests above |
| \`build.js\` | Writes this page, \`IO_LIST.csv\` and \`SAFETY.st\` |
`);
console.log('written');
