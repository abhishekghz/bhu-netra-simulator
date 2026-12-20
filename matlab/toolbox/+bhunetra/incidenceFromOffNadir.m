function th = incidenceFromOffNadir(h, eta)
%INCIDENCEFROMOFFNADIR Incidence angle (deg) on the ground for a look eta (deg) off nadir.
c = bhunetra.constants();
th = asind(min(1, (c.Re + h)/c.Re .* sind(eta)));
end
