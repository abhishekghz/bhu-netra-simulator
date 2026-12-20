function R = slantRange(h, el)
%SLANTRANGE Distance (m) from a satellite at altitude h (m) to a point that
%   sees it at elevation el (deg) above the horizon.
c = bhunetra.constants();
R = sqrt((c.Re + h).^2 - (c.Re*cosd(el)).^2) - c.Re*sind(el);
end
