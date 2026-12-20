function el = elevationFromOffNadir(h, eta)
%ELEVATIONFROMOFFNADIR Elevation (deg) of the satellite seen from the ground
%   when it looks eta (deg) off nadir from altitude h (m).
c = bhunetra.constants();
el = acosd(min(1, (c.Re + h).*sind(eta)/c.Re));
end
