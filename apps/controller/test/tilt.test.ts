import { describe, expect, it } from 'vitest';
import { OneEuroFilter } from '../src/input/OneEuroFilter.ts';
import { paddleAngle, sideElevation } from '../src/input/tiltMath.ts';

const DEG = Math.PI / 180;
type Vector = [number, number, number];

/**
 * Independent model of a phone: the world-space directions of its axes (x right, y top,
 * z out of the screen; world z is up), starting flat with the top pointing away.
 */
class Phone {
  axes: [Vector, Vector, Vector] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];

  #rotate(axis: Vector, degrees: number): this {
    const c = Math.cos(degrees * DEG);
    const s = Math.sin(degrees * DEG);
    const [x, y, z] = axis;
    this.axes = this.axes.map(([a, b, d]) => {
      const dot = (a * x + b * y + d * z) * (1 - c);
      return [
        a * c + (y * d - z * b) * s + x * dot,
        b * c + (z * a - x * d) * s + y * dot,
        d * c + (x * b - y * a) * s + z * dot,
      ];
    }) as typeof this.axes;
    return this;
  }

  /** Turned flat on the table, counterclockwise seen from above. */
  spin(degrees: number) { return this.#rotate([0, 0, 1], degrees); }
  /** Player-facing axes: raise the far edge, then raise the player's right side. */
  raiseRight(degrees: number) { return this.#rotate([0, -1, 0], degrees); }
  pitch(degrees: number) {
    // About the phone's own left-right axis, as the player sees it.
    const right = this.right!;
    return this.#rotate(right, degrees);
  }
  right: Vector | null = null;
  /** Records which device axis points to the player's right. */
  hold(pick: (phone: Phone) => Vector) { this.right = pick(this); return this; }

  /** What the W3C specification says the sensor reports for this attitude. */
  get reading() {
    const [x, y, z] = this.axes;
    const beta = Math.asin(y[2]) / DEG;
    const gamma = Math.atan2(-x[2], z[2]) / DEG;
    return { beta, gamma };
  }
}

const landscapes = [
  { name: 'top of phone to the left', spin: 90, screen: 90, right: (p: Phone): Vector => p.axes[1].map((v) => -v) as Vector },
  { name: 'top of phone to the right', spin: -90, screen: 270, right: (p: Phone): Vector => p.axes[1] },
];

describe.each(landscapes)('sideways tilt, $name', ({ spin, screen, right }) => {
  const measure = (tilt: number, pitch: number) => {
    const phone = new Phone().spin(spin).raiseRight(tilt).hold(right).pitch(pitch);
    const { beta, gamma } = phone.reading;
    return sideElevation(beta, gamma, screen);
  };

  it('equals how far the right side is raised', () => {
    for (const tilt of [-50, -10, 0, 5, 30]) expect(measure(tilt, 0)).toBeCloseTo(tilt);
  });

  it('is unaffected by tilting forwards or backwards', () => {
    for (const pitch of [-60, -20, 15, 45, 80]) {
      expect(measure(20, pitch)).toBeCloseTo(20);
      expect(measure(0, pitch)).toBeCloseTo(0);
    }
  });
});

describe('paddleAngle', () => {
  const response = { deadZone: 1, sensitivity: 2, maxAngle: 60 };

  it('turns counterclockwise when the right side goes up', () => {
    expect(paddleAngle(11, response)).toBeCloseTo(-20 * DEG);
    expect(paddleAngle(-11, response)).toBeCloseTo(20 * DEG);
  });

  it('ignores the dead zone without a jump at its edge', () => {
    expect(paddleAngle(0.9, response)).toBe(0);
    expect(Math.abs(paddleAngle(1.01, response))).toBeLessThan(0.1 * DEG);
  });

  it('stops at the maximum angle', () => {
    expect(paddleAngle(-80, response)).toBeCloseTo(60 * DEG);
  });
});

describe('OneEuroFilter', () => {
  const create = () => new OneEuroFilter({ minCutoff: 3, beta: 0.12, derivativeCutoff: 4 });

  it('calms jitter while the phone is still', () => {
    const filter = create();
    const outputs = Array.from({ length: 120 }, (_, i) => filter.next(i % 2 ? 0.3 : -0.3, i * 16.7)).slice(60);
    expect(Math.max(...outputs) - Math.min(...outputs)).toBeLessThan(0.25);
  });

  it('follows a fast tilt within a couple of frames', () => {
    const filter = create();
    // 30 degrees in 150 ms.
    let output = 0;
    for (let i = 0; i < 60; i++) output = filter.next(0, i * 16.7);
    for (let i = 1; i <= 9; i++) output = filter.next((30 * i) / 9, (59 + i) * 16.7);
    expect(output).toBeGreaterThan(22);
  });
});
