"""Physical constants and Earth model values used across the simulator.

Values follow Hancock et al. (2021), section 2, wherever that paper states
one, so that its published results can be reproduced exactly.
"""

C_LIGHT = 299_792_458.0          # speed of light [m/s]
H_PLANCK = 6.626_070_15e-34      # Planck constant [J s]

MU_EARTH = 3.986e14              # standard gravitational parameter GM [m^3/s^2] (Hancock eq. 2.9)
R_EARTH_MEAN = 6_371e3           # mean Earth radius [m] (Hancock eq. 2.9)
R_EARTH_EQ = 6_378e3             # equatorial radius [m] (Hancock eq. 2.8)
FLATTENING = 3.3528e-3           # WGS84 flattening (Hancock eq. 2.8)
J2 = 1.082_626_68e-3             # Earth's J2 zonal harmonic (for orbit precession)
OMEGA_EARTH = 7.292_115e-5       # Earth rotation rate [rad/s]

SECONDS_PER_YEAR = 3.154e7       # as used in Hancock eq. 2.10
