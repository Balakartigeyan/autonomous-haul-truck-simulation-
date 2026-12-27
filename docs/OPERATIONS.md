# Operations guide: breakdowns, people, animals and bad weather

What the truck does when something goes wrong, how the control room finds out, and how this compares with real mines.

**Contents:** [1. When something breaks](#1-when-something-breaks) · [2. Truck states](#2-truck-states) · [3. People and animals](#3-people-and-animals) · [4. Mud, rain and dust together](#4-mud-rain-and-dust-together) · [5. How likely is it to stop](#5-how-likely-is-it-to-stop) · [6. Real-world evidence](#6-real-world-evidence) · [7. Technology used](#7-technology-used) · [8. Limits](#8-limits) · [Sources](#sources)

## 1. When something breaks

```mermaid
flowchart LR
  A[Sensor on truck] --> B[Safety controller stops or slows the truck]
  A --> C[Radio network]
  C --> D[Control room server]
  D --> E[Alarm on screen]
  E --> F[Controller acknowledges]
  F --> G[Truck locked out]
  G --> H[Technician repairs]
  H --> I[Area checked]
  I --> J[Two horn blasts, truck restarts]
  C -.->|no heartbeat for 5 s| D
```

**The truck acts first and reports second.** It never waits for the control room before stopping.

| Breakdown | Priority | What the truck does | Alarm tag |
|---|---|---|---|
| Brake pressure low | 1 | Spring brakes stop it where it is | `BRK01.PRESSURE` |
| Steering not following | 1 | Stops hard where it is | `STR01.DEVIATION` |
| Engine fire | 1 | Stops, shuts down, sets off suppression | `FIR01.DETECTED` |
| Radio link lost | 1 | Stops by itself | `COM01.HEARTBEAT_AGE` |
| Tyre pressure low | 2 | Slows to 15 km/h, parks on the next flat place | `TYR03.PRESSURE` |
| Engine too hot | 2 | Slows to 15 km/h, parks on the next flat place | `ENG01.COOLANT_TEMP` |

**Radio loss is the special case.** A truck with no radio cannot report that it has no radio. So the server watches for a regular heartbeat and raises the alarm itself when it stops.

### The controller's steps

1. **Acknowledge** the alarm.
2. **Lock the truck out**, so that it cannot move.
3. **Send a technician** only after the lockout.
4. **Confirm the repair.**
5. **Check the area and release.** The simulator refuses this step while anyone or any vehicle is too close.

In the **Alarms** tab, tap "Alarms answered: automatically" to switch to manual and do these steps yourself.

### Test result

`node test/breakdown.js 40`: each breakdown 40 times, at random places, with 6 other machines. The controller's reaction times are set values, not measurements.

| Breakdown | Alarm after | Stopped after | Back to work after | Moved while locked | Contacts | Completed |
|---|---|---|---|---|---|---|
| Tyre 3 pressure low | 0 s | 37 s | 76 s | 0 | 0 | 40 of 40 |
| Engine too hot | 0 s | 36 s | 74 s | 0 | 0 | 40 of 40 |
| Brake pressure low | 0 s | 3 s | 44 s | 0 | 0 | 40 of 40 |
| Steering not following command | 0 s | 1 s | 44 s | 0 | 0 | 40 of 40 |
| Fire detected in engine bay | 0 s | 2 s | 49 s | 0 | 0 | 40 of 40 |
| Radio link lost | 5 s | 5 s | 39 s | 0 | 0 | 40 of 40 |

- **The truck moved while locked out 0 times** in 240 breakdowns.
- **240 of 240 finished** within the time limit, with no contacts.
- Repair times are shortened. A real repair takes hours.

**What testing found.** Early versions let other trucks overtake the broken-down one. They got stuck beside it, facing oncoming traffic, and touched it when it was released. Now traffic queues behind, and the truck cannot be released while anything is moving alongside.

## 2. Truck states

| Lamp | State | Can people approach? |
|---|---|---|
| Green | Driving itself | No |
| Orange | Stopping, or about to move | No |
| Yellow | Stopped, waiting | **No. It may move again** |
| Blue | Locked out | Yes, except during a fire |

Colours are this project's own choice. Follow your site's standard.

**Why yellow and blue must be different.** In Western Australia, two autonomous trucks stopped after a communications trailer failed. Operators went to board them, believing they could not move. The trucks were only paused, not suspended. When nearby vehicles were switched off, both trucks drove forward [[1]](#sources). Nobody was reported hurt.

The same type of mistake appeared while building this simulator: a truck that paused in traffic could be locked out and then drive on to its parking place. A test found it. The lock now needs a full stop and cancels every other order.

## 3. People and animals

Test dummies stand in for people and animals, as in real braking tests.

| Seen as | Truck | Other machines | Who restarts it |
|---|---|---|---|
| Person, adult or child | Stops at once | All within 150 m stop | Controller, after checking the road is clear |
| Unknown moving object | **Treated as a person** | All within 150 m stop | Controller |
| Animal | Stops at once | Those close by stop | Truck, once the road is clear |

- **It does not try to swerve.** A person may move either way, and a loaded truck that swerves can hit the berm or another truck.
- **It does not decide that a child is "less certain".** If the truck is unsure what it sees, it stops.
- **A child is harder to see and faster to move.** At 1.1 m tall, a child reflects fewer laser points and disappears into the blind ring sooner.

**The real protection is to keep people out.** Fences, gates, permits and a tag for every authorised person come first. Detection is the last layer, not the plan.

## 4. Mud, rain and dust together

Heavy rain usually washes dust out of the air, so all three at full strength are rare. They do overlap when a squall raises dust before the rain arrives.

| Problem | Effect in the simulator |
|---|---|
| Dust and rain | LiDAR range falls from about 90 m to about 40 m |
| Mud | Grip falls to about 0.27, less than half of dry |
| Dirty windows | Range falls further until the washer runs |

The truck then works through these steps:

1. **Slow down** to match sight and grip.
2. **Reach the red trigger:** low grip and short sight at the same time.
3. **Park on the next flat place**, not on a ramp.
4. **Tell the control room.**
5. **Wait.** It restarts only when conditions improve and the controller releases it.

Real mines use the same idea, often called a trigger action response plan: agreed limits, set in advance, so nobody has to argue about stopping while the rain is falling.

## 5. How likely is it to stop

`node test/crossing.js 150` runs a hard test. A dummy appears suddenly 1 m beside the truck's path, 5 to 40 m ahead, steps in front and freezes. Automatic parking in bad weather is switched off, so the truck has to keep driving.

| Condition | Average speed | Adult | Child | Dog | Cow | All |
|---|---|---|---|---|---|---|
| Dry | 25 km/h | 79% | 77% | 79% | 81% | **79%** |
| Rain | 24 km/h | 83% | 86% | 81% | 89% | **85%** |
| Mud | 22 km/h | 83% | 91% | 84% | 89% | **87%** |
| Fog | 20 km/h | 91% | 94% | 86% | 94% | **91%** |
| Mud, rain and dust together | 17 km/h | 98% | 98% | 98% | 96% | **98%** |
| Heavy dust | 14 km/h | 100% | 100% | 100% | 100% | **100%** |

**Stops in time, by how far ahead the dummy appears** (average of the four dummies):

| Condition | 5–10 m | 10–15 m | 15–20 m | 20–30 m | 30–40 m |
|---|---|---|---|---|---|
| Dry | 36% | 66% | 72% | 92% | 100% |
| Rain | 36% | 70% | 86% | 100% | 100% |
| Mud | 32% | 84% | 99% | 100% | 100% |
| Fog | 42% | 95% | 100% | 100% | 100% |
| Mud, rain and dust together | 82% | 100% | 100% | 100% | 100% |
| Heavy dust | 100% | 100% | 100% | 100% | 100% |

Each dummy figure comes from 150 trials (300 for the combined weather), so it can be wrong by up to about 8 points either way. Differences between adult, child, dog and cow are mostly chance. "All" is good to about 3 points. The distance figures are rougher.

### What this teaches

- **Distance decides.** From 20 m or more the truck nearly always stops. Under 10 m it usually cannot, however good the sensors are.
- **Slow is safe.** The truck does better in dust than on a clear road, only because it drives at about half the speed. In combined weather, a truck that did not slow down stopped in time in 71% of trials, against 98% for one that did.
- **The real detector barely changes the result.** With an older, assumed LiDAR the dry adult figure was 79%. With the hit rates measured from raw points it is 79%. That gap is within chance.
- **LiDAR alone did as well here:** 78% on a dry road without radar or thermal. This test does not include a failed or dirty LiDAR, which is why the other sensors matter.
- **Slowing down matters more than perfect detection.** On a dry road, missing half of all detections gave 74% against 79%, which could be chance. Missing 8 out of 10 cut it to 57%.

> These are simulator results, not real-world probabilities. The LiDAR hit rates were measured on simulated points, and radar and thermal rates are assumed. No single number covers every site.

## 6. Real-world evidence

| Topic | Published figure | Read it with care |
|---|---|---|
| Safety record | Caterpillar reported 147 million km with no lost-time injuries, by March 2022 [[2]](#sources) | Company figure, in zones where people are kept out |
| Productivity | Rio Tinto reported about 700 more hours per truck in 2017 and about 15% lower load and haul unit cost [[3]](#sources) | Company figure |
| Trucks in service | Komatsu commissioned its 1,000th very large autonomous truck in April 2026 [[4]](#sources) | Company figure, one maker only |
| Cars braking for pedestrians | 27% fewer pedestrian crashes, but no difference on unlit roads at night [[5]](#sources) | Cars, not trucks |
| Thermal camera in thick fog | At least 90% of pedestrians detected, with narrow-view cameras [[6]](#sources) | Test chamber |
| Radar and camera in fog | Average precision of 51% to 61% for pedestrians [[7]](#sources) | A strict research score, not the chance of being seen while crossing |
| High-visibility clothing | Two of three cars tested hit the dummy in 84% and 88% of runs [[8]](#sources) | Reflective strips confused the cameras |
| Radio loss | In November 2026 an autonomous truck left the road at Minera Centinela, Chile, after a reported loss of communication. No injuries were reported [[9]](#sources) | The cause had not been established |

### So what percentage is possible?

| Question | Honest answer |
|---|---|
| Can a mine truck haul without a driver? | Yes. It is in daily commercial use |
| Can it always stop for a person? | **No.** No system can promise 100%, because stopping distance is physics |
| What do real mines rely on? | Keeping people out first, detection last |
| Can it work through mud, rain and dust? | Partly. The right answer is often to stop and wait |

## 7. Technology used

| Job | Technology |
|---|---|
| See people and animals | LiDAR for shape, radar for dust, thermal camera for body heat, sonar for the last few metres |
| Find people who belong there | Personal tags on radio or GPS. Not simulated |
| Carry messages | Private LTE, 5G or Wi-Fi mesh, with two independent paths |
| Watch the link | Heartbeat every second, alarm after 5 s of silence |
| Stop safely | Separate [safety controller](../safety/README.md) and spring-applied brakes |
| Alarm handling | Priorities, acknowledgement and time stamps, as in ISA-18.2 alarm management |
| Share data | OPC UA or a similar standard into the plant historian |
| Remote stop | Handheld emergency stop for everyone who enters the zone. Not simulated |

## 8. Limits

- LiDAR hit rates come from the [raw-point detector](../lidar/README.md). Radar and thermal detection ranges and chances are assumptions, not datasheet values.
- Controller reaction times and repair times are fixed and much shorter than real ones.
- Other machines always stop correctly for a dummy.
- Rare contacts with other vehicles are still possible. The latest driving tests had 2 contacts with LiDAR working, and the 240 breakdown tests had no contacts.
- This is a learning tool. It is not evidence that a real system is safe.

## Sources

1. WorkSafe WA, [Significant Incident Report No. 286: near miss following unplanned movement](https://worksafe.wa.gov.au/publications/mines-safety-significant-incident-report-no-286-near-miss-following-unplanned-movement)
2. Caterpillar, [More than 1 billion tonnes hauled in less than a year](https://www.cat.com/en_US/news/machine-press-releases/caterpillar-autonomously-hauls-more-than-1-billion-tonnes-of-material-with-cat-command-for-hauling-in-less-than-a-year.html), March 2022
3. Mining Journal, [Rio's autonomous fleet hauls 1 billion tonnes](https://www.mining-journal.com/investment/news/1311213/rios-autonomous-fleet-hauls-billion-tonnes)
4. Komatsu, [First OEM to commission 1,000 ultra-class autonomous haul trucks](https://www.komatsu.com/en-us/newsroom/2026/komatsu-becomes-first-oem-to-commission-1000-ultra-class-autonomous-haul-trucks), April 2026
5. IIHS, [Pedestrian crash avoidance systems cut crashes, but not in the dark](https://www.iihs.org/news/detail/pedestrian-crash-avoidance-systems-cut-crashes--but-not-in-the-dark)
6. [Analysis of Thermal Imaging Performance under Extreme Foggy Conditions](https://pmc.ncbi.nlm.nih.gov/articles/PMC9699133/)
7. [DinoRADE: radar-camera fusion in adverse weather](https://arxiv.org/pdf/2604.08074)
8. IIHS, [High-visibility clothing may thwart pedestrian crash prevention sensors](https://iihs.org/news/detail/high-visibility-clothing-may-thwart-pedestrian-crash-prevention-sensors)
9. BioBioChile, [Camión autónomo se desbarranca en Minera Centinela](https://www.biobiochile.cl/noticias/nacional/region-de-antofagasta/2026/11/12/camion-autonomo-se-desbarranca-tras-perder-comunicacion-en-rajo-de-minera-centinela-en-antofagasta.shtml), and [Tiempo de San Juan](http://www.tiempodesanjuan.com/mineria/un-camion-minero-sin-chofer-termino-desbarrancado-en-una-mina-chilena-que-paso_1794588572) on the open cause
