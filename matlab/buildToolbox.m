function buildToolbox(version)
%BUILDTOOLBOX Package the BHU-NETRA toolbox as an installable .mltbx file.
%   buildToolbox            builds version 1.0.0
%   buildToolbox('1.1.0')   builds another version
%   The web Workbench is copied in, so the toolbox works on its own.
%   Output: matlab/build/BHU-NETRA-<version>.mltbx. Needs MATLAB R2023a or later.
if nargin < 1, version = '1.0.0'; end
here = fileparts(mfilename('fullpath'));
stage = fullfile(here, 'build', 'BHU-NETRA');
if exist(stage, 'dir'), rmdir(stage, 's'); end
mkdir(stage);
copyfile(fullfile(here, 'toolbox', '*'), stage);
web = fullfile(here, '..', 'web');
mkdir(fullfile(stage, 'web'));
files = [dir(fullfile(web, '*.js')); dir(fullfile(web, '*.html'))];
for f = files'
    if ~any(strcmp(f.name, {'check.js', 'checks.js', 'reference.js'}))
        copyfile(fullfile(web, f.name), fullfile(stage, 'web'));
    end
end
lic = {fullfile(here, '..', 'LICENSE'), fullfile(here, '..', '..', 'LICENSE')};
lic = lic(cellfun(@(f) exist(f, 'file') == 2, lic));
if ~isempty(lic), copyfile(lic{1}, stage); end

opts = matlab.addons.toolbox.ToolboxOptions(stage, 'e8830daf-443a-42c1-b432-9748ed531dd8');
opts.ToolboxName = 'BHU-NETRA';
opts.ToolboxVersion = version;
opts.AuthorName = 'Abhishek Gautam';
opts.AuthorCompany = 'CSIR-CSIO and AcSIR';
opts.Summary = 'Spaceborne LiDAR and radar mission simulator: sizing, revisit, hidden targets, orbit simulation.';
opts.Description = ['Workbench of blocks, wires and formulas from the literature, and an orbit ' ...
    'simulator that flies LiDAR and radar constellations over a rotating Earth: looks at chosen ' ...
    'sites, hidden-target detection under trees, downlinks to ground stations and region coverage. ' ...
    'Examples for India and for watching the land frontier. By Abhishek Gautam with Arti, ' ...
    'AcSIR Societal Programme 2026, CSIR-CSIO.'];
opts.ToolboxMatlabPath = {stage, fullfile(stage, 'examples')};
opts.MinimumMatlabRelease = 'R2020b';
opts.OutputFile = fullfile(here, 'build', ['BHU-NETRA-' version '.mltbx']);
matlab.addons.toolbox.packageToolbox(opts);
fprintf('Built %s\n', opts.OutputFile);
end
