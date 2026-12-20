% BHU-NETRA Toolbox
% Version 1.0.0 20-Dec-2026
% Spaceborne LiDAR and radar mission simulator: constellation sizing,
% viewing geometry, revisit, hidden-target detection and orbit simulation.
%
% Simulation
%   bhunetra.indiaWatch           - Radar satellites watching five sites across India
%   bhunetra.borderWatch          - Radar satellites watching posts along the land frontier
%   bhunetra.radarScenario        - Build a set-up for one radar constellation
%   bhunetra.simulate             - Fly the satellites over a rotating Earth
%   bhunetra.predict              - Revisit and time to find expected from the formulas
%   bhunetra.report               - Per-site table, flown against the formulas
%   bhunetra.plotSimulation       - Map of tracks, sites, stations and links
%   bhunetra.workbench            - Workbench (blocks, wires, formulas) in a MATLAB window
%
% Your data and your model
%   bhunetra.readTLE              - Real satellites from two-line elements
%   bhunetra.readPoints           - LiDAR points from LAS or text
%   bhunetra.rasterize            - Points to image channels (vehicle layer, heights, density)
%   bhunetra.detect               - Run your trained network (or a function) over the data
%   bhunetra.evaluate             - Found, missed and false alarms against known targets
%
% Orbit and geometry
%   bhunetra.orbitPeriod          - Period of a circular orbit
%   bhunetra.orbitalVelocity      - Orbital speed
%   bhunetra.groundSpeed          - Speed of the point below the satellite
%   bhunetra.slantRange           - Satellite to ground distance from elevation
%   bhunetra.offNadirFromElevation
%   bhunetra.elevationFromOffNadir
%   bhunetra.incidenceFromOffNadir
%   bhunetra.offNadirFromIncidence
%   bhunetra.groundDistance       - Ground distance to a point seen off nadir
%   bhunetra.latitudeCircumference
%
% Coverage
%   bhunetra.platform             - Space LiDAR platform settings
%   bhunetra.energyPerShot        - Laser energy per shot (Hancock et al. 2021)
%   bhunetra.swathWidth           - LiDAR swath for a ground resolution
%   bhunetra.overpassesNeeded     - Passes needed for a clear look under cloud
%   bhunetra.satellitesForLatitude
%   bhunetra.looksPerSecond       - Look rate at a latitude for one satellite
%   bhunetra.revisitHours         - Mean revisit for N satellites
%   bhunetra.region               - Named latitude/longitude boxes
%
% Radar and detection
%   bhunetra.sarBand              - C, L and P band radar settings
%   bhunetra.sar                  - Resolution, swath, gain and noise floor
%   bhunetra.foliageLoss          - Loss through tree crowns (Weissberger)
%   bhunetra.targetToClutter      - Target to clutter ratio under trees
%   bhunetra.detectionCfar        - Chance of finding a target (CFAR)
%   bhunetra.radarDetection       - Chance one radar look finds a vehicle under trees
%   bhunetra.timeToFind           - Expected time to find, chance within a window
%   bhunetra.fuse                 - Several independent sensors combined
%
% Examples (in the examples folder): indiaDemo, borderDemo, dataDemo, formulasDemo
