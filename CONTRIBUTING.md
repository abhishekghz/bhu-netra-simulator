# Contributing

Thank you for helping. Bug reports, new formulas, data readers, models and
examples are all welcome.

## Reporting a problem

Open an issue with what you did, what you expected and what happened. For a
Workbench design, attach the file from **Save**; for a wrong number, say which
paper or calculation you compared it with.

## Changing the code

1. Fork the repository and make a branch.
2. Keep the three versions in step: a model changed in `bhunetra/` (Python)
   is changed in `web/` (browser) and `matlab/toolbox/+bhunetra` (MATLAB) too,
   or the reason it is not is written down.
3. Run the checks:
   ```bash
   python -m pytest
   node web/check.js
   ```
   and in MATLAB `runtests('matlab/tests/toolboxTests.m')` (or Octave:
   `cd matlab/tests; toolboxTests`).
4. A new model or formula comes with a check against a published value or an
   independent calculation, and with its source in the code comment.
5. Open a pull request saying what changed and how it was checked.

## Style

Plain names, SI units inside the code (km and degrees only at the edges, and
said so), short comments that say why. Random numbers are drawn fresh in every
run; tests check results that hold for any draw.

## Licence

Contributions are under the MIT License of this repository.
