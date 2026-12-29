# Autonomous Haul Truck Simulation

A 3D simulator of a driverless mining truck that runs in a phone or desktop browser. The truck hauls ore from shovel to crusher in a fictional open pit, using LiDAR, radar, ultrasonic sonar, GPS and wheel sensors to find its way among traffic, falling rocks and dust.

It is built for learning and design study: change a sensor, its mounting height or the dust level, and see how the truck's driving changes.

![Haul truck in the pit with the live monitor panel](docs/monitor.jpg)

**What happens when something goes wrong?** Read the [operations guide](docs/OPERATIONS.md): breakdowns, control room steps, people and animals on the road, and mud, rain and dust together.

**Want the full detail?** Read the [technical guide](docs/TECHNICAL.md): architecture, every algorithm, the maths, how to modify it and an A to Z of terms.

## The four parts of this project

| Part | Question it answers | Result |
|---|---|---|
| [3D simulator](#quick-start) | How does the truck drive itself, and what happens when something goes wrong? | 1 contact in 14 simulated hours with LiDAR working |
| [Raw LiDAR detection](lidar/README.md) | Can it find people, trucks, rocks and unknown things from points alone? | 17 of 17 checks passed, including dogs it was never trained on |
| [Safety controller](safety/README.md) | What can always stop the truck, and what must be true before it restarts? | 79 of 79 logic tests passed |
| [Health twin](health-twin/README.md) | How do we catch a failing part early? | Warned 10 to 21 hours before a fixed alarm limit |

All results are from simulation. None of them is evidence that a real system is safe.

![The health twin: a see-through truck and an early brake warning](docs/health-twin.jpg)

## Contents

- [Quick start](#quick-start)
- [What the simulator does](#what-the-simulator-does)
- [The challenge of ore mining](#the-challenge-of-ore-mining)
- [Weather and dust](#weather-and-dust)
- [Hills, ramps and changing altitude](#hills-ramps-and-changing-altitude)
- [How many GPS units](#how-many-gps-units)
- [Sensor set and placement](#sensor-set-and-placement)
- [Protecting the sensors](#protecting-the-sensors)
- [Obstacle and collision avoidance](#obstacle-and-collision-avoidance)
- [Control room, breakdowns and crossings](#control-room-breakdowns-and-crossings)
- [How accurate is it](#how-accurate-is-it)
- [Test results](#test-results)
- [Limits](#limits)
- [Roadmap](#roadmap)
- [References](#references)

## Quick start

```bash
git clone https://github.com/Balakartigeyan/autonomous-haul-truck-simulation-.git
cd autonomous-haul-truck-simulation-
python3 -m http.server 8000
```

Open `http://localhost:8000`. There is no build step. The page needs internet access to load three.js and the fonts.

Run the driving tests without graphics (needs Node.js):

```bash
node test/drive.js        # 15 simulated minutes per scenario
node test/drive.js 15 4   # the same, repeated 4 times
node test/breakdown.js    # every breakdown, from alarm to release
node test/crossing.js 150 # dummies stepping in front of the truck
node test/gps.js          # GPS, height and heading beside the pit walls
node test/sonar.js        # all 10 sonars, and vehicles passing beside the truck
node test/grip.js         # 10 hours of mud, with and without grip estimation
node safety/test.js       # safety controller logic
node health-twin/test/run.js 30   # early warning against fixed limits
```

## What the simulator does

| Tab | Use it to |
|---|---|
| **Monitor** | Watch LiDAR points, sonar distances, position error and the truck's log |
| **Alarms** | Break something, send a dummy across the road, and work through the alarm as the controller |
| **Controls** | Switch sensors off, change weather, GPS noise, traffic and dust, or drop a rock |
| **Sensors** | Choose and mount the main LiDAR, study each device, its wiring and its live tags |
| **Guide** | Read how each step works, with live numbers |

![The pit, haul road and pond from above](docs/pit.jpg)

Choose day, sunset or night in **Controls**. Light changes the picture only: LiDAR, radar and sonar make their own signals.

![Night shift with headlights and light towers](docs/night.jpg)

![What the truck sees through its own sensors](docs/sensor-eye.jpg)

```mermaid
flowchart LR
  A[LiDAR, radar, sonar] --> D[Object tracks]
  B[GPS, wheels, gyro] --> E[Position filter]
  A -->|berms and posts| E
  E --> D
  D --> F[Planner]
  E --> F
  F --> G[Speed and steering]
  H[Sensor health] -->|speed limit or safe stop| F
```

The truck steers from its **estimated** position, never the true one. The position filter is an extended Kalman filter that tracks two map coordinates and heading.

## The challenge of ore mining

A mine haul road is harder for a machine than a public road:

| Challenge | Why it is hard | In the simulator |
|---|---|---|
| The road keeps changing | Benches advance, ramps move and berms are rebuilt, so yesterday's map may be wrong | Fixed road. Rocks appear at random |
| Size and momentum | A loaded truck needs a long distance to stop and cannot swerve | 220 t payload, slower when loaded |
| Blind areas | The truck body hides people and small vehicles close to it | Blind ring calculated from LiDAR height and view |
| Mixed traffic | Water carts, graders, dozers and light vehicles share the road | Up to 8 other driverless machines |
| Few landmarks | No lane lines, kerbs or signs to follow | Uses berms and reflector posts |
| Pit walls | Walls block and reflect satellite signals | GPS error that drifts, set from 0 to 8 m |
| Dust, rain, mud and fog | Hide targets, coat sensors and reduce grip | Changes by itself, or fixed by you |
| Steep ramps | Change braking distance, sensor view and position | 35 m climb with grades up to 16% |

## Weather and dust

Conditions change within minutes: a dry road gets dusty as traffic builds, the water cart makes it wet, then rain turns it to mud. A safe truck measures the conditions and adjusts. It does not rely on one fixed setting.

| Condition | LiDAR | Radar | Sonar | GPS | Grip | Sensible response |
|---|---|---|---|---|---|---|
| Dry and clear | Good | Good | Good | Good | Good | Normal speed |
| Airborne dust | False returns, shorter range | Little affected | Works at short range | Unaffected | Good | Slow to match usable range, call the water cart |
| Rain | Some loss, drops on window | Little affected | Noise from heavy rain | Mostly unaffected | **Reduced** | Lower speed, longer gaps |
| Mud | Window blocked | Degrades if the cover is coated | Blocked if caked | Unaffected | **Poor** | Clean sensors, stop if grip is unknown |
| Fog | Strongly reduced | Little affected | Works at short range | Unaffected | Slightly reduced | Slow or stop |

Published work supports this split between LiDAR and radar. A review of earlier experiments reports that dust weakens LiDAR far more than radar and can hide objects completely, and that dense fog can cut LiDAR range to about 25 m [[1]](#references). Laboratory tests on two common LiDAR models found both false returns from the dust cloud and fewer points from the real target behind it [[2]](#references). Dust is a big enough problem in mining to have its own public LiDAR dataset [[3]](#references) and dedicated filtering methods [[4]](#references).

**In the simulator:** weather cycles through dry, dusty, rain, mud and fog in about four minutes, or you can hold one condition.

| Effect | How it is modelled |
|---|---|
| LiDAR range | Cut by dust, fog, rain and dirty windows |
| False returns | Added by dust, fog and rain |
| Dirty windows | Dirt builds up fastest in mud. A washer and air knife clean them automatically |
| Road grip | About 0.60 dry, 0.38 wet and 0.27 muddy. These are teaching values, not measurements |
| Grip estimate | The truck works from a delayed, noisy value that stands in for a wheel-slip measurement, not from the exact grip |
| Radar | Still sees vehicles in every condition, but not rocks reliably, so it never raises the speed limit |

![Rain: wet road and shorter LiDAR range](docs/rain.jpg)

![Fog: LiDAR range drops sharply](docs/fog.jpg)

![Heavy dust: shorter LiDAR range and reduced speed](docs/dust.jpg)

**Rules used for speed:** the truck must be able to stop inside the distance it can currently see, and within 40 m, using the grip it estimates and the steepest downhill in the next 60 m.

## Hills, ramps and changing altitude

Latitude, longitude and height all change as the truck climbs out of the pit. Height matters most, for four reasons.

**1. Braking distance grows downhill.** Gravity works against the brakes. This table assumes 40 km/h, 0.5 s reaction time and brakes that give 2.6 m/s² on level ground:

| Downhill grade | Effective braking | Stopping distance |
|---|---|---|
| Level | 2.60 m/s² | 29 m |
| 8% | 1.82 m/s² | 40 m |
| 10% | 1.62 m/s² | 44 m |
| 16% | 1.05 m/s² | 64 m |

These are calculated values. Replace the braking rate with a loaded brake test from the real truck.

**2. The LiDAR looks at the wrong place.** Before a crest, the beams pass over the road beyond it. At the bottom of a ramp, the rising road fills the view and shortens it. Slow down at both, and correct beams for pitch before deciding what is ground and what is an obstacle.

**3. The GPS antenna moves sideways from the truck's ground position.** With an antenna 5.1 m up, a 10% grade shifts it about 0.5 m horizontally, and a 16% grade about 0.8 m. Pitch and roll from the inertial unit are needed to correct this.

**4. GPS height is weaker than GPS position.** Satellites are only overhead, never below, so height error is usually larger. Check it against the mine's terrain model. Convert latitude, longitude and ellipsoid height to the mine grid and the mine's height datum once, in one place. Mixing datums can create height errors of many metres.

**In the simulator:** the road climbs 35 m, the truck pitches with the road and the LiDAR beams tilt with it. Gravity adds to or takes away from braking, and the truck looks 60 m ahead for downhill sections. The position filter does not estimate height yet.

## How many GPS units

**Recommended for one truck: one RTK receiver with two antennas.**

| Item | Quantity | Purpose |
|---|---|---|
| RTK GNSS receiver with built-in inertial unit | 1 per truck | Position, heading, pitch and roll |
| Antennas | 2 per truck, about 6 m apart across the front deck | Heading even when the truck is standing still |
| Base station | 1 per site, 2 for redundancy | Sends corrections to every truck |
| Second receiver | Optional | Only if the risk assessment calls for redundancy |

A receiver of this class gives centimetre-level RTK position and about 0.15° heading with two antennas [[5]](#references).

More GPS units do not fix a blocked sky. Two receivers beside the same pit wall lose the same satellites. As a pit deepens, its walls block more of the signal [[6]](#references), so the better backup is a **different kind** of sensor: LiDAR against berms and reflector posts, wheel speed and a gyro.

**In the simulator:** one GPS position with adjustable, drifting error stands in for the whole receiver. Heading from the antenna pair is included with about 1° of error. Separate errors for each antenna are not modelled.

### Seeing vehicles beside the truck

The first side sonars reached 6 m, but vehicles in the next lane mostly pass 6 to 8 m away. In one test hour they saw 17 of 102 passes. The sides now use a 10 m type. In `node test/sonar.js 3` they saw all 271 vehicles that passed within 9.5 m, on both sides.

The longer range has a price: these units cannot measure closer than 0.8 m and read more slowly, so the corner LiDARs cover the area right beside the truck.

### GPS beside the pit walls

The simulator works out how much sky each antenna can see past the pit walls. Hidden sky means a bigger error and lost fixes. Each antenna has its own error, and heading comes from the pair. Output of `node test/gps.js`, one hour, fixed seed:

| Sky view | GPS error | Fixes lost | Truck's own error | GPS height error | Truck's own height error | Heading error |
|---|---|---|---|---|---|---|
| Under 86% | 4.2 m | 0% | 0.27 m | 4.1 m | 0.16 m | 0.14° |
| Between | 3.8 m | 0% | 0.18 m | 3.8 m | 0.17 m | 0.13° |
| Over 95% | 1.5 m | 0% | 0.17 m | 1.5 m | 0.21 m | 0.12° |

The truck's own position stays steady because LiDAR measures the berms. How strongly hidden sky affects GPS is an assumption.

## Sensor set and placement

Positions are measured from the truck centre at ground level: X forward, Y left, Z up, in metres. The truck is 13 m long, 7.5 m wide and 6.5 m high.

| Sensor | Qty | Position (X, Y, Z) | Range | Job |
|---|---|---|---|---|
| Main LiDAR | 1 | 5.4, 0, 7.4 | 35, 90 or 200 m on a dark target | Trucks, berms, rocks, posts |
| Corner LiDAR | 4 | ±6.3, ±3.6, 2.4 | 35 m as set here | Fills the blind ring |
| Radar, 77 GHz | 2 | ±6.6, 0, 2.0 | 150 m as set here | Vehicles through dust, direct speed |
| Ultrasonic sonar | 10 | Front 3, rear 3, sides 4, at 0.9 high | 0.35 to 6 m front and rear, [0.8 to 10 m](https://www.pepperl-fuchs.com/en-au/products-gp25581/56474) at the sides | Docking, reversing, tight gaps, vehicles passing beside |
| GNSS antenna | 2 | 4.4, ±3.0, 5.1 | – | Position and heading |
| Inertial unit | 1 | 0, 0, 2.1 | – | Turn rate and tilt |
| Wheel speed and steering | 6 | Wheels and steering linkage | – | Distance travelled, actual wheel angle |
| Payload and tray angle | 5 | Suspension struts and tray hinge | – | Load, and tray is down |

![Choosing and mounting the main LiDAR](docs/placement.jpg)

### Choosing the main LiDAR

| Type | Vertical view | Range on dark target | Ground hidden ahead at 7.4 m high |
|---|---|---|---|
| Wide | 90° | 35 m | 6 m |
| **Medium (default)** | 45° | 90 m | 17 m |
| Long | 22.5° | 200 m | 36 m |

`hidden ground = mounting height ÷ tan(lowest beam angle) − distance from sensor to bumper`

Medium suits this truck: it sees well past the 29 m level stopping distance, and the corner units cover what it hides.

![Sensor positions on the truck](docs/devices.jpg)

## Protecting the sensors

This section is practical design guidance. Adapt it to the site and the device manuals.

| Threat | Protection | How to detect a problem |
|---|---|---|
| Fine ore dust on LiDAR windows | Air knife with clean, dry air. Washer jet, then air. Mount above the tyre dust line where possible | Return rate falls while the scene is unchanged |
| Mud and spray | Deflector plates, mud flaps, corner units set back behind the bumper line | One sector goes blank, or radar reports a blocked cover |
| Falling ore while loading | Keep sensors clear of the tray and shovel path. Steel guard outside the field of view | Sudden change in sensor angle or a lost device |
| Vibration and shock | Stiff bracket, tuned so it does not resonate with the engine. Locking fasteners and witness marks | Points no longer line up with the neighbouring sensor |
| Water and pressure washing | IP69K devices where offered, sealed connectors facing down, drip loops, no direct jet on seals | Insulation fault, or readings that drift after washing |
| Heat and sun | Sun shade, airflow, and space from exhaust and retarder grids | Internal temperature alarm |
| Electrical noise and surges | Fuse each device, single-point shield earth, route away from drive cables, surge protection | Lost packets, or 4–20 mA signals outside the valid range |
| Lightning | Follow the site storm procedure. Bond masts and antennas | Inspect after every storm |

**Cleaning.** Laboratory studies of LiDAR windows tested combined washer and air cleaning on dust and other dirt [[7]](#references), and found that cleaning improves with washer pressure and spray time [[8]](#references). Never dry-wipe a dusty window: ore dust can scratch it.

**Suggested inspection plan** (a starting point, to be adjusted from site history):

| When | Check |
|---|---|
| Start of shift | Clean windows, look for damage, confirm all sensors online |
| Weekly | Washer tank and nozzles, bracket bolts, cable rub points |
| Monthly | Calibration check against fixed targets, connector inspection |
| After an impact or bracket work | Full recalibration before autonomous running |

**Fail-safe behaviour matters as much as hardware.** In the simulator, losing sonar or the corner LiDARs lowers the speed limit, losing all LiDAR means a crawl on sonar, and losing LiDAR and sonar means a full stop.

## Obstacle and collision avoidance

### How this truck avoids a collision

1. **Detect.** LiDAR, radar and sonar report objects. Each becomes a track with position and speed.
2. **Predict.** Crossing vehicles are projected a few seconds ahead.
3. **Choose.** Keep left, follow, give way, move over, steer round a rock, or stop.
4. **Limit speed.** Never drive faster than the truck can stop within what it sees, on this slope and with this grip.
5. **Last defence.** Front sonar brakes for anything directly ahead.
6. **Recover.** If it is too close to steer round, reverse using the rear sensors. If still blocked, report it for clearing.

### What published studies and incidents teach

| Source | Finding | Design lesson |
|---|---|---|
| WorkSafe WA, Report 226 [[9]](#references) | An autonomous truck at about 40 km/h hit a manned water cart. The driver did not know the truck's planned path, and the truck could not react in time | Share planned paths with every vehicle. Detection alone is not enough |
| Jimblebar mine, 2019 [[10]](#references) | Two autonomous trucks collided after heavy rain. The operator said they lost traction | Measure grip and slow down when the road is wet |
| Curtin University, 998 incidents [[11]](#references) | Road conditions were the most common hazard for automated trucks. Driver awareness was the most common for manual trucks | Automation changes the risk. It does not remove it |
| NIOSH, United States [[12]](#references) | Haul trucks were involved in 54 fatal accidents from 2005 to 2021. Detection must be proven with realistic targets | Test against a person-sized dummy, a light vehicle, a berm and heavy equipment |

### Standards to start from

- **ISO 17757:2019**, safety of autonomous and semi-autonomous earth-moving and mining machines [[13]](#references)
- **Safe Mobile Autonomous Mining in Western Australia**, code of practice [[14]](#references)

## Control room, breakdowns and crossings

![A person-sized dummy on the road and the alarm in the control room](docs/crossing.jpg)

| Event | Truck | Control room |
|---|---|---|
| Breakdown | Stops, or parks on the next flat place | Acknowledge, lock out, repair, check area, release |
| Radio lost | Stops by itself | Server raises the alarm after 5 s of silence |
| Person or child | Stops at once, with every machine within 150 m | Checks cameras, then releases |
| Animal | Stops at once | Informed. Truck continues when the road is clear |
| Mud, rain and dust together | Slows, then parks | Releases when the road is safe |

People and animals are test dummies. In a hard test, where a dummy steps out 5 to 40 m ahead and freezes, the truck stopped in time in **79%** of trials on a dry road and **98%** in mud, rain and dust together. It does better in bad weather only because it drives more slowly. Beyond 20 m it nearly always stops. Under 10 m on a dry road it usually cannot. The LiDAR in this test sees people only as often as the [raw-point detector](lidar/README.md) really did.

These are simulator figures, not real-world probabilities. See the [operations guide](docs/OPERATIONS.md) for the full tables, the published evidence and the limits.

## How accurate is it

There is **no single accuracy percentage** for the whole simulator. Each part was measured on its own, and the parts are not equally proven.

**Level 1. Checked against published figures**

| Part | Model | Published |
|---|---|---|
| Loaded weight, Cat 793 case study | 404,079 kg | [404,000 kg](https://www.cat.com/en_ID/products/new/equipment/off-highway-trucks/mining-trucks/116620.html) |
| Speed on a 10% ramp | 12.2 km/h, assuming 2% rolling resistance | [11.7 to 12.9 km/h](https://www.zeppelin.cz/fileadmin/helios_files/JPG/ToM/OHT/793/793_AEHQ8437-01_Product_Brochure_2024.pdf) |

**Level 2. Measured against the simulator's own truth**

| Part | Accuracy | Condition | Test |
|---|---|---|---|
| Truck position | 0.19 m mean error, 0.6 m at worst | Dry, raw GPS error 3 m | `test/drive.js` |
| Truck position | 0.40 m mean error, 3.2 m at worst | Heavy dust | `test/drive.js` |
| Heading | 0.12° to 0.14° mean error | Dry | `test/gps.js` |
| Height | 0.16 to 0.21 m mean error | Dry | `test/gps.js` |
| Sonar distance | Within 0.05 m | All 10 units, test target | `test/sonar.js` |
| Vehicles passing within 9.5 m | 271 of 271 seen by the side sonar | 3 hours of traffic | `test/sonar.js` |
| People found by LiDAR | 299 of 300 | Dry, 13 to 30 m ahead | `lidar/evaluate.py` |
| People found by LiDAR | 174 of 176 | Heavy dust, 13 to 30 m ahead | `lidar/evaluate.py` |
| People found by LiDAR | 76% | **Fog, 3 to 13 m ahead: the weakest case** | `lidar/evaluate.py` |
| Stops in time for a sudden crossing | 79% | Dry, 5 to 40 m ahead | `test/crossing.js` |

**Level 3. Not checked against a real mine**

- Sensor noise, dust, grip, how pit walls disturb GPS, alarm limits and repair times are engineering estimates.
- No real LiDAR recording or truck log has been used. Real results would be worse.

So the simulator is good for learning, comparing ideas and finding design mistakes. It is not proof that a real truck is safe.

## Test results

Output of `node test/drive.js 15 4`: four 15-minute runs per scenario, one hour of simulated driving each. Traffic and rocks are random, so results vary between runs.

| Scenario | Trips | Contacts | Slides | Raw GPS error | Fused error, mean | Fused error, max |
|---|---|---|---|---|---|---|
| Normal: GPS noise 3 m, 6 machines | 22 | 0 | 0 | 3.0 m | 0.19 m | 0.6 m |
| GPS noise 8 m, 8 machines | 22 | 0 | 0 | 8.1 m | 0.19 m | 0.5 m |
| GPS off | 22 | 0 | 0 | off | 0.19 m | 0.6 m |
| Heavy dust | 8 | 0 | 0 | 3.1 m | 0.40 m | 3.2 m |
| Heavy dust, radar off | 8 | 0 | 0 | 3.2 m | 0.43 m | 3.2 m |
| Rain | 22 | 0 | 3 | 3.0 m | 0.19 m | 0.6 m |
| Mud | 20 | 0 | 3 | 3.0 m | 0.18 m | 0.5 m |
| Mud, truck assumes dry grip | 21 | 1 | 9 | 3.0 m | 0.20 m | 0.5 m |
| Fog | 15 | 0 | 0 | 3.2 m | 0.18 m | 1.2 m |
| Mud, rain and dust together | 0 | 0 | 0 | 3.9 m | 0.13 m | 0.3 m |
| Weather changing by itself | 20 | 0 | 0 | 3.2 m | 0.19 m | 0.6 m |
| Long-range LiDAR (22.5°) | 22 | 0 | 0 | 3.1 m | 0.19 m | 0.5 m |
| Wide LiDAR (90°, 35 m) | 9 | 0 | 0 | 3.2 m | 0.30 m | 1.9 m |
| Sonar off | 20 | 0 | 0 | 3.3 m | 0.19 m | 0.5 m |
| LiDAR off, creep on sonar | 4 | 2 | 0 | 3.3 m | 0.79 m | 2.6 m |
| LiDAR and sonar off | 0 | 0 | 0 | 4.2 m | 1.20 m | 2.7 m |

"Contacts" counts touches with vehicles, rocks or berms. "Slides" counts hard braking beyond the available grip. "Fused error" is how far the truck's own position estimate is from the truth.

What the numbers show:

- **GPS noise barely matters while LiDAR works.** Raising GPS noise from 3 m to 8 m, or losing GPS, left the mean error near 0.2 m, because the berms and reflector posts hold the truck in place.
- **Dust costs the most production.** Trips fell from 22 to 8, because the truck slows to match what it can see.
- **Estimating grip reduces sliding.** One hour is too short to judge, so `node test/grip.js` runs 10 hours of mud with the same seeds. The truck that estimates grip slid 43 times. The one that assumes a dry road slid 157 times, for 9% more trips.
- **With LiDAR working there was 1 contact** in 14 simulated hours. That one came in the test where the truck wrongly assumes a dry road in mud. Before the last sonar change, 34 more hours with fixed seeds had none. Contacts are rare, but still possible.
- **Mud, rain and dust together stop haulage.** The truck parks and waits. That is the intended result.
- **Sonar alone is not enough.** With LiDAR off there were 2 contacts. On a real truck, losing all LiDAR should mean a controlled stop.

## Limits

- The mine is fictional and does not represent any real site or company.
- This is a teaching and design aid, **not** a safety-certified system. Do not use it to approve real equipment.
- For people and animals, the 3D truck uses the hit rates measured by the [Python detector](lidar/README.md). It does not run that program live. Vehicles and rocks still come with their identity.
- For speed on phones, it draws 16 LiDAR beams, caps LiDAR at 140 m and limits radar to 150 m.
- Grip values are teaching values. Other machines slow down in bad weather but never slide.
- Trees, buildings, signs, light towers and the pond are decoration. The sensors do not see them, and they stand clear of the road.
- Radio delays are not simulated. Dummies stand in for people and are recognised far more easily than real people.
- The [safety controller](safety/README.md) is tested as separate logic. It is not wired into the 3D truck and has not run on a PLC.
- Radar and thermal detection figures are assumptions. Controller and repair times are fixed and shorter than real ones.
- Product figures come from public datasheets and are examples. Check current datasheets before buying.

## Roadmap

- [x] Weather that changes by itself: dust, rain, mud, fog and road grip ([#1](../../issues/1))
- [x] Gravity in braking, and slower speed on downhill ramps ([#2](../../issues/2))
- [x] Height estimation and two separate GPS antennas ([#3](../../issues/3))
- [x] Satellite blockage that depends on pit wall position ([#4](../../issues/4))
- [x] Object detection from raw LiDAR points in Python ([#5](../../issues/5))
- [x] Safety PLC logic and I/O list ([#6](../../issues/6))

## Project files

| File | Purpose |
|---|---|
| `index.html` | Page layout and text |
| `sim.js` | Road, terrain, sensors, position filter, planner and traffic. No graphics |
| `sensors.js` | Sensor register: type, position, wiring, calibration and faults |
| `scenery.js` | Ground, road and sky materials, time of day, and the decorative mine site |
| `room.js` | Alarms tab: truck state, controller steps and test buttons |
| `view.js` | Machines, camera, lights and control panel |
| `test/drive.js` | Driving tests without graphics |
| `test/crossing.js`, `test/breakdown.js` | Tests for dummies on the road and for breakdowns |
| `lidar/` | Finds trucks, people, rocks and unknown objects in raw LiDAR points, with a full test report |
| `safety/` | Safety controller: I/O list, cause and effect, structured text and tests |
| `health-twin/` | See-through truck with six faults and early warning, a Cat 793 case study |
| `test/gps.js`, `test/grip.js`, `test/sonar.js` | GPS, grip and sonar tests with fixed seeds |
| `docs/OPERATIONS.md` | Breakdowns, crossings, combined weather and real-world evidence |
| `docs/TECHNICAL.md` | Full technical guide to the code |

## References

1. Heinzler et al., [Weather Influence and Classification with Automotive Lidar Sensors](https://arxiv.org/pdf/1906.07675)
2. [Modelling of LIDAR sensor disturbances by solid airborne particles](https://arxiv.org/pdf/2105.04193)
3. [LiDARDustX: a LiDAR dataset for dusty environments](https://arxiv.org/abs/2505.21914v1)
4. [Algorithm for Point Cloud Dust Filtering of LiDAR for Autonomous Vehicles in Mining Area](https://mdpi.com/2071-1050/16/7/2827)
5. [Septentrio AsteRx SBi3 Pro+](https://www.septentrio.com/en/products/gnss-receivers/gnss-ins-ruggedized-boxes/asterx-sbi3-pro-plus) and its [published accuracy](https://defenseadvancement.com/company/septentrio/asterx-sbi3-pro-gnss-receiver)
6. [GPS for Open-Pit Mining](https://www.globalspec.com/reference/66288/203279/10-6-gps-for-open-pit-mining), in *Introduction to GPS*, second edition
7. Son et al., [Experimental Analysis of Various Blockage Performance for LiDAR Sensor Cleaning Evaluation](https://www.mdpi.com/1424-8220/23/5/2752)
8. Son et al., [Examining the Optimization of Spray Cleaning Performance for LiDAR Sensor](https://doi.org/10.3390/app14188340)
9. WorkSafe WA, [Mines Safety Significant Incident Report No. 226](https://worksafe.wa.gov.au/publications/mines-safety-significant-incident-report-no-226-collision-between-autonomous-haul)
10. Mining.com, [BHP blames heavy rains for autonomous trucks crash](https://mining.com/bhp-blames-heavy-rains-autonomous-trucks-crash)
11. Curtin University, [From truck driver awareness to obstacle detection](https://zenodo.org/records/6790736)
12. NIOSH, [Validation of Targets for Use in Evaluating Haul Truck Collision Warning and Avoidance System Detection Performance](https://stacks.cdc.gov/view/cdc/215732)
13. [ISO 17757:2019](https://www.iso.org/standard/76126.html)
14. [Safe Mobile Autonomous Mining in Western Australia](https://www.dmp.wa.gov.au/Documents/Safety/MSH_COP_SafeMobileAutonomousMiningWA.pdf)

Sensor datasheets: [Ouster OS1](https://ouster.com/products/hardware/os1), [Ouster OS2](https://store.clearpathrobotics.com/products/os2-rev-7), [Ouster range summary](https://jkk-research.github.io/latest/wiki/ouster/), [ARS540 radar](https://www.aumovio.com/en/solutions/driver-assistance/automated-assisted-driving/radar-technology/ars540.html), [UC6000 ultrasonic](https://files.pepperl-fuchs.com/online-catalogs/911360/files/assets/basic-html/page670.html).

## Author

**Balakartigeyan Anbalagan** · [GitHub](https://github.com/Balakartigeyan) · [LinkedIn](https://linkedin.com/in/balakartigeyan)

Released under the [MIT License](LICENSE).
