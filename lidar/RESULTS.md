# Test results

Made by `python lidar/evaluate.py test`. Simulated points only, not real-world probabilities.

## First version and final version, 13 to 30 m ahead of the bumper

| Condition | People found: first | final | People named: first | final | Person precision: first | final | False obstacles per 100 turns: first | final |
|---|---|---|---|---|---|---|---|---|
| dry | 97% | 100% | 96% | 99% | 96% | 99% | 1 | 0 |
| dust | 97% | 99% | 97% | 99% | 94% | 97% | 11 | 0 |
| heavy | 96% | 99% | 94% | 98% | 87% | 97% | 22 | 6 |
| rain | 99% | 100% | 98% | 98% | 96% | 98% | 0 | 0 |
| fog | 97% | 98% | 97% | 98% | 97% | 99% | 0 | 0 |
| storm | 95% | 97% | 94% | 97% | 92% | 99% | 14 | 1 |
| crouch | 94% | 99% | 88% | 68% | 95% | 99% | 1 | 0 |
| half | 86% | 92% | 86% | 91% | 98% | 99% | 0 | 0 |
| empty | - | - | - | - | - | - | 2 | 0 |
| emptydust | - | - | - | - | 0% | - | 25 | 4 |

## Person: found as an obstacle, by distance ahead of the bumper (found / true)

| Condition | 3 to 13 m | 13 to 20 m | 20 to 30 m | 30 to 40 m | 40 to 55 m |
|---|---|---|---|---|---|
| dry | 96% (115/120) | 99% (113/114) | 100% (186/186) | 99% (168/170) | 81% (232/286) |
| dust | 96% (66/69) | 99% (80/81) | 100% (104/104) | 97% (94/97) | 80% (144/180) |
| heavy | 97% (58/60) | 99% (68/69) | 99% (106/107) | 89% (106/119) | 69% (113/164) |
| rain | 97% (67/69) | 100% (82/82) | 100% (91/91) | 98% (109/111) | 80% (137/171) |
| fog | 76% (55/72) | 97% (64/66) | 99% (123/124) | 90% (89/99) | 41% (66/160) |
| storm | 96% (71/74) | 97% (59/61) | 98% (89/91) | 87% (108/124) | 69% (122/178) |
| crouch | 99% (86/87) | 100% (58/58) | 99% (111/112) | 97% (108/111) | 91% (158/173) |
| half | 96% (65/68) | 96% (76/79) | 89% (95/107) | 68% (76/111) | 42% (71/171) |
| tilt | 97% (62/64) | 99% (66/67) | 100% (119/119) | 99% (102/103) | 78% (135/172) |
| pose | 95% (61/64) | 97% (65/67) | 99% (118/119) | 98% (101/103) | 77% (133/172) |
| dirty | 100% (62/62) | 89% (65/73) | 74% (87/118) | 67% (86/129) | 54% (73/136) |

## Rock: found as an obstacle, by distance ahead of the bumper (found / true)

| Condition | 3 to 13 m | 13 to 20 m | 20 to 30 m | 30 to 40 m | 40 to 55 m |
|---|---|---|---|---|---|
| dry | 99% (122/123) | 100% (113/113) | 99% (188/189) | 97% (160/165) | 92% (254/275) |
| dust | 98% (61/62) | 100% (59/59) | 100% (105/105) | 99% (102/103) | 90% (177/196) |
| heavy | 85% (50/59) | 93% (68/73) | 100% (97/97) | 95% (108/114) | 65% (119/184) |
| rain | 100% (71/71) | 100% (66/66) | 100% (118/118) | 99% (85/86) | 89% (158/177) |
| fog | 66% (45/68) | 97% (73/75) | 99% (110/111) | 90% (99/110) | 8% (13/173) |
| storm | 95% (63/66) | 89% (74/83) | 100% (106/106) | 96% (102/106) | 81% (136/168) |

## Truck: found as an obstacle, by distance ahead of the bumper (found / true)

| Condition | 3 to 13 m | 13 to 20 m | 20 to 30 m | 30 to 40 m | 40 to 55 m |
|---|---|---|---|---|---|
| dry | - (0/0) | 100% (26/26) | 100% (51/51) | 100% (57/57) | 100% (89/89) |
| dust | - (0/0) | 100% (7/7) | 100% (36/36) | 100% (25/25) | 100% (55/55) |
| heavy | - (0/0) | 100% (14/14) | 100% (39/39) | 100% (36/36) | 100% (50/50) |
| rain | - (0/0) | 100% (13/13) | 100% (29/29) | 100% (30/30) | 100% (51/51) |
| fog | - (0/0) | 100% (11/11) | 100% (32/32) | 100% (24/24) | 100% (53/53) |
| storm | - (0/0) | 100% (9/9) | 100% (30/30) | 100% (33/33) | 100% (52/52) |

## Precision and recall by class, dry, by distance

| Class | Measure | 3 to 13 m | 13 to 20 m | 20 to 30 m | 30 to 40 m | 40 to 55 m |
|---|---|---|---|---|---|---|
| truck | recall | - | 100% | 100% | 100% | 100% |
| truck | precision | - | 100% | 100% | 98% | 100% |
| person | recall | 96% | 98% | 100% | 97% | 80% |
| person | precision | 100% | 99% | 98% | 94% | 97% |
| rock | recall | 99% | 100% | 99% | 97% | 92% |
| rock | precision | 100% | 100% | 98% | 100% | 98% |

## Dogs, never trained on, final version

3 to 13 m: 56/62, 13 to 20 m: 77/79, 20 to 30 m: 124/132, 30 to 40 m: 71/88, 40 to 55 m: 55/157

## Pass or fail

| Check | Condition | Limit | Result | |
|---|---|---|---|---|
| People found, worst case of the 95 % interval | dry | at least 95% | 98.1% (299 of 300) | pass |
| People named as people | dry | at least 90% | 99.3% | pass |
| Of all "person" calls, share that are people | dry | at least 90% | 98.7% | pass |
| False obstacles per 100 turns, empty dry road | empty | at most 2 | 0.0 | pass |
| People found in heavy dust | heavy | at least 90% | 98.9% (174 of 176) | pass |
| People found in mud, rain and dust together | storm | at least 90% | 97.4% (148 of 152) | pass |
| False obstacles per 100 turns, empty road in heavy dust | emptydust | at most 10 | 4.3 | pass |
| Crouching people found (never trained on) | crouch | at least 90% | 99.4% (169 of 170) | pass |
| Dogs found as an obstacle (never trained on) | dog | at least 90% | 95.3% (201 of 211) | pass |
| People found with half the channels dead | half | at least 90% | 91.9% (171 of 186) | pass |
| People found with the LiDAR bent 1.5 deg | tilt | at least 90% | 99.5% (185 of 186) | pass |
| People found with 6 times the position error | pose | at least 90% | 98.4% (183 of 186) | pass |
| Blocked window raised by the self-test | dirty | at least 99% | 100.0% | pass |
| Clean window wrongly called blocked | dry | at most 1% | 0.0% | pass |
| Dead channels raised by the self-test | half | at least 99% | 100.0% | pass |
| Slowest 5 % of turns, milliseconds | dry | at most 100 | 60.9 | pass |
| NEW: people 3 to 13 m ahead, in the old blind ring | dry | at least 90% | 95.8% (115 of 120) | pass |

Self-test false alarms in bad weather: heavy 0%, fog 0%, storm 0%

Hidden behind something else and not scored: 141 objects. Position error of found objects, dry: 0.22 m middle, 1.63 m at 95 %. Extra truck, person or rock boxes on one object, dry: 91 in 500 scenes. Dry misses at 13 to 30 m with fewer than 3 returns: 0.
