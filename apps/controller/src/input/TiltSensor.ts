import { CONTROLLER_INPUT } from '@tiltball/config';
import { OneEuroFilter } from './OneEuroFilter.ts';
import { sideElevation } from './tiltMath.ts';
import { facing } from './watchFacing.ts';

export type SensorAccess = 'granted' | 'denied' | 'unavailable';

/** Safari's extra gate on motion data, missing from TypeScript's types. */
interface PermissionGate {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

const gate = (): PermissionGate => (window.DeviceOrientationEvent ?? {}) as PermissionGate;

/** While the browser flips, the angle can be wrong for a moment. */
const SETTLE_MS = 300;

/** Reads the phone's sideways tilt, smoothed and relative to a calibrated neutral position. */
export class TiltSensor {
  readonly #filter = new OneEuroFilter(CONTROLLER_INPUT.filter);
  readonly #onChange: () => void;
  #recent: { time: number; elevation: number }[] = [];
  #smoothed = 0;
  #neutral = 0;
  #angle: number | null = null;
  #angleChangedAt: number | null = null;
  #onFirstReading: (() => void) | null = null;

  constructor(onChange: () => void) {
    this.#onChange = onChange;
  }

  /** On iOS the user must allow motion access, in response to a tap. */
  static get needsPermission(): boolean {
    return typeof gate().requestPermission === 'function';
  }

  /** Degrees the right side is raised, relative to neutral. */
  get elevation(): number {
    return this.#smoothed - this.#neutral;
  }

  /** Call from a tap handler. Resolves once real readings arrive or clearly never will. */
  async enable(): Promise<SensorAccess> {
    if (!window.isSecureContext || !window.DeviceOrientationEvent) return 'unavailable';
    try {
      if ((await gate().requestPermission?.()) === 'denied') return 'denied';
    } catch {
      return 'denied';
    }
    window.removeEventListener('deviceorientation', this.#read);
    window.addEventListener('deviceorientation', this.#read);
    return new Promise((resolve) => {
      const timeout = setTimeout(() => {
        this.#onFirstReading = null;
        window.removeEventListener('deviceorientation', this.#read);
        resolve('unavailable');
      }, CONTROLLER_INPUT.sensorTimeoutMs);
      this.#onFirstReading = () => {
        clearTimeout(timeout);
        this.#onFirstReading = null;
        resolve('granted');
      };
    });
  }

  /** Makes the current position neutral, averaging out the wobble of the tap itself. */
  calibrate(): void {
    if (this.#recent.length === 0) return;
    this.#neutral = this.#recent.reduce((sum, r) => sum + r.elevation, 0) / this.#recent.length;
  }

  #read = (event: DeviceOrientationEvent): void => {
    if (event.beta === null || event.gamma === null) return;
    const time = performance.now();
    const angle = this.#settledAngle(time);
    const elevation = sideElevation(event.beta, event.gamma, angle);
    this.#recent = this.#recent.filter((r) => time - r.time < CONTROLLER_INPUT.calibrationWindowMs);
    this.#recent.push({ time, elevation });
    this.#smoothed = this.#filter.next(elevation, time);
    this.#onFirstReading?.();
    this.#onChange();
  };

  #settledAngle(time: number): number {
    const { angle } = facing.get();
    if (this.#angle === null || angle === this.#angle) {
      this.#angleChangedAt = null;
      return (this.#angle = angle);
    }
    this.#angleChangedAt ??= time;
    if (time - this.#angleChangedAt < SETTLE_MS) return this.#angle;
    // The phone is held the other way round, so "right" is now a different edge of it.
    this.#angleChangedAt = null;
    this.#filter.reset();
    this.#recent = [];
    return (this.#angle = angle);
  }
}
