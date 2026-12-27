# Safety controller: I/O, logic and tests

A small, separate controller that can always stop the truck. The driving computer asks to move. **This controller decides whether it may.**

> Study design. Ranges, limits and times are **ASSUMED**. Not compiled on a PLC, not assessed and not certified. ISO 17757 is a starting point, not something this claims to meet.

```mermaid
stateDiagram-v2
  [*] --> Stopped: power on
  Stopped --> Warning: still, area clear, all healthy, fresh restart press
  Warning --> Run: two horn blasts, 4 s
  Warning --> Stopped: someone near, or any trip
  Run --> Stopped: any trip
```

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
| `ESD01_OK` | Emergency stop pressed | ● | ● | ● |  |
| `RMT01_OK` | Remote stop pressed or radio lost | ● |  |  |  |
| `HB_DRIVE_MS` | Driving computer silent | ● |  |  |  |
| `HB_ROOM_MS` | Control room link lost | ● |  |  |  |
| `BRK01_BAR` | Brake pressure A low | ● | ● |  |  |
| `BRK02_BAR` | Brake pressure B low | ● | ● |  |  |
| `STR01_DEV` | Steering not following | ● |  |  |  |
| `LID00_OK` | LiDAR self-test failed | ● |  |  |  |
| `SON01_M` | Something right in front | ● |  |  |  |
| `FIR01_OK` | Fire in the engine bay | ● |  | ● | ● |
| `LAD01_OK` | Ladder down or gate open | ● |  |  |  |
| `KEY01_RUN` | Lockout key not in RUN | ● | ● | ● |  |

Every cause also applies the spring brake once the truck has stopped.

## Inputs

| Tag | What | Signal | Range | Healthy when | Filter |
|---|---|---|---|---|---|
| `ESD01_OK` | Emergency stop buttons, 4 around the truck, in series | DI 24 V, 2 channels | 0/1 | 1 | 0 ms |
| `RMT01_OK` | Remote emergency stop radio, healthy and not pressed | Safety radio relay, 2 channels | 0/1 | 1 | 0 ms |
| `HB_DRIVE_MS` | Age of the driving computer heartbeat | Ethernet counter | 0 to 10000 ms | at most 300 | 0 ms |
| `HB_ROOM_MS` | Age of the control room heartbeat | Radio counter | 0 to 60000 ms | at most 5000 | 0 ms |
| `BRK01_BAR` | Brake accumulator pressure A | 4–20 mA | 0 to 250 bar | at least 130 | 200 ms |
| `BRK02_BAR` | Brake accumulator pressure B | 4–20 mA | 0 to 250 bar | at least 130 | 200 ms |
| `STR01_DEV` | Steering angle against command | Two encoders, CAN | 0 to 40° | at most 5 | 300 ms |
| `LID00_OK` | LiDAR self-test: window, channels, packets | Safe Ethernet | 0/1 | 1 | 300 ms |
| `SON01_M` | Front sonar distance, while moving over 1 km/h | 4–20 mA | 0.35 to 6 m | at least 2 | 100 ms |
| `FIR01_OK` | Fire detection loop, engine bay | DI 24 V, monitored loop | 0/1 | 1 | 0 ms |
| `LAD01_OK` | Access ladder up and gate closed | DI 24 V, 2 channels | 0/1 | 1 | 0 ms |
| `KEY01_RUN` | Lockout key in RUN, removable only in LOCKED | DI 24 V, 2 channels | 0/1 | 1 | 0 ms |

## Outputs

| Tag | What | Signal | Without power |
|---|---|---|---|
| `PRP01_EN` | Allow drive power | Safety relay | Off |
| `SVB01_REL` | Release service brake | Safety valve | Off |
| `SPB01_REL` | Release spring parking brake | Safety valve | Off |
| `ENG01_RUN` | Allow engine to run | Fuel relay | Off |
| `SUP01_FIRE` | Release fire suppression | Monitored output, energise to act | Off |
| `HRN01` | Horn | DO 24 V | Off |
| `LMP01_BLUE` | Blue lamp: locked out | DO 24 V | Off |

**Worked example, 4–20 mA.** Brake pressure 130 bar on a 0 to 250 bar transmitter: 4 + 16 × 130 ÷ 250 = **12.3 mA**. Below that for 200 ms, the truck stops. Under 3.6 mA is a broken wire.

## Tests

`node safety/test.js`: **79 passed, 0 failed**.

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
- `AREA_CLEAR` is a person's judgement plus sensors. Lockout is still needed before anyone approaches.
- The structured text is generated and has not been run on a PLC.

## Files

| File | Job |
|---|---|
| `matrix.js` | The one source: inputs, outputs, causes and logic |
| `test.js` | The tests above |
| `build.js` | Writes this page, `IO_LIST.csv` and `SAFETY.st` |
