function c = constants()
%CONSTANTS Physical constants used across the toolbox (SI units).
%   c = bhunetra.constants() returns a struct with the Earth radius (mean
%   and equatorial), flattening, gravitational parameter, rotation rate,
%   speed of light, Boltzmann constant and seconds per year.

c.Re = 6371e3;            % mean Earth radius, m
c.ReEq = 6378e3;          % equatorial radius, m
c.flattening = 3.3528e-3;
c.mu = 3.986e14;          % m^3/s^2
c.omegaE = 7.292115e-5;   % rad/s
c.c = 299792458;          % m/s
c.kB = 1.380649e-23;      % J/K
c.year = 3.154e7;         % s
end
