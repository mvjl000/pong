import { type GameConfig, SOUND } from '@tiltball/config';
import { type GameEvent, isTrap } from '@tiltball/game-engine';
import {
  playAttack,
  playBallLost,
  playEffectCollected,
  playHarmfulEffect,
  playPaddleBreak,
  playSoftHit,
  playTimedHit,
  playWallHit,
} from './synth.ts';

/** `blocked`: switched on, but the browser waits for a click or key press on this page first. */
export type SoundStatus = 'on' | 'off' | 'blocked';

const STORAGE_KEY = 'tiltball-sound';
/** How far sounds move towards the side where they happen; full stereo would be distracting. */
const STEREO_WIDTH = 0.6;

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

/** Turns game events into sound. */
export class SoundEffects {
  readonly #onStatus: (status: SoundStatus) => void;
  readonly #config: GameConfig;
  readonly #context = new AudioContext();
  readonly #master = this.#context.createGain();
  readonly #lastPlayed = new Map<string, number>();
  #enabled = readPreference();

  constructor(config: GameConfig, onStatus: (status: SoundStatus) => void) {
    this.#config = config;
    this.#onStatus = onStatus;
    this.#master.gain.value = SOUND.master;
    // Keeps several sounds at once from distorting.
    this.#master.connect(this.#context.createDynamicsCompressor()).connect(this.#context.destination);

    this.#context.addEventListener('statechange', () => this.#report());
    for (const type of ['pointerdown', 'keydown'] as const) window.addEventListener(type, () => this.#unlock());
    this.#report();
  }

  get status(): SoundStatus {
    if (!this.#enabled) return 'off';
    return this.#context.state === 'running' ? 'on' : 'blocked';
  }

  setEnabled(enabled: boolean): void {
    this.#enabled = enabled;
    try {
      localStorage.setItem(STORAGE_KEY, enabled ? 'on' : 'off');
    } catch {
      // Without storage the choice lasts for this visit.
    }
    this.#unlock();
    this.#report();
  }

  handle(event: GameEvent): void {
    switch (event.type) {
      case 'paddle-hit':
        if (event.timed) {
          this.#play('timed', event.x, SOUND.timedHit * (0.55 + 0.45 * clamp01(event.speed / 1500)), (sound) =>
            playTimedHit(sound, clamp01(event.speed / 1800)),
          );
        } else {
          const worn = clamp01(event.softTouches / this.#config.swing.maxSoftTouches);
          this.#play('soft', event.x, SOUND.softHit * (0.5 + 0.5 * clamp01(event.speed / 700)), (sound) =>
            playSoftHit(sound, worn),
          );
        }
        break;
      case 'wall-hit': {
        const strength = clamp01(event.speed / 1200);
        this.#play('wall', event.x, SOUND.wallHit * (0.25 + 0.75 * strength), (sound) => playWallHit(sound, strength));
        break;
      }
      case 'paddle-broke':
        this.#play('break', event.x, SOUND.paddleBreak, playPaddleBreak);
        break;
      case 'ball-lost':
        this.#play('lost', event.x, SOUND.ballLost, playBallLost);
        break;
      case 'effect-collected':
        this.#play(
          'effect',
          event.bubble.x,
          SOUND.effectCollected,
          isTrap(event.bubble.kind) ? playHarmfulEffect : event.target === event.player ? playEffectCollected : playAttack,
        );
        break;
    }
  }

  #play(kind: string, x: number, volume: number, play: (sound: Parameters<typeof playBallLost>[0]) => void): void {
    // While blocked the audio clock stands still, and everything would play at once later.
    if (this.status !== 'on') return;
    const now = performance.now();
    if (now - (this.#lastPlayed.get(kind) ?? -Infinity) < SOUND.minGapMs) return;
    this.#lastPlayed.set(kind, now);

    const panner = this.#context.createStereoPanner();
    panner.pan.value = (clamp01(x / this.#config.arena.width) * 2 - 1) * STEREO_WIDTH;
    panner.connect(this.#master);
    play({ context: this.#context, output: panner, time: this.#context.currentTime, volume });
  }

  #unlock(): void {
    if (this.#enabled && this.#context.state !== 'running') void this.#context.resume().catch(() => {});
  }

  #report(): void {
    this.#onStatus(this.status);
  }
}

function readPreference(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
}
