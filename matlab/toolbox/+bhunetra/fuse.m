function p = fuse(ps)
%FUSE Chance that at least one of several independent sensors finds the target.
p = 1 - prod(1 - ps(:));
end
