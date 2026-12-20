function d = webFolder()
%WEBFOLDER Folder that holds the simulator web pages (index.html, land.js).
%   Inside the installed toolbox this is <toolbox>/web; in a copy of the
%   repository it is the top-level web folder.
here = fileparts(mfilename('fullpath'));
tries = {fullfile(here, '..', 'web'), fullfile(here, '..', '..', '..', 'web')};
for k = 1:numel(tries)
    if exist(fullfile(tries{k}, 'index.html'), 'file')
        d = tries{k};
        return
    end
end
error('bhunetra:web', 'Cannot find the web folder next to the toolbox.');
end
