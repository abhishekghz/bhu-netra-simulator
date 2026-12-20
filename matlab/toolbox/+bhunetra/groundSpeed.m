function vg = groundSpeed(h)
%GROUNDSPEED Speed (m/s) of the point below a satellite at altitude h (m).
c = bhunetra.constants();
vg = c.Re*sqrt(c.mu) ./ (c.Re + h).^1.5;
end
