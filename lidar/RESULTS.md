# Test results

Made by `python lidar/evaluate.py test`. Simulated points only, not real-world probabilities.

## Before and after, 13 to 30 m ahead of the bumper

| Condition | People found: before | after | People named: before | after | Person precision: before | after | False obstacles per 100 turns: before | after |
|---|---|---|---|---|---|---|---|---|
| dry | 97% | 97% | 91% | 96% | 75% | 94% | 27 | 0 |
| dust | 96% | 96% | 92% | 96% | 35% | 94% | 193 | 8 |
| heavy | 98% | 96% | 92% | 93% | 16% | 96% | 560 | 22 |
| rain | 95% | 97% | 91% | 97% | 74% | 98% | 19 | 0 |
| fog | 98% | 98% | 90% | 96% | 73% | 96% | 2 | 0 |
| storm | 97% | 91% | 89% | 91% | 21% | 97% | 437 | 12 |
| empty | - | - | - | - | - | - | 18 | 0 |
| emptydust | - | - | - | - | 0% | 0% | 576 | 25 |

## Person: found as an obstacle, by distance ahead of the bumper (found / true)

| Condition | 0 to 13 m | 13 to 20 m | 20 to 30 m | 30 to 40 m | 40 to 55 m |
|---|---|---|---|---|---|
| dry | 10% (6/61) | 92% (96/104) | 100% (156/156) | 97% (125/129) | 79% (207/262) |
| dust | 6% (2/32) | 91% (39/43) | 99% (91/92) | 94% (68/72) | 76% (93/122) |
| heavy | 3% (1/36) | 94% (46/49) | 97% (69/71) | 86% (80/93) | 71% (75/105) |
| rain | 11% (4/36) | 94% (46/49) | 99% (78/79) | 94% (73/78) | 71% (76/107) |
| fog | 19% (6/31) | 96% (44/46) | 100% (82/82) | 89% (71/80) | 49% (57/116) |
| storm | 0% (0/42) | 88% (49/56) | 94% (67/71) | 90% (69/77) | 70% (81/116) |
| crouch | 0% (0/34) | 84% (36/43) | 100% (63/63) | 100% (80/80) | 85% (111/131) |
| half | 5% (2/38) | 67% (31/46) | 65% (52/80) | 61% (42/69) | 45% (58/129) |
| tilt | 3% (1/33) | 89% (39/44) | 100% (82/82) | 98% (63/64) | 79% (104/132) |
| pose | 3% (1/33) | 89% (39/44) | 100% (82/82) | 97% (62/64) | 76% (100/132) |
| dirty | 8% (4/50) | 69% (36/52) | 69% (49/71) | 65% (53/81) | 59% (63/107) |

## Rock: found as an obstacle, by distance ahead of the bumper (found / true)

| Condition | 0 to 13 m | 13 to 20 m | 20 to 30 m | 30 to 40 m | 40 to 55 m |
|---|---|---|---|---|---|
| dry | 3% (2/62) | 91% (88/97) | 100% (165/165) | 100% (157/157) | 88% (218/248) |
| dust | 0% (0/36) | 72% (39/54) | 100% (83/83) | 97% (64/66) | 92% (105/114) |
| heavy | 0% (0/29) | 88% (53/60) | 97% (76/78) | 94% (61/65) | 73% (96/132) |
| rain | 4% (1/27) | 83% (35/42) | 99% (78/79) | 100% (73/73) | 91% (133/146) |
| fog | 0% (0/31) | 94% (44/47) | 99% (88/89) | 89% (58/65) | 16% (20/125) |
| storm | 0% (0/40) | 81% (35/43) | 100% (80/80) | 97% (74/76) | 77% (89/115) |

## Truck: found as an obstacle, by distance ahead of the bumper (found / true)

| Condition | 0 to 13 m | 13 to 20 m | 20 to 30 m | 30 to 40 m | 40 to 55 m |
|---|---|---|---|---|---|
| dry | - (0/0) | 100% (10/10) | 100% (51/51) | 100% (56/56) | 100% (75/75) |
| dust | - (0/0) | 100% (9/9) | 100% (19/19) | 100% (25/25) | 100% (42/42) |
| heavy | - (0/0) | 100% (7/7) | 100% (28/28) | 100% (21/21) | 100% (38/38) |
| rain | - (0/0) | 100% (7/7) | 100% (26/26) | 100% (20/20) | 100% (33/33) |
| fog | - (0/0) | 100% (7/7) | 100% (32/32) | 100% (15/15) | 100% (31/31) |
| storm | - (0/0) | 100% (4/4) | 100% (18/18) | 100% (17/17) | 100% (39/39) |

## Precision and recall by class, dry, by distance

| Class | Measure | 0 to 13 m | 13 to 20 m | 20 to 30 m | 30 to 40 m | 40 to 55 m |
|---|---|---|---|---|---|---|
| truck | recall | - | 100% | 100% | 100% | 97% |
| truck | precision | - | 100% | 97% | 98% | 93% |
| person | recall | 10% | 92% | 99% | 97% | 79% |
| person | precision | 100% | 100% | 90% | 87% | 95% |
| rock | recall | 3% | 91% | 100% | 99% | 86% |
| rock | precision | 100% | 99% | 96% | 95% | 96% |

## Dogs, never trained on

0 to 13 m: 0/34, 13 to 20 m: 39/60, 20 to 30 m: 53/77, 30 to 40 m: 46/69, 40 to 55 m: 48/112

## Pass or fail

| Check | Condition | Limit | Result | |
|---|---|---|---|---|
| People found, worst case of the 95 % interval | dry | at least 95% | 94.0% (252 of 260) | **FAIL** |
| People named as people | dry | at least 90% | 96.2% | pass |
| Of all "person" calls, share that are people | dry | at least 90% | 93.6% | pass |
| False obstacles per 100 turns, empty dry road | empty | at most 2 | 0.0 | pass |
| People found in heavy dust | heavy | at least 90% | 95.8% (115 of 120) | pass |
| People found in mud, rain and dust together | storm | at least 90% | 91.3% (116 of 127) | pass |
| False obstacles per 100 turns, empty road in heavy dust | emptydust | at most 10 | 25.0 | **FAIL** |
| Crouching people found (never trained on) | crouch | at least 90% | 93.4% (99 of 106) | pass |
| Dogs found as an obstacle (never trained on) | dog | at least 90% | 67.2% (92 of 137) | **FAIL** |
| People found with half the channels dead | half | at least 90% | 65.9% (83 of 126) | **FAIL** |
| People found with the LiDAR bent 1.5 deg | tilt | at least 90% | 96.0% (121 of 126) | pass |
| People found with 6 times the position error | pose | at least 90% | 96.0% (121 of 126) | pass |
| Blocked window raised by the self-test | dirty | at least 99% | 100.0% | pass |
| Clean window wrongly called blocked | dry | at most 1% | 0.0% | pass |
| Dead channels raised by the self-test | half | at least 99% | 100.0% | pass |
| Slowest 5 % of turns, milliseconds | dry | at most 100 | 96.5 | pass |

Self-test false alarms in bad weather: heavy 0%, fog 0%, storm 0%

Hidden behind something else and not scored: 114 objects. Position error of found objects, dry: 0.24 m middle, 1.61 m at 95 %. Extra truck, person or rock boxes on one object, dry: 69 in 400 turns.
