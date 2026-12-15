%BHUNETRA_DEMO  Call the BHU-NETRA Python simulator from MATLAB.
%   Needs MATLAB R2022a or later and Python 3.9+ with numpy and scipy installed.
%   Run once:  pyenv('Version', '/path/to/python')   (check with: pyenv)
%   Then run this script from the simulator/matlab folder.
%   Not yet tested in MATLAB here; please report any error.

simdir = fullfile(fileparts(mfilename('fullpath')), '..');
if count(py.sys.path, simdir) == 0
    insert(py.sys.path, int32(0), simdir);
end
H  = py.importlib.import_module('bhunetra.hancock');
RG = py.importlib.import_module('bhunetra.regional');
L  = py.importlib.import_module('bhunetra.linkbudget');
G  = py.importlib.import_module('bhunetra.geolocation');
E  = py.importlib.import_module('bhunetra.hidden');
TR = py.importlib.import_module('bhunetra.terrain');
DR = py.importlib.import_module('bhunetra.drone');

%% RQ1: satellites for a 30 m map, refreshed every year
p = H.HANCOCK_REFERENCE;
india = RG.size_region(p, 30, 1, pyargs('overlap', 'random'));
north = RG.size_region(p, 30, 1, pyargs('region', RG.NORTHERN_HEMISPHERE, 'overlap', 'random'));
globe = H.best_constellation(H.swath_width(p, 30), 1, pyargs('passes_per_orbit', int32(1), 'overlap', 'random'));
fprintf('India: %d satellites at %d deg\n', int64(india.satellites), int64(india.inclination_deg));
fprintf('Northern hemisphere: %d satellites\n', int64(north.satellites));
fprintf('Whole Earth: %d satellites\n', int64(globe.total));

% Satellites vs resolution for India (a MATLAB plot of Python results)
res = [5 10 15 20 25 30 40 50];
n = zeros(size(res));
for k = 1:numel(res)
    n(k) = double(RG.size_region(p, res(k), 1, pyargs('overlap', 'random')).satellites);
end
figure; semilogy(res, n, 'o-'); grid on
xlabel('Map resolution (m)'); ylabel('Satellites'); title('India, new map every year')

%% RQ2: link budget and height error
lb = L.link_budget(L.LidarSensor(), L.Scene(pyargs('canopy_cover', 0.5, 'slope_deg', 10)));
eb = G.error_budget(405e3, lb.range_precision_m, G.ARCSEC, 0.05, 10);
fprintf('Ground found: %.1f %%, height error (1 sigma): %.2f m\n', ...
        100 * double(lb.detection_probability), double(eb.vertical_m));

%% RQ3: smallest hidden target under 70 % canopy, 10 m footprint and spacing
s = E.Sampling(pyargs('footprint_m', 10, 'spacing_m', 10));
out = E.smallest_detectable(E.HiddenScene(), s, pyargs('n_tiles', int32(150)));
fprintf('Smallest detectable square target: %g m\n', double(out{1}));

%% Terrain and flood: a real site (Kosi floodplain near Darbhanga)
site = TR.load_site('darbhanga');
ground = double(site.get('ground'));            % 200 x 200, 30 m grid, m above the local base
h = TR.hand(site.get('ground'), site.get('res'));   % height above the nearest river channel
hand = double(h.get('hand'));
figure; imagesc(flipud(ground)); axis image; colorbar; title('Ground height (m), Kosi floodplain')
figure; imagesc(flipud(hand < 2)); axis image; title('Under water when the river rises 2 m')
fprintf('Flooded at +2 m: %.1f km2\n', nnz(hand < 2) * 30 * 30 / 1e6);

%% Drone: what is under the trees (Tier-2 recognition)
r = DR.run_atr(pyargs('density', 50, 'cover', 0.6, 'closure', 0.8));
conf = double(r.get('confusion'));              % rows: vehicle, tent, person, bush; last column: not found
fprintf('Objects found: %.0f %%, named correctly: %.0f %%\n', 100 * double(r.get('found')), 100 * double(r.get('accuracy')));
disp(array2table(conf, 'RowNames', {'vehicle', 'tent', 'person', 'bush'}, ...
     'VariableNames', {'vehicle', 'tent', 'person', 'bush', 'not_found'}));
