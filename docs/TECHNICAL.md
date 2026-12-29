# Technical guide

How the autonomous haul truck simulator works, from the first line of code to the last. Each section gives the idea first, then the code that does it, then the numbers you can change.

Every function named here can be found by searching for its name. Unless stated otherwise, it is in `sim.js`.

## Contents

**Foundations:** [1. Architecture](#1-architecture) · [2. The main loop](#2-the-main-loop) · [3. Units and coordinates](#3-units-and-coordinates) · [4. Road and terrain](#4-road-and-terrain) · [5. Machines and traffic](#5-machines-and-traffic)

**Sensing:** [6. Weather and grip](#6-weather-and-grip) · [7. Ray casting](#7-ray-casting) · [8. LiDAR](#8-lidar) · [9. Radar](#9-radar) · [10. Sonar](#10-sonar) · [11. GPS, wheels and gyro](#11-gps-wheels-and-gyro)

**Thinking:** [12. Position filter](#12-position-filter) · [13. Object tracking](#13-object-tracking) · [14. Planner](#14-planner) · [15. Speed limits and safe stop](#15-speed-limits-and-safe-stop)

**Acting:** [16. Steering, braking and physics](#16-steering-braking-and-physics) · [17. Haul cycle](#17-haul-cycle) · [18. Drawing and control panel](#18-drawing-and-control-panel)

**Reference:** [19. Settings and state](#19-settings-and-state) · [20. Signal tags](#20-signal-tags) · [21. How to change things](#21-how-to-change-things) · [22. Testing and debugging](#22-testing-and-debugging) · [23. What the truck is told](#23-what-the-truck-is-told) · [24. Known weaknesses](#24-known-weaknesses) · [25. From simulator to real truck](#25-from-simulator-to-real-truck) · [26. A to Z](#26-a-to-z)

---

## 1. Architecture

Plain JavaScript with no build step. The simulation never touches the screen, so it can also run in Node.js for testing.

| File | Job | Depends on |
|---|---|---|
| `sim.js` | Everything that happens: world, sensors, decisions, movement. Creates the global `Sim` | Nothing |
| `sensors.js` | Text and positions for the Sensors tab: `SENSORS`, `WIRING`, `COMMISSION` | Nothing |
| `room.js` | Alarms tab. Reads `S.alarms` and `S.ops`, calls `advance`, `breakdown` and `cross` | `sim.js` |
| `scenery.js` | Ground, road, water and sky materials, time of day, mesh merging, site buildings and plants | three.js, `sim.js` |
| `view.js` | Machines, camera, lights, control panel, frame loop | three.js and all the files above |
| `index.html` | Page layout, styles and fixed text | All of the above |
| `test/drive.js` | Runs `sim.js` without graphics and prints a results table | Node.js |

```mermaid
flowchart TB
  subgraph SIM["sim.js"]
    W[weather] --> SE[sensors]
    T[traffic and rocks] --> SE
    SE --> F[position filter]
    SE --> K[object tracks]
    F --> K
    F --> P[planner]
    K --> P
    P --> C[steering and braking]
    C --> TR[true truck position]
    TR --> SE
  end
  SIM -->|state S, points L| VIEW["view.js"]
  SIM --> TEST["test/drive.js"]
  VIEW -->|settings| SIM
```

**The key idea is two trucks.** `ego` is where the truck really is. `est` is where the truck *thinks* it is. The controller steers from `est`, physics moves `ego`, and the gap between them is `S.estErr`.

## 2. The main loop

`Sim.step(dt)` advances the world. It is always called with `dt = 1/30` s, so results do not depend on screen speed. One step takes under 1 ms on a desktop processor.

| Order | What happens | Function |
|---|---|---|
| 1 | Update weather, grip and window dirt | `weather` |
| 2 | Add or remove machines to match the slider | `fitTraffic` |
| 3 | Drop a rock every 38 to 63 s, remove old ones | `dropRock` |
| 4 | Move every other machine, using true positions | `plan`, `station`, `place` |
| 5 | Predict and correct our truck's position | `localise` |
| 6 | Run LiDAR, radar and sonar | `lidar`, `radar`, `sonar` |
| 7 | Move tracks forward, forget old ones | in `step` |
| 8 | Set the speed limit and check for a safe stop | in `step` |
| 9 | Choose path and speed | `plan`, `station` |
| 10 | Emergency checks: sonar brake, reversing, blocked road | in `step` |
| 11 | Apply grip, slope, steering and movement | in `step` |
| 12 | Check contacts, save error history | in `step` |

Sensors run at their own rates inside this loop:

| Sensor | Rate |
|---|---|
| Main and corner LiDAR | 5 turns a second |
| GPS | 5 fixes a second |
| Radar | 10 times a second |
| Sonar | 10 times a second |
| Wheels and gyro | Every step, 30 times a second |

In the browser, `loop` in `view.js` collects real time and runs as many fixed steps as needed, up to 10 per frame. This keeps slow phones from falling further and further behind.

## 3. Units and coordinates

Metres, seconds and radians everywhere. km/h and degrees appear only on screen.

| System | Axes | Used for |
|---|---|---|
| **World** | `x`, `z` on the ground, `y` up | True and estimated positions |
| **Road** | `s` along the road, `d` metres left of centre | Planning, traffic, contacts |
| **Truck** | `f` forward, `l` left | Sensor mounting and sensor readings |

A machine with heading `a` faces `(sin a, cos a)` in `(x, z)`. Positive steering turns left.

Conversions:

| Function | Converts |
|---|---|
| `at(s)` | Road distance → point, direction and grade on the centre line |
| `pos(s, d)` | Road position → world position |
| `project(x, z, hint, span)` | World position → road position. `hint` limits the search to nearby road, which makes it fast |
| `dS(a, b)` | Shortest signed distance between two points on the loop |

`dS` matters because the road is a loop: position 840 and position 5 are only 9 m apart, not 835 m.

Each machine plans in **its own** forward and left frame. `view(o, s, dir)` flips the signs for machines driving the other way, so one planner serves everyone.

## 4. Road and terrain

### Road

Eleven control points in `P` (x, z, height) are joined by a smooth Catmull-Rom curve (`cat`), then resampled so that one array entry equals one metre.

| Property | Value |
|---|---|
| Length | 844 m loop |
| Height range | about 35 m |
| Steepest climb, in haul direction | 13% |
| Steepest descent | 16% |
| Half width, `HALF` | 14 m |
| Lane centre, `LANE` | 6.5 m left of centre |
| Shovel, crusher | s = 0 and s = 397 |
| Service road crossings, `CROSS` | s ≈ 64 and s ≈ 470 |

### Terrain

| Function | Result |
|---|---|
| `base` | The pit without a road: stepped benches 8.5 m high, plus noise and distant hills |
| `terrain` | `base` with the road cut into it. Used for the 3D mesh |
| `bermY` | Safety berm profile, 2.2 m high, from 14 to 18.5 m off centre |
| `gapAt` | Openings in the berm where service roads cross |
| `ground` | Height at any point, including berms. This is what the sensors hit |

`ground` reads a 1 m grid built once at start. Sensor rays ask for ground height hundreds of thousands of times a second, so a lookup table is needed instead of the full formula.

### Reflector posts

26 posts stand on alternating berms, about 32 m apart. They act as surveyed landmarks: the truck knows their exact map positions.

## 5. Machines and traffic

`TYPES` lists up to 8 other machines in the order the traffic slider adds them.

| Order | Machine | Movement | Top speed |
|---|---|---|---|
| 1 | Water cart | Oncoming | 22 km/h |
| 2 | HT-02 | Same way, hauls ore | 32 km/h |
| 3 | Survey rover | Crosses at crossing 1 | 14 km/h |
| 4 | Grader | Oncoming | 16 km/h |
| 5 | Dozer | Crosses at crossing 2 | 11 km/h |
| 6 | HT-03 | Same way, hauls ore | 34 km/h |
| 7 | Fuel tanker | Oncoming | 25 km/h |
| 8 | HT-04 | Same way, hauls ore | 31 km/h |

Other machines use the same `plan` function, but with **true** positions, and they follow the road like a train on rails. Only HT-01 has real sensing, position error and steering physics.

Crossing machines wait at the edge, start only if no vehicle is within 27 m along the road, and back out if blocked for 8 s.

## 6. Weather and grip

`weather(dt)` moves each condition gradually toward a target, so nothing changes in one jump. In automatic mode, `CYCLE` runs dry 45 s, dusty 50 s, rain 60 s, mud 50 s and fog 40 s.

| Value in `S.wx` | Meaning, 0 to 1 | Time to build up | Time to fade |
|---|---|---|---|
| `dust` | Airborne dust | 6 s | 5 s |
| `rain` | Falling rain | 6 s | 6 s |
| `fog` | Fog | 9 s | 9 s |
| `wet` | Wet road | 10 s | 22 s |
| `mud` | Mud on the road | 16 s | 22 s |
| `dirt` | Dirt on LiDAR windows | Depends on mud and dust | Cleared by the washer |

These are time constants: after one of them, about 63% of the change has happened.

### Grip

`friction()` blends from 0.60 (dry) to 0.38 (fully wet) and then toward 0.27 (fully muddy). `usable(mu)` is the braking the planner counts on: the smaller of the brake system limit and 75% of tyre grip.

$$a_{usable} = \min(2.6,\ 0.75\,\mu\,g)$$

Slope is then added. Downhill is negative:

$$a_{net} = a_{usable} + g\,\sin(\arctan(grade))$$

`planB` takes the worst value over the next 60 m and keeps 65% of it as a comfortable planning rate, `B`, capped at 1.7 m/s².

| Road | Grade | Usable braking | Net braking | Planning rate `B` | Speed limit from grip |
|---|---|---|---|---|---|
| Dry, μ 0.60 | Level | 2.60 | 2.60 | 1.69 | 42 km/h |
| Dry, μ 0.60 | −10% | 2.60 | 1.62 | 1.06 | 33 km/h |
| Dry, μ 0.60 | −16% | 2.60 | 1.05 | 0.68 | 27 km/h |
| Rain, μ 0.33 | −16% | 2.43 | 0.88 | 0.57 | 24 km/h |
| Mud, μ 0.27 | Level | 1.99 | 1.99 | 1.29 | 37 km/h |
| Mud, μ 0.27 | −16% | 1.99 | 0.44 | 0.28 | 17 km/h |

**What this shows:** slope costs more than rain. A wet road alone (μ 0.38) does not reduce normal braking, because the brake system limit of 2.6 m/s² is reached first.

### Window dirt

Dirt builds fastest in mud. At 55% the washer runs for 2.6 s. Full dirt would cut LiDAR range by 35%.

## 7. Ray casting

Every laser beam and sonar ping is a straight line that asks one question: *what do I hit first?*

**`hitBox`** tests a machine or rock as a box. It turns the ray into the box's own frame, finds where it enters and leaves between the front and back and between the left and right faces, then checks height. A beam that passes over the front edge can still land on the roof.

**`cast`** tests all nearby boxes, then walks along the ray against `ground`. Steps grow with distance, because precision matters less far away. When a step ends below ground, the hit point is found by interpolating between the last two steps.

The result has a `kind`:

| Code | Meaning | Colour in Sensor eye |
|---|---|---|
| 0 | Nothing within range | Not drawn |
| 1 | Ground | Dark teal |
| 2 | Fixed structure | Blue |
| 3 | Machine or rock | Yellow |
| 4 | False return from dust, rain or fog | Grey |
| 5 | Berm or wall, more than 0.6 m above the road | Bright cyan |

## 8. LiDAR

### Main unit

| Property | Value |
|---|---|
| Beams drawn | 16 vertical × 240 directions per turn |
| Turn rate | 5 per second |
| Rays, main and corners | 4,704 per turn, 23,520 per second |
| Mounting | 5.4 m ahead of truck centre, 7.4 m high (adjustable 4 to 9 m) |
| Range noise | 3 cm standard deviation |

Beam angles (`elev`) are packed closer together near the horizon, where a small angle covers a long stretch of road.

**Hidden ground.** The lowest beam meets the ground at a distance set by height and angle. `blind()` calculates it:

$$ring = \frac{height}{\tan(\text{half view} + \text{tilt})} \qquad hidden = ring - 1.1$$

The 1.1 m is the distance from the sensor to the front bumper.

| LiDAR | Lowest beam | Ring radius | Hidden ahead of bumper | 1.2 m rock hidden within |
|---|---|---|---|---|
| OS0, wide | 45° | 7.4 m | 6.3 m | 5.1 m |
| OS1, medium | 22.5° | 17.9 m | 16.8 m | 13.9 m |
| OS2, long | 11.25° | 37.2 m | 36.1 m | 30.1 m |

**Range in bad weather.** Start with the datasheet range, capped at 140 m. Dust pulls it toward 26 m and fog toward 25 m, and the shorter of the two is used. Rain then removes up to 25%, and window dirt up to 35%.

### Corner units

Four units at 2.4 m height, each looking outward over 261° with 6 vertical angles. They reach 35 m at most and catch what the main unit cannot see close in.

### Finding the berms

This is the most important LiDAR job, because it keeps the truck in its lane when GPS is poor.

1. Keep hits that are 0.6 to 2.4 m above the road and within 9 m ahead or behind (`bermHit`).
2. Convert each hit to road coordinates, so truck angle and bends do not distort it.
3. Take the **nearest solid cluster**: 5 hits within 0.7 m (`berm`).
4. Check that left and right distances add up to the 28 m road width. If they do, trust the reading. If only one side is visible, trust it less. If they disagree, trust it very little.

Step 3 fixed a real bug. The first version used the middle value of all hits. Beside a pit wall, that mixed wall hits with berm hits, and a berm 9 m away read as 21 m.

### Reflector posts

For each post in range and in clear view, the truck measures distance (8 cm noise) and direction (about 0.3° noise). Range is the smaller of 60 m and 70% of current LiDAR range.

## 9. Radar

Two units, front and rear, each covering ±60° out to 150 m.

- Not affected by dust, rain or fog.
- Checks that no ground blocks the line to the vehicle.
- Sees vehicles only. Rocks are left out on purpose, because they reflect poorly.
- Refreshes a track only if LiDAR has not updated it in the last 0.3 s.

Real radar measures speed directly. Here, radar speed still comes from the change in position between sightings, as with the other sensors.

## 10. Sonar

Ten units at bumper height. Each cone is five rays spread over about 30°, and the shortest one is reported.

| Units | Range | Readings a second |
|---|---|---|
| Front 3, rear 3 | 0.35 to 6 m | 10 |
| Sides 4 | 0.8 to 10 m | About 3 |

The sides reach further because vehicles in the next lane mostly pass 6 to 8 m away.

| Situation | How sonar is used |
|---|---|
| Object close ahead | Emergency brake from the front centre unit |
| Reversing | Stops if something is within 4 m behind |
| LiDAR blind ring | Adds or refreshes a track |
| Vehicle passing beside | Shown on the panel and adds a track. It does not steer or brake the truck |
| LiDAR off | The two left units measure distance to the berm |

The Wiring tab shows the 4–20 mA signal of the front centre unit:

$$mA = 4 + 16 \times \frac{distance - 0.35}{5.65}$$

So 0.35 m gives 4 mA and 6 m gives 20 mA. A reading below 3.6 mA or above 21 mA means a wiring or device fault, not a distance.

## 11. GPS, wheels and gyro

| Source | Error model |
|---|---|
| GPS position | Slowly drifting error plus random jitter. Both grow with the noise slider |
| GPS heading | From two antennas 6 m apart. Each has its own small error, about 4.5 cm at the default noise |
| GPS height | 1.5 times the horizontal noise |
| Sky view | Share of sky not hidden by terrain, from 16 bearings. Less sky means more error, and lost fixes under 85% |
| Wheel speed | 1.5% scale noise plus 3 cm/s |
| Gyro | Random noise plus a constant bias of 0.0008 rad/s, about 2.8° per minute |

**Drift is the difficult part.** Random jitter averages out. Drift does not: ten fixes in a row can all be wrong in the same direction. That is why the filter gives GPS much less weight than its jitter alone would suggest.

## 12. Position filter

An extended Kalman filter tracks three numbers, `x`, `z` and heading `a`, plus a 3 × 3 table `P` that says how unsure it is about each.

### Predict, 30 times a second

Move the estimate using wheel speed and gyro:

$$x \leftarrow x + v\sin(a)\,dt \qquad z \leftarrow z + v\cos(a)\,dt \qquad a \leftarrow a + \omega\,dt$$

Then grow the uncertainty, where $F$ describes how a heading error turns into a position error:

$$P \leftarrow F P F^T + Q$$

### Correct, when a sensor reports

`update(y, H, R, gate)` handles one number at a time, which avoids matrix inversion.

| Symbol | Meaning |
|---|---|
| `y` | Surprise: measured value minus expected value |
| `H` | Which parts of the estimate this measurement depends on |
| `R` | How noisy the sensor is |
| `gate` | Reject the reading if the surprise is unreasonably large |

$$q = H P H^T + R \qquad K = \frac{P H^T}{q} \qquad estimate \leftarrow estimate + K y$$

`K` is the balance: near 1 means "trust the sensor", near 0 means "trust the estimate".

### What feeds the filter

| Measurement | `R` | Corrects |
|---|---|---|
| GPS position | 1 + (3.2 × noise)² | Position, slowly |
| GPS heading | 0.0004 + 1.8 × (antenna error)² | Heading |
| GPS height | 1 + (4.8 × noise)² | Height, slowly |
| Map height at the estimated place | 4 | Height |
| Both berms agree | 0.12 left, 0.3 right | Sideways position |
| Only one berm seen | 1 | Sideways position, gently |
| Berms disagree | 6 | Almost nothing |
| Post distance | 0.06 | Position |
| Post direction | 0.0002 | Position and heading |

**Worked example.** At 3 m GPS noise, `R` = 1 + 9.6² ≈ 93. If the position variance is 0.005 m², then `K` = 0.005 ÷ 93 ≈ 0.00005. One GPS fix that is 3 m off moves the estimate by about 0.2 mm. This is why GPS noise barely shows while LiDAR is working.

**Slope correction.** The antennas sit 5.1 m up. On a slope the deck tilts, so they shift back by height × sine of pitch: on a 16% ramp, 5.1 × 0.158 = 0.8 m. The filter removes this using the measured pitch.

**Height.** A one-value filter adds speed × sine of pitch each step, then corrects slowly with GPS height and the map.

**Recovery.** If GPS disagrees with the estimate for about 3 s, the filter assumes that it may be wrong itself and widens its uncertainty. GPS and berms can then pull it back.

`S.sigma` is the filter's own idea of its error. `S.estErr` is the actual error, which only the simulator knows. **A good filter keeps the two similar.** A small sigma with a large error is the most dangerous state, because the truck is confidently wrong.

## 13. Object tracking

`seeTrack(o, src)` turns a sighting into a track in `S.tracks`.

1. Measure the object relative to the real truck, with 12 cm noise.
2. Place it on the map using the **estimated** position, so position errors carry over, as they would in reality.
3. Update position and speed with a simple smoothing filter: 70% of the position change is accepted at once, and speed is adjusted more slowly after the first second.

| Rule | Value |
|---|---|
| LiDAR hits needed per turn | 2 |
| Vehicle forgotten after | 1.2 s unseen |
| Rock remembered for | 60 s unseen |
| Track dropped when | More than 35 m behind |

Rocks are remembered for longer because they do not move and can disappear into the blind ring as the truck approaches.

## 14. Planner

`plan(me, list, vmax)` returns a target speed `v`, a target sideways position `d` and a plain-language reason `why`, which is the yellow line on screen.

```mermaid
flowchart TD
  A[Start: lane centre, speed limit] --> B{Rock in the next 62 m?}
  B -->|yes| C{Room to pass?}
  C -->|no| D[Stop 6 m before]
  C -->|yes, own side| E[Steer around]
  C -->|yes, needs oncoming lane| F{Oncoming vehicle near?}
  F -->|yes| G[Wait 15 m before the rock]
  F -->|no| E
  B -->|no| H{Oncoming vehicle in the middle?}
  H -->|yes| I[Move over to 9.4 m]
  H -->|no| J[Check every object ahead]
  D --> J
  E --> J
  G --> J
  I --> J
  J --> K[Lowest safe speed wins]
```

**Choosing a path round a rock.** For each rock, two options are tested, left and right, with 1.3 m clearance. The one closest to the normal lane wins. Once the truck commits, it does not change its mind halfway.

**Speed behind an object.** For a gap to an object moving at speed $v_o$, with a 6 m margin (4 m for a rock):

$$v = v_o + \sqrt{2B\,(gap - margin)}$$

This is the highest speed from which the truck can still slow down to match the object in the space available.

**Crossing vehicles** are projected up to 4 s ahead. If the path will be occupied when the truck gets there, it gives way.

**Emergency flag.** `hard` is set when the gap is smaller than the distance needed at maximum braking.

## 15. Speed limits and safe stop

The base limit is 11 m/s (40 km/h) empty and 8.5 m/s (31 km/h) loaded. Each condition can only lower it.

| Condition | Limit |
|---|---|
| Visibility | √(2 × B × (0.62 × range − 8)) |
| Grip and slope | Must be able to stop within 40 m |
| Sonar off, or corner LiDARs off | 29 km/h |
| Both off | 18 km/h |
| LiDAR off | 9 km/h, on sonar only |
| Position uncertainty over 2.6 m | 14 km/h |
| Position uncertainty over 5 m | **Safe stop**, until it is back under 3.5 m |
| LiDAR and sonar off | **Safe stop** |

On a dry level road, the visibility rule gives 44 km/h at 84 m range, 27 km/h at 40 m and 19 km/h at 26 m.

The gap between 5 m and 3.5 m is deliberate. It stops the truck from switching between stop and go when uncertainty sits near the limit.

### Last defences

| Trigger | Action |
|---|---|
| An intersection on the map is near | Arrive at 20 km/h or less, because the berm hides crossing vehicles |
| Front sonar sees an object inside braking distance + 2 m | Brake at up to 5 m/s², or 2.6 m/s² for a person or animal, which is the assumed limit of a loaded truck |
| Person, animal or unknown moving object on the road | Stop and hold. See the [operations guide](OPERATIONS.md) |
| Breakdown or lost radio | Stop or park, and hold until released |
| Stopped too close to a rock to steer round | Reverse at 2 m/s, for up to 14 s |
| Stopped near a rock for about 18 s | Report by radio, and the rock is cleared |

## 16. Steering, braking and physics

**Steering (pure pursuit).** Aim at a point on the planned path ahead, `look = 9 + 0.9 v` metres away, and calculate the wheel angle that reaches it on a smooth arc:

$$\delta = \arctan\left(\frac{2L\sin\alpha}{look}\right)$$

`L` is the 6.5 m wheelbase and $\alpha$ is the angle between the truck's heading and the aim point. Steering is limited to 34° and 40° per second. Looking further ahead at speed keeps the truck from weaving.

**Movement (bicycle model).** Heading changes at $\omega = \frac{v}{L}\tan\delta$, then position follows heading.

**Braking.** The planner asks, but physics decides:

| Step | Value |
|---|---|
| Requested braking | 2.6 m/s² normal, 4 hard, 5 sonar emergency |
| Limited by true grip | μ × g |
| Slope | Subtracted downhill, added uphill |

If more braking is requested than the tyres can give, `S.slides` goes up by one.

**Acceleration** is about 1 m/s² on the level and lower uphill.

## 17. Haul cycle

```mermaid
stateDiagram-v2
  [*] --> toShovel
  toShovel --> loading: stopped at the shovel
  loading --> toCrusher: after 10.5 s
  toCrusher --> dumping: stopped at the crusher
  dumping --> toShovel: after 9.2 s, 220 t added
```

`station(m, s, dt)` runs this for every haul truck. It also returns the approach speed, so the truck slows smoothly to its mark. HT-01 docks using its **estimated** position, so the log line "0.2 m off the mark" is a real test of the position filter.

## 18. Drawing and control panel

`view.js` reads the state and never changes the simulation, except through settings and buttons.

| Part | How it works |
|---|---|
| Machines | Built from boxes, cylinders and tyre profiles in code. No model files to download |
| Fewer objects to draw | `bake` merges all fixed parts of a machine that share a material into one mesh. A frame needs about 100 draw calls |
| Ground and road | Colour, rock layers, tyre tracks, bumps and puddles are calculated per pixel from one small noise texture made at start |
| Wet road | `wet` and `mud` from the weather darken the road and grow puddles that reflect the sky colour |
| Time of day | `TOD` holds day, sunset and night. `sceneLight` blends between them. It never affects the sensors |
| Scenery | `build` places trees, rocks, pond, buildings, light towers and signs. Decoration only |
| LiDAR points | A ring buffer of 14,112 points, three turns of history. Only new points are copied each frame |
| Track boxes | Drawn at the **estimated** position, so filter errors are visible |
| Pink dots | Raw GPS fixes |
| White line | Planned path |
| Sensor eye | Hides the world and shows only what the sensors report |
| Charts | Redrawn about 8 times a second on 2D canvases |

**Weak phones.** Frame time is averaged over 60 frames. If it passes 34 ms, resolution drops first, then shadows are switched off, then resolution drops once more.

**Hidden tab.** The simulation pauses when the page is not visible.

## 19. Settings and state

### Settings, `Sim.S.set`

| Name | Default | Meaning |
|---|---|---|
| `lidar`, `sonar`, `gps`, `radar`, `corner` | `true` | Sensor switches |
| `noise` | 3 | GPS noise in metres, 0 to 8 |
| `traffic` | 6 | Number of other machines, 0 to 8 |
| `weather` | `'auto'` | `auto`, `dry`, `rain`, `mud`, `fog` or `storm` (mud, rain and dust together) |
| `dust` | 0.1 | Dust level, used when weather is `dry` |
| `type` | `'OS1'` | Main LiDAR: `OS0`, `OS1` or `OS2` |
| `mh`, `tilt` | 7.4, 0 | LiDAR height in metres, tilt down in degrees |
| `gripAware` | `true` | `false` makes the truck assume a dry road. For testing |
| `thermal` | `true` | Thermal cameras |
| `tarp` | `true` | Park when the weather trigger goes red |
| `autoRoom` | `true` | Alarms are answered automatically. `false` means you are the controller |
| `miss` | 0 | Share of dummy detections thrown away, 0 to 1. For testing |
| `detector` | `true` | LiDAR sees dummies as often as the raw-point detector did (`DETECT` in `sim.js`). `false` uses an older estimate |

### State, `Sim.S`

| Name | Meaning |
|---|---|
| `t` | Simulated time, s |
| `ego`, `est` | True truck, estimated truck |
| `cars`, `rocks`, `tracks` | Other machines, rocks, and what the truck has detected |
| `plan`, `mode`, `vmax` | Current decision, health mode, speed limit |
| `gpsErr`, `estErr`, `sigma` | GPS error, fused error, estimated uncertainty |
| `sky`, `fix`, `hErr` | Sky view, GPS fix quality, height error |
| `mu`, `grip`, `canBrake` | True grip, estimated grip, braking available now |
| `wx` | Weather values |
| `contacts`, `slides`, `tonnes` | Counters |
| `ops` | `AUTO`, `HORN`, `STOPPING`, `PAUSED` or `LOCKED` |
| `alarms`, `fault`, `hold` | Alarm list, active breakdown, and why the truck is held |
| `dummies`, `hits` | Test dummies, and dummies struck |
| `log`, `hist` | Event log, error history for the chart |

### Functions on `Sim`

| Function | Use |
|---|---|
| `step(dt)` | Advance the world |
| `reset()` | Start over. Keeps the settings |
| `dropRock(ahead)` | Drop a rock. Returns `false` if there is no safe place |
| `cross(kind, ahead)` | Send a dummy across: `adult`, `child`, `dog` or `cow` |
| `breakdown(key)` | Start a breakdown: `tyre`, `engine`, `brake`, `steer`, `fire` or `radio` |
| `can(alarm, step)`, `advance(alarm)` | Check whether a controller step is allowed, and do it |
| `blind()` | Hidden-ground geometry for the current LiDAR |
| `ground(x, z)`, `at(s)`, `pos(s, d)`, `dS(a, b)` | World and road lookups |

## 20. Signal tags

The Sensors tab lists 18 live tags, defined in `TAGS` in `view.js`. The names follow a plant-historian style: `HT01.DEVICE.SIGNAL`.

| Tag | Unit | Alarm when |
|---|---|---|
| `LID01.RETURN_PCT` | % | Under 50 |
| `LID01.RANGE_M` | m | Shorter than stopping distance |
| `LID01.HIDDEN_M` | m | Corner LiDARs and sonar are both off |
| `LID01.WINDOW_DIRT` | % | Over 55 |
| `LID02_05.HEALTHY` | of 4 | Under 4 |
| `RAD.TARGETS` | count | Radar offline |
| `SON02.CURRENT` | mA | Under 3.6 or over 21 |
| `SON.CLOSEST_M` | m | Under 1.0 |
| `GNS01.JUMP_M` | m | Over 10, or GPS off |
| `GNS01.SKY_PCT` | % | Under 85 |
| `NAV.HEIGHT_ERR_M` | m | Over 2 |
| `NAV.SIGMA_M` | m | Over 2.6 |
| `IMU01.YAW_RATE` | °/s | Over 20 either way |
| `ENC.SPEED` | km/h | Over 45 |
| `STR01.ANGLE` | ° | Over 35 either way |
| `RD.GRIP_EST` | – | Under 0.35 |
| `BRK.AVAILABLE` | m/s² | Under 1.2 |
| `PAY.TOTAL_T` | t | Over 240 |
| `BED01.ANGLE` | ° | Over 2 while moving |
| `DRV.SPEED_LIMIT` | km/h | Under 15 |

These alarms are display only. The limits that actually control the truck are in section 15.

## 21. How to change things

**Try a setting without editing code.** Open the browser console:

```js
Sim.S.set.weather = 'mud';
Sim.S.set.noise = 8;
Sim.dropRock(50);
Sim.S.estErr;          // current position error, m
```

**Add a machine.** Add a line to `TYPES`. The traffic slider stops at 8, so raise its `max` in `index.html` as well.

```js
{ name: 'HT-05', kind: 'truck', dir: 1, hl: 6.5, hw: 3.75, h: 6.5, vm: 9 }
```

`dir: 1` drives with HT-01, `dir: -1` is oncoming, and `cross: 0` or `1` uses a crossing instead. `kind` chooses the 3D model from `make` in `view.js`.

If the name starts with a new word, also add that word to the list in `reset()`, which clears old contact records.

**Change the road.** Edit the control points in `P`. Then update the coordinates given to `nearS` for `SHOVEL`, `CRUSHER` and `CROSS`, so they stay on the road.

**Add a LiDAR model.** Add a line to `LIDARS`, then a button in the Place section of `index.html`:

```js
XT32: { half: 15.5, r: 80 }   // example values: check the datasheet
```

**Add a weather condition.** Add its values to `TARGET`, then either a step in `CYCLE` or a name in `FIXED` plus a button with `data-w`.

**Tune the driving:**

| To get | Change |
|---|---|
| Earlier, softer braking | Lower 0.65 in `planB` |
| More space behind vehicles | Raise the 6 in `mar`, in `plan` |
| Wider path round rocks | Raise 1.3 in `need`, in `plan` |
| Smoother but slower steering | Raise 9 in `look`, in `step` |
| More caution in dust | Lower 0.62 in `seeV`, in `step` |

Change one value at a time and run the tests before and after.

## 22. Testing and debugging

```bash
node test/drive.js            # all scenarios, 15 simulated minutes each
node test/drive.js 15 4       # four repeats
node test/drive.js 15 4 mud   # only scenarios containing "mud"
node test/breakdown.js 40     # each breakdown 40 times
node test/crossing.js 150     # 150 dummies per condition
```

| Column | Meaning | Good sign |
|---|---|---|
| Trips | Loads delivered | Higher |
| Contacts | Touches with a vehicle, rock or berm | 0 |
| Slides | Braking beyond available grip | 0 |
| Fused error, mean | Average position error | Near 0.2 m with LiDAR on |
| Fused error, max | Worst position error | Under 1 m in clear conditions |

Traffic and rocks are random, so **a single run proves little**. Use at least 4 repeats, and more for rare events.

**Finding the cause of a problem.** This method found the pit wall bug:

1. Write a short script that runs until the problem occurs.
2. Keep the last few seconds of state in a list.
3. Print true values beside estimated values.
4. Look for the first value that goes wrong, not the last.

## 23. What the truck is told

A simulator always takes some shortcuts. These are the places where HT-01 gets information that a real truck would have to work out:

| Shortcut | What a real truck needs |
|---|---|
| Vehicle and rock hits come with their identity. People and animals use measured hit rates | Ground removal, clustering and classification, as in [lidar/](../lidar/README.md) |
| Object size and heading are exact | Box fitting from partial views |
| Posts are recognised without mistakes | Matching, with a chance of confusing two posts |
| Pitch is the true slope plus small noise. How strongly pit walls disturb GPS is assumed | An inertial unit, and a site survey |
| Current LiDAR range is known exactly | Estimating visibility from returns |
| Grip estimate is a delayed, noisy copy of the true value | Measuring wheel slip against ground speed |
| The road map is perfect and never changes | Map updates as the pit moves |

What it is **not** told: its true ground position and heading. Those are used only to generate noisy sensor readings, to run the physics and to score the result.

## 24. Known weaknesses

| Weakness | Effect |
|---|---|
| Rare contacts | 1 contact in the latest driving tests with LiDAR on, and 0 in 240 breakdowns |
| Dense code style | Quick to load, but harder to read. Long functions such as `step` should be split |
| Fixed numbers inside functions | Tuning means searching for them. A settings block would help |
| Random numbers cannot be repeated | A rare failure cannot be replayed exactly. A seeded generator would fix this |
| Payload does not change braking or acceleration | A loaded truck only has a lower speed limit |
| Other machines follow the road perfectly | They never slide, drift or lose a sensor |
| No automatic unit tests | Only whole-drive tests exist |

## 25. From simulator to real truck

| In this project | On a real system |
|---|---|
| `lidar`, `radar`, `sonar` | Device drivers on Ethernet, CAN and analogue inputs |
| `update`, `localise` | A larger filter that also estimates height, roll, pitch and sensor bias |
| `seeTrack` | A perception computer |
| `plan` | A motion planner linked to fleet management |
| Safe stop rules in `step` | A **separate**, certified safety controller. Study design in [safety/](../safety/README.md) |
| `S.log` and tags | A plant historian and alarm system |
| `test/drive.js` | Simulation, then test bench, closed-area trials and supervised running |

The largest difference is safety. Here, one program both drives and decides when to stop. On a real truck these must be independent, so that a fault in one cannot disable the other.

## 26. A to Z

| Term | Meaning here |
|---|---|
| **A**ckermann steering | Real steering geometry. Simplified here to one front wheel, the bicycle model |
| **B**erm | Earth bank at the road edge. Also the truck's best sideways reference |
| **C**ovariance | The filter's table of uncertainty, `P` |
| **D**ead reckoning | Working out position from wheels and gyro only. Error grows with distance |
| **E**KF | Extended Kalman filter. Combines uncertain sources, including non-linear ones |
| **F**usion | Combining sensors so that one covers another's weakness |
| **G**ate | A test that rejects readings too far from what is expected |
| **H**ysteresis | Different limits for entering and leaving a state, to prevent rapid switching |
| **I**nnovation | The difference between a measured and an expected value, `y` |
| **J**itter | Fast random error. Averages out, unlike drift |
| **K**alman gain | How much to trust a new reading, from 0 to 1 for a direct measurement |
| **L**iDAR | Laser distance sensor |
| **M**u (μ) | Friction between tyre and road |
| **N**oise | Random error added to every sensor |
| **O**dometry | Distance and direction from wheel sensors |
| **P**ure pursuit | Steering toward a point ahead on the path |
| **Q** | How fast uncertainty grows between readings |
| **R** | How noisy a sensor is. **RTK**: GPS with corrections from a base station |
| **S**igma | Estimated position uncertainty, in metres |
| **T**rack | A detected object with position, speed and age |
| **U**ltrasonic | Sound above human hearing. How the sonar works |
| **V**ariance | Sigma squared |
| **W**heelbase | Distance between front and rear axles, 6.5 m |
| **X**, Y, Z | World axes. Y is up in the code. Sensor mounting tables use Z for up |
| **Y**aw | Rotation left or right |
| **Z**ero offset | A sensor's constant error, such as gyro bias |
