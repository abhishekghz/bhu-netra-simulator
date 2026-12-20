function v = orbitalVelocity(h)
%ORBITALVELOCITY Speed (m/s) on a circular orbit at altitude h (m).
c = bhunetra.constants();
v = sqrt(c.mu ./ (c.Re + h));
end
