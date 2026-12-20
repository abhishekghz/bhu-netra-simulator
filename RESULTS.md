# BHU-NETRA simulator: results

All numbers below use the defaults: a 12 W laser at 405 km, 5 mJ shots, 55 %
cloud, an 80 % chance of a cloud-free look, and random overlap between
swaths. They are model results under the assumptions listed in
[SIMULATOR.md](SIMULATOR.md). Each can be reproduced in `web/index.html` or
with the Python package.

## Workbench

| Example | Result |
|---|---|
| Map a region (India, 30 m, every year) | 51 satellites at 38° |
| Satellite at 500 km, point 306 km away on the ground | 592 km line of sight, 56° elevation, 33 m footprint, ± 0.53 m height |
| 12 radar satellites at 550 km, 45°, pointing ± 30° | revisit about 2.3 h at 26° N |
| L-band radar, change detection, vehicle under 10 m crowns | about 52 % in one look, over 99 % within a day |

![Map a region](results/screenshots/workbench_region.png)
![Distance](results/screenshots/workbench_distance.png)
![Formula from a paper](results/screenshots/workbench_formula.png)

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

Mapping season (India, 30 m, every year): all year at 55 % cloud needs 51
satellites; the dry season only (Nov to Mar, about 25 % cloud) needs 73; the
monsoon only needs 273. Flying the 51 satellites on evenly spaced orbit planes
gives an 88 % cloud-free chance instead of 79 % on random orbits.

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

## Terrain map of a real site

Laser from RQ2, one shot every 30 m, 80 % of the site cloud-free:

| Site | LiDAR terrain, where measured | with cloud gaps filled | today's free DEM (GLO-30) |
|---|---|---|---|
| Kosi floodplain near Darbhanga | ± 0.36 m | ± 0.51 m | ± 2.67 m |
| Ghaghara near Bahraich | ± 0.32 m | ± 0.72 m | ± 2.00 m |
| Brahmaputra at Majuli | ± 0.29 m | ± 0.78 m | ± 1.85 m |

Real data: the free DEM sits 2.5 to 4.9 m above the ground under trees that are
6.7 to 8.5 m tall (Meta/WRI 1 m canopy map). It maps tree tops, not ground.

![Terrain](results/screenshots/tab_terrain.png)

## Flood

River up 2 m. Match of the flooded area with the truth (1 = perfect):

| Site | LiDAR terrain | free DEM |
|---|---|---|
| Kosi | **0.90** | 0.63 |
| Ghaghara | 0.85 | 0.59 |
| Majuli | 0.84 | 0.59 |

A model trained on past floods lifts the free DEM to 0.81 on the Kosi site;
the LiDAR terrain stays at 0.90.

![Flood](results/screenshots/tab_flood.png)

## Drone: what is under the trees

50 points per m², 60 % tree cover, half the vehicles under camouflage nets,
trained on 20 plots and tested on 10 new ones:

| Quantity | Value |
|---|---|
| Objects found | 84 % |
| Named correctly, of those found | 97 % |
| Vehicles found and named | 100 % |
| People found | 35 % (most hide under dense crowns) |

![Drone](results/screenshots/tab_drone.png)

![Trees hidden](results/screenshots/drone_trees_hidden.png)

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

### The other tabs

![RQ1](results/screenshots/tab_rq1.png)

![RQ2](results/screenshots/tab_rq2.png)

![RQ3](results/screenshots/tab_rq3.png)

![Validation](results/screenshots/tab_validation.png)

## Simulate (flown orbits)

| Run | Result |
|---|---|
| Radar example, 12 satellites at 550 km, 20 days | revisit flown 2.38 h, formula 2.28 h |
| Every look: flown distance vs slant-range formula | same to 1e-14 |
| Map a region, 51 satellites, 10 days carried on to a year | about 91 % of India seen clear (wanted 80 %) |

![Simulate, globe](results/screenshots/simulate_globe.png)
![Simulate, region](results/screenshots/simulate_region.png)

## India and border watch (radar)

24 L-band radar satellites at 550 km and 45°, pointing up to 30° off nadir;
a vehicle under 10 m of crown, two passes compared (change detection):
one look finds it 51.9 % of the time.

| Site | Latitude | Revisit, formula | Revisit, flown (20 days) | Time to find, formula |
|---|---|---|---|---|
| Western Ghats forest | 14.1° N | 1.37 h | within 4 % | 2.64 h |
| Kosi floodplain | 26.2° N | 1.14 h | within 4 % | 2.19 h |
| Thar desert, Jaisalmer | 26.9° N | 1.12 h | within 4 % | 2.15 h |
| Majuli, Brahmaputra | 27.0° N | 1.12 h | within 4 % | 2.15 h |
| Leh, Ladakh | 34.2° N | 0.88 h | within 4 % | 1.71 h |

Border watch (36 satellites, pointing up to 35°, seven points from the Rann of
Kutch to Tawang): revisit 0.48 to 0.65 h, a find expected within 0.9 to 1.25 h
at every point. A constellation written as TLE and read back flies exactly the
same looks as the design.

![India](results/screenshots/simulate_india.png)

