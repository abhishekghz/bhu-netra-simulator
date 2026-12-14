# BHU-NETRA simulator: results

All numbers below use the defaults: a 12 W laser at 405 km, 5 mJ shots, 55 %
cloud, an 80 % chance of a cloud-free look, and random overlap between
swaths. They are model results under the assumptions listed in
[SIMULATOR.md](SIMULATOR.md). Each can be reproduced in `web/index.html` or
with the Python package.

## RQ1: how many satellites

The simulator reproduces all 20 cells of Hancock et al. (2021), Table 3
(`results/table3_reproduction.csv`).

The paper assumes swaths never overlap. On real orbits they do, so a point
needs 3.58 looks instead of 2.69. That is **1.33 times more satellites**.

For a new 30 m map every year:

| Area | Satellites | Layout | Laser fired only over the area (5× peak power) |
|---|---|---|---|
| Whole Earth | **78** | 60 polar + 18 at 45° | 78 |
| Northern hemisphere | 78 | 60 polar + 18 at 45° | 39 |
| 30°S–30°N band (half the Earth's area) | 44 | one shell | 29 |
| India (study box, 1.9 % of the Earth) | **51** | one shell at 38° | **11** |

Whole Earth at finer resolution: 174 satellites at 20 m, 693 at 10 m and 2771
at 5 m.

To check the sizing, a 20 km square at India's hardest latitude (8° N) was
simulated with per-pass clouds. 76 % of it was mapped cloud-free in one year,
against the 80 % target.

## RQ2: how accurate each point is

| Quantity | Value |
|---|---|
| Height error of one point, night, flat bare ground (1σ) | ± 0.05 m |
| Horizontal position error (1σ) | ± 1.96 m |
| Range precision | 0.019 m on bare ground, 0.086 m under 95 % canopy |
| Densest canopy through which the ground is still found (beam sensitivity) | 99.9 % at night, 99.3 % by day |

The error budget agrees with a Monte Carlo check within 8 %, on flat ground
and on a 10° slope.

## RQ3: the smallest hidden target

Scene: forest with 70 % canopy cover, a 10 m footprint and 10 m shot spacing.

| Quantity | Value |
|---|---|
| Smallest square target found 90 % of the time | **8 m** (about the shot spacing) |
| 6 × 2.5 m vehicle, found per cloud-free look | about 20 % |
| On that vehicle: AI classifier F1 vs CFAR detector F1 | 0.56 vs 0.33 |

## Mission view: from a region to a found target

### India

![Region and satellites](results/screenshots/india_1_region_and_satellites.png)

51 satellites at 38° inclination.

![Constellation on the globe](results/screenshots/india_2_constellation_globe.png)

![Passes over the site](results/screenshots/india_3_site_passes.png)

Site at the centre of India, about 22.5° N, 82.8° E:

- With the laser pointed straight down: 5 mapping passes a year, about 2.3 of
  them cloud-free.
- With the laser pointed up to 5° off nadir: a cloud-free look about every
  18 hours. Pointing that far adds 0.17 m of height error.

![Space LiDAR flags the hidden object](results/screenshots/india_4_space_lidar_flag.png)

The hidden vehicle is flagged with a 36 % chance within one mapping year. If
the satellites point at the site, the chance within 30 days is close to 100 %.

![Drone confirms](results/screenshots/india_5_drone_confirmation.png)

A drone LiDAR survey (16 shots per m²) measures the outline as 6 × 2.5 m and
the top as 2.5 m. The true object is 6 × 2.5 × 2.5 m.

![Identify](results/screenshots/india_6_identify.png)

### Whole Earth

![Region and satellites](results/screenshots/globe_1_region_and_satellites.png)

![Constellation on the globe](results/screenshots/globe_2_constellation_globe.png)

![Ground tracks over one day](results/screenshots/globe_2_constellation_flat_map_one_day.png)

![Passes over a site in central India](results/screenshots/globe_3_site_passes.png)

![Space LiDAR at the site](results/screenshots/globe_4_space_lidar_flag.png)

### Northern hemisphere

![Region and satellites](results/screenshots/north_1_region_and_satellites.png)

![Constellation on the globe](results/screenshots/north_2_constellation_globe.png)

### More from the same design

![Mission summary](results/screenshots/india_mission_summary.png)

![Map filling in through clouds](results/screenshots/india_map_fill.png)

Flood use case on a synthetic floodplain:

- **True terrain:** the village floods only when the river rises above 3.1 m.
- **30 m LiDAR terrain model:** says 1.7 m. Averaging over 30 m cells lowers
  the embankment.
- **Today's free terrain model (30 m, ± 3 m):** floods the village even at
  normal river level.

At a river level of 1.5 m, the flooded area overlaps the truth with IoU 0.95
for the LiDAR model, against 0.25 for the free model.

![Flood](results/screenshots/india_flood.png)

### The other tabs

![RQ1](results/screenshots/tab_rq1.png)

![RQ2](results/screenshots/tab_rq2.png)

![RQ3](results/screenshots/tab_rq3.png)

![Validation](results/screenshots/tab_validation.png)
