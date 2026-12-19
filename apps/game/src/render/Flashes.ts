import { Container, Graphics } from 'pixi.js';

interface Flash {
  age: number;
  life: number;
  draw(graphics: Graphics, progress: number): void;
}

const easeOut = (t: number) => 1 - (1 - t) ** 3;

/** Short-lived feedback: rings, sparks and wall flashes. */
export class Flashes {
  readonly view = new Container();
  readonly #graphics = new Graphics();
  #flashes: Flash[] = [];

  constructor() {
    this.#graphics.blendMode = 'add';
    this.view.addChild(this.#graphics);
  }

  ring(x: number, y: number, color: number, from: number, to: number, life = 0.35): void {
    this.#add(life, (g, t) => {
      g.circle(x, y, from + (to - from) * easeOut(t)).stroke({ width: 4 * (1 - t) + 0.5, color, alpha: 0.8 * (1 - t) });
    });
  }

  /** Sparks thrown out around a direction. */
  sparks(x: number, y: number, nx: number, ny: number, color: number, count: number, reach: number): void {
    const base = Math.atan2(ny, nx);
    for (let i = 0; i < count; i++) {
      const angle = base + (Math.random() - 0.5) * 2.2;
      const distance = reach * (0.4 + Math.random() * 0.6);
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      this.#add(0.25 + Math.random() * 0.2, (g, t) => {
        const head = distance * easeOut(t);
        const tail = Math.max(0, head - 22 * (1 - t));
        g.moveTo(x + dx * tail, y + dy * tail)
          .lineTo(x + dx * head, y + dy * head)
          .stroke({ width: 3, color, alpha: 1 - t, cap: 'round' });
      });
    }
  }

  /** A stretch of wall lighting up. */
  wall(x: number, y: number, nx: number, ny: number, color: number, strength: number): void {
    this.#add(0.4, (g, t) => {
      const half = 30 + 110 * strength * easeOut(t);
      const [dx, dy] = [Math.abs(ny) * half, Math.abs(nx) * half];
      g.moveTo(x - dx, y - dy)
        .lineTo(x + dx, y + dy)
        .stroke({ width: 7, color, alpha: (1 - t) * (0.35 + 0.65 * strength), cap: 'round' });
    });
  }

  clear(): void {
    this.#flashes = [];
  }

  draw(seconds: number): void {
    this.#graphics.clear();
    this.#flashes = this.#flashes.filter((flash) => {
      flash.age += seconds;
      if (flash.age >= flash.life) return false;
      flash.draw(this.#graphics, flash.age / flash.life);
      return true;
    });
  }

  #add(life: number, draw: Flash['draw']): void {
    this.#flashes.push({ age: 0, life, draw });
  }
}
