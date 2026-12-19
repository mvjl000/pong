import type { GameEngine, PlayerId } from '@tiltball/game-engine';

const TURN_SPEED = 3.2;
const MAX_ANGLE = 1.2;
const LEFT = new Set(['ArrowLeft', 'KeyA', 'KeyQ']);
const RIGHT = new Set(['ArrowRight', 'KeyD', 'KeyE']);

/** Mouse and keyboard stand-in for the phone, for trying and tuning the game without one. */
export class MouseInput {
  readonly #engine: GameEngine;
  readonly #player: PlayerId;
  readonly #toArena: (clientX: number, clientY: number) => { x: number; y: number };
  readonly #keys = new Set<string>();
  readonly #listeners = new AbortController();
  #pointer: { x: number; y: number } | null = null;
  /** Where across the arena the pointer was on the last update. */
  #lastX: number | null = null;
  #angle = 0;

  constructor(
    engine: GameEngine,
    player: PlayerId,
    toArena: (clientX: number, clientY: number) => { x: number; y: number },
  ) {
    this.#engine = engine;
    this.#player = player;
    this.#toArena = toArena;
    const { signal } = this.#listeners;
    window.addEventListener('pointermove', (e) => (this.#pointer = { x: e.clientX, y: e.clientY }), { signal });
    window.addEventListener('pointerdown', () => engine.command(player, { type: 'swing' }), { signal });
    window.addEventListener('keydown', (e) => this.#keys.add(e.code), { signal });
    window.addEventListener('keyup', (e) => this.#keys.delete(e.code), { signal });
    window.addEventListener('blur', () => this.#keys.clear(), { signal });
    window.addEventListener('wheel', (e) => this.#turn(e.deltaY * 0.002), { signal, passive: true });
  }

  update(seconds: number): void {
    for (const key of this.#keys) {
      if (LEFT.has(key)) this.#turn(-TURN_SPEED * seconds);
      if (RIGHT.has(key)) this.#turn(TURN_SPEED * seconds);
    }
    this.#engine.command(this.#player, { type: 'rotate', angle: this.#angle });

    const player = this.#engine.player(this.#player);
    if (!this.#pointer || !player) return;
    const { paddle, effects } = player;
    const { x, y } = this.#toArena(this.#pointer.x, this.#pointer.y);
    // The paddle follows the pointer, but with its steering flipped it can only go by the
    // pointer's movement, like a phone; chasing a spot the wrong way round would never arrive.
    const dx = x - (effects.flip ? (this.#lastX ?? x) : paddle.targetX);
    this.#engine.command(this.#player, { type: 'move', dx, dy: y - paddle.targetY });
    this.#lastX = x;
  }

  stop(): void {
    this.#listeners.abort();
  }

  #turn(delta: number): void {
    this.#angle = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, this.#angle + delta));
  }
}
