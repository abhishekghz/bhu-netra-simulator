function scr = targetToClutter(rcsDbsm, foliageDb, sigma0Db, neszDb, cellM2)
%TARGETTOCLUTTER Signal-to-clutter ratio (linear) for a target under trees.
%   scr = sigma_t 10^(-L/10) / ((sigma0 + NESZ) A_cell)
sig = 10.^((rcsDbsm - foliageDb)/10);
clutter = (10.^(sigma0Db/10) + 10.^(neszDb/10)) .* cellM2;
scr = sig ./ clutter;
end
