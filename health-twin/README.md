# Haul truck health twin

A driverless mining truck in 3D that you can see through, with a digital twin that catches faults early. It runs in a phone browser with no installation.

**Case study truck:** Cat 793, 240 t payload. This is an independent study project, not made, checked or approved by Caterpillar. The 3D truck is a generic shape.

It is the companion to the [driverless haul truck simulator](../README.md) in this repository. That project asks "how does it drive itself?". This one asks "how do we keep it running?"

## Why the 793

| Truck | Payload | Drive |
|---|---|---|
| **793** | **240 t** | **Mechanical, 6 gears** |
| 794 AC | 297 t | Electric |
| 797F | 363 t | Mechanical |
| 798 AC | 372 t | Electric |

- Autonomous haulage is a factory option.
- Its gear speeds, weights, axle loads and fluid volumes are published, so the model can be checked.
- Its mechanical driveline gives many temperatures to monitor.

For the most tonnes per trip, the 797F or 798 AC is the better choice.

## How it works

1. The truck hauls ore up a ramp, dumps and returns. Speed, gear, heat and fuel come from physics.
2. A healthy twin does the same work with slightly different constants.
3. For 12 hours the twin learns what is normal for this truck.
4. After that, a lasting gap between truck and twin raises an early warning.

## Checks against published figures

| Check | Model | Published |
|---|---|---|
| Loaded weight | 404,079 kg | 404,000 kg |
| Speed on a 10% grade | 12.2 km/h, with 2% rolling resistance | 11.7 to 12.9 km/h |

## Test results

30 trucks per fault, 30 hours from first damage to failure. Middle values.

| Fault | Twin warns after | Fixed limit after | Head start |
|---|---|---|---|
| Radiator clogging | 14.6 h | 25.2 h | 10.8 h |
| Turbo losing boost | 6.3 h | 22.9 h | 16.6 h |
| Brake dragging | 6.4 h | 24.0 h | 17.6 h |
| Final drive bearing | 4.2 h | 19.5 h | 15.2 h |
| Strut losing gas | 8.2 h | 18.0 h | 9.9 h |
| Tyre leaking | 4.5 h | 25.5 h | 21.0 h |

- **False warnings:** none in 3,000 healthy truck-hours, and none when 60 healthy trucks moved to steeper, hotter, heavier or softer jobs.

## Limits

- Cooling rates, noise, alarm limits, fault growth and repair times are estimates, marked `ASSUME` or listed in `FAULTS` and `SIGNALS`.
- The twin shares its equations with the truck, so it fits far better than a real twin would. Expect later warnings and some false ones in practice.
- Only one fault grows at a time, and sensors never fail.
- Dimensions follow the older 793F.
- At full load each tyre carries about 67 t. The tyre figures are one maker's 40.00R57 example, so the tyre maker must confirm size and pressure.

## Files

| File | Job |
|---|---|
| `machine.js` | Physics, faults, twin and early warning. No graphics |
| `view.js` | 3D truck, camera and panel |
| `index.html` | Page and text |
| `test/run.js` | Checks and fault tests: `node health-twin/test/run.js 30` |
| `test/jobs.js` | Healthy trucks on harder jobs: `node health-twin/test/jobs.js` |

## Sources

- [Caterpillar 793 specifications](https://www.cat.com/en_ID/products/new/equipment/off-highway-trucks/mining-trucks/116620.html)
- [793 brochure, 2024](https://www.zeppelin.cz/fileadmin/helios_files/JPG/ToM/OHT/793/793_AEHQ8437-01_Product_Brochure_2024.pdf)
- [793F dimensions](https://www.petersoncat.com/sites/default/files/products/documents/-31861.pdf)
- [794 AC](https://www.cat.com/en_IN/products/new/equipment/off-highway-trucks/mining-trucks/1000021630.html), [798 AC](https://www.cat.com/en_ID/products/new/equipment/off-highway-trucks/mining-trucks/15970073.html), [797F](https://www.foleyeq.com/equipment/new-equipment/off-highway-trucks/mining-trucks/797f-mining-truck/)
- [BKT tyre, TKPH 950](https://www.bkt-tires.com/gb/en/earthmax-sr-468~cd~40.00R57~5153~is.pdf), [BKT tyre, TKPH 1201](https://www.bkt-tires.com/ww/us/earthmax-sr-454~cd~40.00R57~5127~is.pdf)
