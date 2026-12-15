# Using the simulator from MATLAB

MATLAB can call the Python package directly, so there is one model and no
second copy to keep in step.

1. Install Python 3.9 or later with numpy and scipy (`pip install numpy scipy`).
2. In MATLAB (R2022a or later), point it at that Python once:
   `pyenv('Version', '/path/to/python')`.
3. Run `bhunetra_demo.m` from this folder. It sizes the constellation (RQ1),
   computes a link budget and height error (RQ2), finds the smallest hidden
   target (RQ3), plots satellites against resolution, maps a flood on a real site,
   and runs the drone target recognition.

Every Python function is reachable as `py.importlib.import_module('bhunetra.<module>')`;
pass keyword arguments with `pyargs`, and convert results with `double(...)`.

Other routes, if needed later:

* **MATLAB Compiler SDK / Production Server**, to ship a MATLAB app built on top of this.
* **A native MATLAB port** of chosen modules (for example the drone recognition),
  checked against `web/reference.js`, which holds reference values from the Python code.

The demo has not yet been run in MATLAB; please report any error message.
