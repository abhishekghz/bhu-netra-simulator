function T = orbitPeriod(h)
%ORBITPERIOD Period (s) of a circular orbit at altitude h (m).
c = bhunetra.constants();
T = 2*pi*sqrt((c.Re + h).^3 / c.mu);
end
