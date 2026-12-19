import { NETWORK } from '@tiltball/config';
import type { PlayerId } from '@tiltball/game-engine';
import type { SeatStatus } from '@tiltball/protocol';
import { RemoteInput } from '../input/RemoteInput.ts';

/** One player's place in the game, and the state of the phone that holds it. */
export class Seat {
  readonly id: PlayerId;
  readonly input = new RemoteInput();
  /** The desktop's own mouse and keyboard fill this seat instead of a phone. */
  byMouse = false;
  #connected = false;
  #calibrated = false;
  #wasTaken = false;
  /** The server keeps the place of a phone that left; even after a reload, one may be held. */
  #isHeld = true;
  #leftAt = performance.now();
  #lastMessage = 0;
  /** Connected but not sending: locked screen, backgrounded tab or a stalled network. */
  #silent = false;

  constructor(id: PlayerId) {
    this.id = id;
  }

  get connected(): boolean {
    return this.byMouse || (this.#connected && !this.#silent);
  }

  get calibrated(): boolean {
    return this.byMouse || this.#calibrated;
  }

  get status(): SeatStatus {
    if (this.connected) return this.calibrated ? 'ready' : 'calibrating';
    return this.#wasTaken ? 'lost' : 'open';
  }

  phoneJoined(): void {
    this.#connected = true;
    this.#calibrated = false;
    this.#wasTaken = true;
    this.#isHeld = true;
    this.heard();
  }

  phoneLeft(): void {
    if (this.#connected) this.#leftAt = performance.now();
    this.#connected = false;
    this.#calibrated = false;
  }

  /** Opens the seat up again if its phone has been gone for a while. Returns true if it did. */
  releaseIfAbandoned(): boolean {
    const isAbandoned =
      this.#isHeld && !this.#connected && performance.now() - this.#leftAt > NETWORK.seatHoldMs;
    if (isAbandoned) this.#isHeld = this.#wasTaken = false;
    return isAbandoned;
  }

  setCalibrated(calibrated: boolean): void {
    this.#calibrated = calibrated;
  }

  /** Notes a sign of life. Returns true if the phone had gone silent. */
  heard(): boolean {
    this.#lastMessage = performance.now();
    const wasSilent = this.#silent;
    this.#silent = false;
    return wasSilent;
  }

  /** Returns true if the phone has just gone silent. */
  checkSilence(): boolean {
    if (!this.#connected || this.#silent) return false;
    this.#silent = performance.now() - this.#lastMessage > NETWORK.inputTimeoutMs;
    return this.#silent;
  }
}
