# Finding objects in raw LiDAR points

A real LiDAR gives points, not names. This detector gets **points only** and works out where the trucks, people, rocks and unknown solid things are.

**In short**
1. It found 299 of 300 people 13 to 30 m ahead in dry air, and 174 of 176 in heavy dust.
2. It passed all 17 checks. The first version passed 12 of 16.
3. The 3D truck now uses these measured rates. **It is still not enough to protect people on its own.**

![LiDAR points seen from above, in heavy dust and with two dogs, with detected boxes](../docs/lidar-detection.png)

*Left: a dust cloud 25 m ahead is wrongly called a truck. Right: both dogs are marked "unknown", which still stops the truck.*

Labels used here: **PUBLISHED** has a link, **MEASURED** comes from this simulator, **ASSUMED** is an engineering estimate.

## 1. Operating limits

| Limit | Value | Label |
|---|---|---|
| Area | Mapped road only, 12.8 m either side of the centre line, 55° left and right | ASSUMED |
| Distance for people | 3 to 40 m ahead of the bumper in dry air, 3 to 30 m in dust or storm | MEASURED |
| Fog, 3 to 13 m | **Weak: 76%.** The corner LiDARs lose range in fog | MEASURED |
| Under 3 m | Not covered. Sonar only | |
| Weather | Dry, dust, rain, fog and all combined, at the simulator's own strengths | ASSUMED |
| People | Standing, walking or crouching. Lying down was not tested | |

## 2. Sensors

| | Main LiDAR | Front corner LiDARs |
|---|---|---|
| Position X, Y, Z in metres (ASSUMED) | 5.4, 0, 7.4 | 6.3, ±3.6, 2.4 |
| Type | OS1 class | OSDome class |
| View (PUBLISHED) | [45°, 128 channels](https://cdn.shopify.com/s/files/1/0400/1752/6943/files/datasheet-rev7-v3p0-os1.pdf) | [180°, 128 channels](https://www.businesswire.com/news/home/20221019005459/en) |
| Range on a dark 10% target (PUBLISHED) | [90 m](https://cdn.shopify.com/s/files/1/0400/1752/6943/files/datasheet-rev7-v3p0-os1.pdf) | [20 m](https://www.businesswire.com/news/home/20221019005459/en) |
| Blind zone | Ground closer than 16.8 m ahead of the bumper, level road | Beyond about 20 m |
| Job | See far | Fill the blind ring |

| Failure | How it is noticed | What the truck should do |
|---|---|---|
| Dirty or blocked main window | `window_check`: a 5.6° sector loses ground points | Wash, slow down, stop if it does not clear |
| Dead channels | `window_check`: fewer than 100 of 128 channels | Limit speed, call maintenance |
| Bent mount, 1.5° | **Not noticed.** Detection still worked | Add a check against the berm and posts |
| Corner LiDAR fault | **No self-test yet** | Limit speed, as in the simulator |
| No points | No packet for 0.3 s | Safe stop by the separate safety controller |

## 3. Design

```mermaid
flowchart LR
  A[Raw points, 3 turns] --> B[Keep mapped road, drop lone points]
  B --> C[Fit curved ground]
  C --> D[Group nearby points]
  D --> E[Measure each group]
  E --> F[Random forest: how solid, which name]
  F --> G[Line up 3 turns, average]
  G --> H{Solid?}
  H -->|clear name| I[Truck, person or rock]
  H -->|no clear name| J[Unknown obstacle]
  H -->|no| K[Dust, ignored]
```

What changed from the first version:

| Failure found before | Change |
|---|---|
| Dogs were seen, then thrown away | New **unknown obstacle** result, learned from odd shapes such as barrels, pipes and poles. Dogs were never shown in training |
| Dust looked solid for one turn | Evidence is averaged over **three turns** (0.3 s) |
| Dust looked solid at all | New **see-through** measure: beams pass through a cloud, but not through a rock |
| People missed near the blind ring | **Corner LiDARs** added |
| Weak with half the channels dead | Training includes turns with half the channels removed |

## 4. Worked example

**How many beams hit an adult at 30 m?** Beam spacing = 30 × tan 0.35° = 0.18 m. An adult 1.7 m tall and 0.45 m wide gets about 9 × 2.5 = **23 points**, less for the gaps around the body. At 55 m it is about 7.

**How fast may the truck drive on this detector?**

seeing distance = margin + v × t + v² ÷ (2a)

| Input | Value | Label |
|---|---|---|
| Seeing distance, dry | 40 m: last band where at least 90% is proven at 95% confidence | MEASURED |
| Seeing distance, heavy dust, fog or storm | 30 m, same rule | MEASURED |
| Margin | 5 m | ASSUMED |
| Reaction t: three turns, computing, brake delay | 1.0 s | ASSUMED |
| Braking a, loaded | 2.6 m/s² level, 1.62 m/s² on 10% downhill | ASSUMED |

Dry and level: 40 = 5 + v + v² ÷ 5.2, so v = 11.1 m/s.

| Highest speed | Level | 10% downhill |
|---|---|---|
| Dry | 40 km/h | 33 km/h |
| Heavy dust, fog or storm | 33 km/h | 27 km/h |

These speeds are for a simulated sensor. They are not a recommendation for a real truck. Mud lowers them further, because grip limits braking.

## 5. Test plan and results

- **No leakage.** Every fourth 60 m of road is used only for testing, with new seeds for this version.
- **Repeatable.** All data comes from fixed seeds.
- **Limits first.** The 17 limits were set before the test set was opened. The 16 old ones are unchanged.
- **4,400 test scenes** in 14 conditions. Full tables: [RESULTS.md](RESULTS.md).
- **One rerun, for speed only.** The first run passed 16 of 17 and took 183 ms per turn, over the 100 ms limit. The code was made faster without changing any answer, and the rerun gave the same scores at 61 ms.

| People found | 3 to 13 m | 13 to 20 m | 20 to 30 m | 30 to 40 m | 40 to 55 m |
|---|---|---|---|---|---|
| Dry | 96% | 99% | 100% | 99% | 81% |
| Heavy dust | 97% | 99% | 99% | 89% | 69% |
| Fog | 76% | 97% | 99% | 90% | 41% |
| Mud, rain and dust together | 96% | 97% | 98% | 87% | 69% |

| The earlier failures | Limit | First version | Final |
|---|---|---|---|
| People in dry air, proven at 95% confidence | at least 95% | 94.0% | **98.1%** |
| False obstacles per 100 turns, empty road, heavy dust | at most 10 | 25 | **4.3** |
| Dogs, never trained on | at least 90% | 67% | **95.3%** |
| People, with half the channels dead | at least 90% | 66% | **91.9%** |

The first-version figures come from its own test set.

### Still weak

- **Blocked window:** people behind the dirt are missed (74% found at 20 to 30 m). The self-test caught it every time, so the truck must act on that alarm.
- **Half the channels dead:** 68% beyond 30 m. The truck must slow down.
- **Crouching people** are found 99% of the time, but named "person" only 68%. They still count as obstacles.
- **Far dogs:** 35% at 40 to 55 m.

## 6. Safety view

ISO 17757:2019 covers autonomous mining machines and has a clause on failure to detect, or late detection of, an object. **This work does not claim compliance with it.**

| Hazard | Cause | Safeguard | Safe state | Remaining risk |
|---|---|---|---|---|
| Person not seen | Too few points, blind ring, odd shape | Access control, corner LiDARs, thermal camera, radar | Truck stopped | High if used alone |
| Person seen late | Dust, crest, behind a truck | Speed limited by seeing distance | Truck stopped | Medium |
| Named wrongly | Unfamiliar shape | Any solid object stops the truck, even with no name | Truck stopped | Low |
| Needless stops | Dust taken as an object | Confirm over several turns | Truck stopped | Low harm, lost production |
| LiDAR fault not noticed | Slow dirt, bent mount | Window self-test, alignment check | Slow or stop | Medium |

- The stop decision belongs in a **separate safety controller**, not in this Python program.
- A truck that stopped for an object is **not safe to approach** until it is locked out.

## 7. Limits

- Points, shapes, reflectivity, dust and noise are simulated. Real ore dust and real people are harder.
- Test people use the same body model as training people, in new poses, sizes and places.
- The 3D truck uses the measured rates from this report. It does not run the Python program live in the browser.
- Some objects still get more than one box: 91 extra in 500 dry scenes.

## 8. Run it

```bash
pip install numpy scipy scikit-learn joblib matplotlib
sh lidar/make_data.sh            # about 12 minutes on two cores, needs about 17 GB of disk
python lidar/evaluate.py train   # about 10 minutes
python lidar/evaluate.py test    # about 15 minutes, writes RESULTS.md
python lidar/picture.py docs/lidar-detection.png
```

| File | Job |
|---|---|
| `frames.js` | Makes raw frames with true labels from the simulator's mine |
| `detect.py` | The detector and the window self-test |
| `evaluate.py` | Training, scoring and the pass limits |
| `picture.py` | The picture above |
