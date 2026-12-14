"""Module B: LiDAR sensor and photon link budget.

Answers "what can one pulse see?": how many signal photons come back from the
ground, how many background (sunlight) and dark-count photons compete with
them, the chance of detecting the return, the footprint size, and the range
precision.

Conventions
-----------
* The ground is a Lambertian reflector: the fraction of light reflected into
  a receiver of area A at range h is rho * A / (pi * h^2).
  Hancock et al. (2021) eq. 2.1 uses 2*pi in place of pi, i.e. it carries an
  extra factor of 1/2 (a link margin). Use ``geometry_factor=2*math.pi`` to
  reproduce that paper; the physical default here is ``math.pi``.
* "Detected" photons are photo-electrons, i.e. after detector efficiency Q.
* Cloud: thin cloud or haze of optical depth tau_c multiplies the one-way
  transmittance by exp(-tau_c). Thick cloud (tau_c > ~3) blocks the shot; that
  loss is handled statistically by the cloud fraction in Module A. Sunlight
  scattered by the cloud itself is not modelled.
* Canopy: a fraction ``canopy_cover`` of the footprint is hidden by leaves, so
  only (1 - canopy_cover) of the signal comes from the ground. The canopy
  cover at which the ground is still found 90 % of the time is the "beam
  sensitivity" used by GEDI and Hancock et al.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, replace

from .constants import C_LIGHT, H_PLANCK

# Top-of-atmosphere solar spectral irradiance [W m^-2 nm^-1] (ASTM E-490, rounded).
SOLAR_IRRADIANCE = {532e-9: 1.86, 1064e-9: 0.64}


def photon_energy(wavelength_m: float) -> float:
    """Energy of one photon [J]."""
    return H_PLANCK * C_LIGHT / wavelength_m


def photons(energy_j: float, wavelength_m: float) -> float:
    """Number of photons in a given energy."""
    return energy_j / photon_energy(wavelength_m)


@dataclass(frozen=True)
class LidarSensor:
    """A spaceborne photon-counting lidar. Defaults are GEDI-like at 1064 nm."""
    wavelength_m: float = 1064e-9
    shot_energy_j: float = 5e-3           # energy per output beam per shot
    rep_rate_hz: float = 242.0            # shots per second per beam
    telescope_area_m2: float = 0.5
    detector_efficiency: float = 0.45     # Q
    beam_divergence_rad: float = 56e-6    # full angle; 56 urad * 405 km ~ 23 m (GEDI ~25 m)
    fov_rad: float = 120e-6               # receiver full field of view
    filter_bandwidth_nm: float = 0.8
    pulse_width_s: float = 15.6e-9        # FWHM
    timing_jitter_s: float = 0.2e-9       # detector + electronics, 1 sigma
    dark_count_hz: float = 1e3
    optics_transmission: float = 0.9      # receiver optics
    altitude_m: float = 405e3


@dataclass(frozen=True)
class Scene:
    """What the beam hits."""
    reflectance: float = 0.4              # bare-Earth (Hancock et al.)
    transmittance: float = 0.8            # one-way atmosphere
    slope_deg: float = 0.0
    sun_zenith_deg: float | None = None   # None = night
    range_gate_m: float = 300.0           # window searched for the ground return
    canopy_cover: float = 0.0             # fraction of the footprint hidden by canopy (0-1)
    cloud_optical_depth: float = 0.0      # thin cloud or haze; 0 = clear sky

    @property
    def path_transmittance(self) -> float:
        """One-way transmittance including cloud: tau * exp(-optical depth)."""
        return self.transmittance * math.exp(-self.cloud_optical_depth)


@dataclass(frozen=True)
class LinkBudget:
    footprint_m: float
    signal_photons: float          # detected signal photo-electrons per shot (whole footprint)
    ground_photons: float          # of which come from the ground under any canopy
    noise_rate_hz: float           # background + dark counts
    noise_in_gate: float           # noise counts in the whole range gate
    noise_in_pulse: float          # noise counts inside one pulse-width window
    detection_probability: float   # P(ground signal + noise >= threshold) in the pulse window
    false_alarm_per_gate: float    # expected noise-only threshold crossings in the gate
    threshold: int
    range_precision_m: float       # 1-sigma, from timing + pulse + terrain slope


def footprint_diameter(sensor: LidarSensor) -> float:
    """Ground footprint diameter [m] for a nadir beam."""
    return sensor.altitude_m * sensor.beam_divergence_rad


def signal_photons(sensor: LidarSensor, scene: Scene, geometry_factor: float = math.pi) -> float:
    """Detected signal photo-electrons per shot (lidar equation)."""
    h = sensor.altitude_m
    frac = (scene.reflectance * sensor.telescope_area_m2 / (geometry_factor * h**2)
            * scene.path_transmittance**2 * sensor.optics_transmission * sensor.detector_efficiency)
    return photons(sensor.shot_energy_j, sensor.wavelength_m) * frac


def background_rate(sensor: LidarSensor, scene: Scene) -> float:
    """Solar background photo-electron rate [counts/s]; zero at night."""
    if scene.sun_zenith_deg is None or scene.sun_zenith_deg >= 90:
        return 0.0
    e_sun = SOLAR_IRRADIANCE.get(sensor.wavelength_m)
    if e_sun is None:
        raise ValueError("no solar irradiance tabulated for this wavelength")
    cos_z = math.cos(math.radians(scene.sun_zenith_deg))
    # Lambertian radiance of the sunlit ground [W m^-2 sr^-1 nm^-1]
    radiance = e_sun * cos_z * scene.path_transmittance * scene.reflectance / math.pi
    solid_angle = math.pi * (sensor.fov_rad / 2) ** 2
    power = (radiance * sensor.filter_bandwidth_nm * solid_angle * sensor.telescope_area_m2
             * scene.path_transmittance * sensor.optics_transmission)
    return power / photon_energy(sensor.wavelength_m) * sensor.detector_efficiency


def _poisson_sf(k: int, mean: float) -> float:
    """P(X >= k) for X ~ Poisson(mean)."""
    if k <= 0:
        return 1.0
    term = math.exp(-mean)
    cdf = term
    for i in range(1, k):
        term *= mean / i
        cdf += term
    return max(0.0, 1.0 - cdf)


def link_budget(sensor: LidarSensor, scene: Scene = Scene(), *, threshold: int | None = None,
                geometry_factor: float = math.pi) -> LinkBudget:
    """Full single-shot link budget.

    If ``threshold`` is None, the smallest count threshold is chosen that keeps
    the expected noise-only crossings in the range gate below 0.01 per shot.
    """
    d = footprint_diameter(sensor)
    n_s = signal_photons(sensor, scene, geometry_factor)
    n_g = n_s * (1 - scene.canopy_cover)    # light that reaches the ground through canopy gaps
    rate = background_rate(sensor, scene) + sensor.dark_count_hz
    window_s = sensor.pulse_width_s
    gate_s = 2 * scene.range_gate_m / C_LIGHT
    n_windows = max(1.0, gate_s / window_s)
    noise_pulse = rate * window_s
    if threshold is None:
        threshold = 1
        while n_windows * _poisson_sf(threshold, noise_pulse) > 0.01:
            threshold += 1
    p_det = _poisson_sf(threshold, n_g + noise_pulse)
    p_fa = n_windows * _poisson_sf(threshold, noise_pulse)
    # range precision: per-photon timing spread / sqrt(N), plus terrain slope spread
    sigma_pulse = window_s / 2.355
    sigma_t = math.hypot(sigma_pulse, sensor.timing_jitter_s)
    sigma_timing_m = C_LIGHT * sigma_t / 2 / math.sqrt(max(n_g, 1.0))
    sigma_slope_m = d / 4 * math.tan(math.radians(scene.slope_deg))  # height spread over the footprint
    return LinkBudget(d, n_s, n_g, rate, rate * gate_s, noise_pulse, p_det, p_fa, threshold,
                      math.hypot(sigma_timing_m, sigma_slope_m))


def beam_sensitivity(sensor: LidarSensor, scene: Scene = Scene(), *, p_detect: float = 0.9,
                     geometry_factor: float = math.pi) -> float:
    """Largest canopy cover through which the ground is still detected with
    probability ``p_detect`` (bisection on canopy cover)."""
    lo, hi = 0.0, 1.0
    if link_budget(sensor, replace(scene, canopy_cover=0.0), geometry_factor=geometry_factor).detection_probability < p_detect:
        return 0.0
    for _ in range(40):
        mid = (lo + hi) / 2
        ok = link_budget(sensor, replace(scene, canopy_cover=mid),
                         geometry_factor=geometry_factor).detection_probability >= p_detect
        lo, hi = (mid, hi) if ok else (lo, mid)
    return lo
