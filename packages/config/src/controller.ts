/** Settings the player can change on the phone. */
export interface ControllerSettings {
  /** Arena units travelled per CSS pixel of thumb movement. */
  moveSensitivity: number;
  /** Paddle degrees per degree of phone tilt. */
  tiltSensitivity: number;
  /** Largest paddle angle, in degrees. */
  maxAngle: number;
}

export const DEFAULT_CONTROLLER_SETTINGS: ControllerSettings = {
  moveSensitivity: 4,
  tiltSensitivity: 1.6,
  maxAngle: 60,
};

export const CONTROLLER_SETTING_RANGES: Record<
  keyof ControllerSettings,
  { min: number; max: number; step: number }
> = {
  moveSensitivity: { min: 1.5, max: 8, step: 0.25 },
  tiltSensitivity: { min: 0.5, max: 3, step: 0.1 },
  maxAngle: { min: 20, max: 85, step: 5 },
};

/** Input processing on the phone. Angles in degrees, times in milliseconds. */
export const CONTROLLER_INPUT = {
  /** Tilt around neutral that is ignored. */
  deadZone: 1,
  /**
   * One Euro filter: `minCutoff` (Hz) sets smoothing while the phone is still,
   * `beta` how fast smoothing fades once it moves.
   */
  filter: { minCutoff: 3, beta: 0.12, derivativeCutoff: 4 },
  /** Calibration averages the tilt over this window, so the tap itself doesn't skew it. */
  calibrationWindowMs: 300,
  /** With no sensor reading for this long after enabling, tilt counts as unavailable. */
  sensorTimeoutMs: 1500,
  tap: { maxDurationMs: 300, maxTravelPx: 14 },
  /** Without tilt, dragging on the right pad turns the paddle: degrees per CSS pixel. */
  fallbackDegreesPerPx: 0.5,
  /** Never send more often than this. */
  minSendIntervalMs: 10,
  /** Resend unchanged input this often, so the host knows the phone is alive. */
  heartbeatMs: 150,
};
