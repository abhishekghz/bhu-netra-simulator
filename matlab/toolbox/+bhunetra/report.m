function T = report(res)
%REPORT Per-site summary of a simulation: flown against the formulas.
%   bhunetra.report(res) prints the table; T = bhunetra.report(res) also
%   returns it as a struct array (use struct2table in MATLAB for a table).
n = numel(res.sites);
T = struct('site', res.sites, 'looks', num2cell(res.looks), ...
    'revisit_flown_h', num2cell(res.revisitFlown), 'revisit_formula_h', num2cell(res.revisitFormula), ...
    'found', num2cell(res.found), 'first_found_h', num2cell(res.firstFound/3600), ...
    'time_to_find_formula_h', num2cell(res.findFormula), 'chance_in_24h', num2cell(res.p24));
fprintf('\n%s, %g days flown\n', res.scenario.name, res.days);
fprintf('%-28s %6s %9s %9s %6s %9s %9s %7s\n', 'Site', 'Looks', 'Rev flown', 'Rev form', 'Found', 'First (h)', 'Find form', '24 h');
for k = 1:n
    fprintf('%-28s %6d %8.2fh %8.2fh %6d %9.1f %8.2fh %6.1f%%\n', res.sites{k}, res.looks(k), res.revisitFlown(k), ...
        res.revisitFormula(k), res.found(k), res.firstFound(k)/3600, res.findFormula(k), 100*res.p24(k));
end
fprintf('Downlinks: %d', res.downlinks);
for k = 1:numel(res.regions)
    fprintf(' | %s seen: %.1f %%', res.regions(k).name, 100*res.regions(k).seen);
end
fprintf('\n\n');
if nargout == 0, clear T; end
end
