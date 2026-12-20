function fig = workbench()
%WORKBENCH Open the BHU-NETRA Workbench (blocks, wires, formulas) in MATLAB.
%   bhunetra.workbench() opens the same Workbench as the web simulator in a
%   MATLAB window. Build or load a design, then press "Send to MATLAB": the
%   design arrives in the base workspace as
%     bhuDesign    the blocks and wires
%     bhuResults   every block's outputs
%     bhuScenario  the simulation set-up, ready for bhunetra.simulate
%   Needs MATLAB R2019b or later (uihtml).
fig = uifigure('Name', 'BHU-NETRA Workbench', 'Position', [60 60 1440 880]);
h = uihtml(fig, 'Position', [0 0 fig.Position(3:4)]);
h.HTMLSource = fullfile(bhunetra.webFolder(), 'index.html');
h.DataChangedFcn = @received;
fig.AutoResizeChildren = 'off';
fig.SizeChangedFcn = @(f, ~) set(h, 'Position', [0 0 f.Position(3:4)]);
if nargout == 0, clear fig; end
end

function received(src, ~)
d = jsondecode(src.Data);
assignin('base', 'bhuDesign', d.design);
assignin('base', 'bhuResults', d.results);
if isfield(d, 'scenario') && ~isempty(d.scenario)
    sc = d.scenario;
    if isempty(sc.sites), sc.sites = struct('name', {}, 'lat', {}, 'lon', {}); end
    if isempty(sc.stations), sc.stations = struct('name', {}, 'lat', {}, 'lon', {}, 'mask', {}); end
    if isempty(sc.regions), sc.regions = struct('name', {}, 'lat', {}, 'lon', {}); end
    assignin('base', 'bhuScenario', sc);
end
fprintf('Received "%s" (%d blocks). Try: res = bhunetra.simulate(bhuScenario, 2); bhunetra.report(res)\n', ...
    d.design.name, numel(d.design.blocks));
end
