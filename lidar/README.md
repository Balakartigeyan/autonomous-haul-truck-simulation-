# Finding objects in raw LiDAR points

The simulator used to tell the truck what each laser beam hit. This detector gets **points only** and must work it out.

**In short**
1. It finds 97% of people 13 to 30 m ahead on a dry road, and 96% in heavy dust.
2. It cut false obstacles in heavy dust from 560 to 22 per 100 turns, against a simple flat-ground method.
3. It passed 12 of 16 checks. The 4 failures are listed below and **it is not ready to be the only layer that protects people**.

![One LiDAR turn seen from above, dry and in heavy dust, with detected boxes](../docs/lidar-detection.png)

*Two different test scenes. The dry one shows a known error: small pieces of a truck called "person".*

Labels used here: **PUBLISHED** has a link, **MEASURED** comes from this simulator, **ASSUMED** is an engineering estimate.

## 1. Operating limits

| Limit | Value | Label |
|---|---|---|
| Area | Marked road only, 12.8 m either side of the centre line, 55° left and right | ASSUMED |
| Distance | 13 to 30 m ahead of the bumper for people | MEASURED |
| Under 13 m | **Not covered.** Blind ring of the high LiDAR. Corner LiDARs and sonar must cover it | MEASURED |
| Weather | Dry, dust, rain, fog and all combined, at the simulator's own strengths | ASSUMED |
| Grade | Up to about 16%, the steepest road in the simulator | Simulator |
| People | Standing, walking pose or crouching. Not lying down, not tested | MEASURED |

## 2. Sensor

| Item | Value | Label |
|---|---|---|
| Type | Spinning 3D LiDAR, OS1 class | |
| Position X, Y, Z | 5.4, 0, 7.4 m from truck centre on the ground | ASSUMED |
| View and channels | 45°, 128 channels, 1,024 columns, 10 turns a second | [PUBLISHED](https://cdn.shopify.com/s/files/1/0400/1752/6943/files/datasheet-rev7-v3p0-os1.pdf) |
| Range | 90 m on a dark 10% target at over 90% detection | [PUBLISHED](https://cdn.shopify.com/s/files/1/0400/1752/6943/files/datasheet-rev7-v3p0-os1.pdf) |
| Blind ring on flat ground | 7.4 ÷ tan 22.5° = 17.9 m from the LiDAR, 16.8 m from the bumper | Calculated |
| Signal | Ethernet, UDP points | See `sensors.js` |
| Range noise | 1 cm + 0.6 mm per metre | ASSUMED |

| Failure | How it is noticed | What the truck should do |
|---|---|---|
| Dirty or blocked window | `window_check`: a 5.6° sector loses ground points | Wash, slow down, stop if it does not clear |
| Dead channels | `window_check`: fewer than 100 of 128 channels | Limit speed, call maintenance |
| Bent mount, 1.5° | **Not noticed.** Detection still worked | Add a check against the berm and posts |
| Dust | More stray points, shorter range | Slow down to match the range below |
| No points | No packet for 0.3 s | Safe stop by the separate safety controller |

## 3. Design

```mermaid
flowchart LR
  A[Raw points] --> B[Keep mapped road]
  B --> C[Drop lone points]
  C --> D[Fit curved ground]
  D --> E[Group nearby points]
  E --> F[Measure 22 features]
  F --> G[Random forest names it]
  G --> H[Join truck pieces]
  A --> I[Window self-test]
```

- **Curved ground.** A flat plane fails on a haul road that climbs and bends. The fit ignores cells that sit on objects or dust.
- **Growing gap.** Beams spread with distance, so the joining gap grows: gap = 2.6 × distance × 0.35° in radians, kept between 0.35 and 1.0 m.
- **People first.** A group is called a person at 40% probability. Other objects need 60% that they are real.
- **Trucks only are joined.** A person beside a truck stays separate.

## 4. Worked example

**How many beams hit an adult at 30 m?** Beam spacing = 30 × tan 0.35° = 0.18 m. An adult 1.7 m tall and 0.45 m wide gets about 1.7 ÷ 0.18 × 0.45 ÷ 0.18 ≈ 9 × 2.5 = **23 points**, less for the gaps around the body. At 55 m it is about 7.

**How fast may the truck drive on this detector alone?** The seeing distance must cover reaction and braking:

seeing distance = margin + v × t + v² ÷ (2a)

| Input | Value | Label |
|---|---|---|
| Seeing distance, dry | 40 m, last band with at least 90% proven at 95% confidence | MEASURED |
| Seeing distance, heavy dust | 30 m, same rule | MEASURED |
| Margin | 5 m | ASSUMED |
| Reaction t: three turns, computing, brake delay | 1.0 s | ASSUMED |
| Braking a, loaded | 2.6 m/s² level, 1.62 m/s² on 10% downhill | ASSUMED |

Dry and level: 40 = 5 + v + v² ÷ 5.2, so v = 11.1 m/s.

| Highest speed | Level | 10% downhill |
|---|---|---|
| Dry | 40 km/h | 33 km/h |
| Heavy dust | 33 km/h | 27 km/h |

These speeds are for one simulated sensor. They are not a recommendation for a real truck.

## 5. Test plan and results

- **No leakage.** Every fourth 60 m of road is used only for testing.
- **Repeatable.** All frames come from fixed seeds.
- **Limits first.** The 16 limits were written before the test set was opened, and nothing was tuned afterwards.
- **3,000 test turns** in 14 conditions. Full tables: [RESULTS.md](RESULTS.md).

| People found | 13 to 20 m | 20 to 30 m | 30 to 40 m | 40 to 55 m |
|---|---|---|---|---|
| Dry | 92% | 100% | 97% | 79% |
| Heavy dust | 94% | 97% | 86% | 71% |
| Fog | 96% | 100% | 89% | 49% |
| Mud, rain and dust together | 88% | 94% | 90% | 70% |

### The four failures

| Check | Limit | Result | Cause | Fix |
|---|---|---|---|---|
| People in dry air, proven at 95% confidence | 95% | 94.0% | All 8 misses had fewer than 3 returns, near the blind ring | Add the corner LiDARs |
| False obstacles on an empty road in heavy dust, per 100 turns | 10 | 25 | Dust clouds look solid for one turn | Confirm over 3 turns, compare with radar |
| Dogs, never trained on | 90% | 67% | Grouping finds them, naming throws them away | Add an "unknown obstacle" result |
| Half the channels dead | 90% | 66% | Same: thin shapes look unfamiliar | Same, plus training with dead channels |

The causes of the last two were checked on training roads: grouping found 31 of 32 dogs, and naming kept 22.

## 6. Safety view

ISO 17757:2019 covers autonomous mining machines and has a clause on failure to detect, or late detection of, an object. **This work does not claim compliance with it.**

| Hazard | Cause | Safeguard | Safe state | Remaining risk |
|---|---|---|---|---|
| Person not seen | Too few points, blind ring, odd shape | Access control, corner LiDARs, thermal camera, radar | Truck stopped | High if used alone |
| Person seen late | Dust, crest, behind a truck | Speed limited by seeing distance | Truck stopped | Medium |
| Named wrongly | Unfamiliar shape | Any solid object stops the truck | Truck stopped | Medium until "unknown" is added |
| Needless stops | Dust taken as an object | Confirm over several turns | Truck stopped | Low harm, lost production |
| LiDAR fault not noticed | Slow dirt, bent mount | Window self-test, alignment check | Slow or stop | Medium |

- The stop decision belongs in a **separate safety controller**, not in this Python program.
- A truck that stopped for an object is **not safe to approach** until it is locked out.

## 7. Limits

- Points, shapes, reflectivity, dust and noise are simulated. Real ore dust and real people are harder.
- Test people use the same body model as training people, in new poses, sizes and places.
- One turn at a time, with no tracking.
- The detector is not yet connected to the 3D simulator.
- Some objects still get more than one box: 69 extra in 400 dry turns.

## 8. Run it

```bash
pip install numpy scipy scikit-learn joblib matplotlib
sh lidar/make_data.sh            # about 30 minutes on two cores, 1 file set per condition
python lidar/evaluate.py train   # about 3 minutes
python lidar/evaluate.py test    # about 4 minutes, writes RESULTS.md
python lidar/picture.py docs/lidar-detection.png
```

| File | Job |
|---|---|
| `frames.js` | Makes raw frames with true labels from the simulator's mine |
| `detect.py` | The detector and the window self-test |
| `evaluate.py` | Training, scoring and the pass limits |
| `picture.py` | The picture above |
