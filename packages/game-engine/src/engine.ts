import { createGameConfig, type GameConfig } from '@tiltball/config';
import { collideWithPaddle, collideWithWalls, moveBall, yieldToBall } from './ball.ts';
import { BONUS_KINDS, BONUSES } from './bonuses.ts';
import { distanceToSegment } from './geometry.ts';
import { createPaddle, moveTarget, stepPaddle } from './paddle.ts';
import type {
  Ball,
  GameEvent,
  GameState,
  PauseReason,
  Phase,
  Player,
  PlayerCommand,
  PlayerId,
  Zone,
} from './types.ts';

export interface EngineOptions {
  config?: GameConfig;
  /** Players and the zone each paddle may move in; the default is one player, whole arena. */
  players?: { id: PlayerId; zone?: Zone }[];
  /** Returns 0..1; inject a seeded one for reproducible games. */
  random?: () => number;
}

/**
 * The whole game: rules, physics and state, with no knowledge of rendering, networking
 * or wall-clock time. Call `step()` at `config.simulation.tickRate`.
 */
export class GameEngine {
  readonly config: GameConfig;
  readonly state: GameState;
  readonly #random: () => number;
  #events: GameEvent[] = [];
  #ticksToSpawn = 0;
  #nextBubbleId = 1;

  constructor({ config = createGameConfig(), players = [{ id: 'p1' }], random = Math.random }: EngineOptions = {}) {
    this.config = config;
    this.#random = random;
    const { width, height } = config.arena;
    const wholeArena: Zone = { left: 0, right: width, top: 0, bottom: height };
    this.state = {
      phase: 'waiting',
      pauseReason: null,
      countdownTicks: 0,
      playTicks: 0,
      ball: this.#serve(),
      players: players.map(({ id, zone = wholeArena }) => ({
        id,
        zone,
        connected: false,
        calibrated: false,
        paddle: createPaddle(config.paddle, zone),
        storedBonus: null,
        activeBonus: null,
      })),
      bubbles: [],
    };
  }

  get #dt(): number {
    return 1 / this.config.simulation.tickRate;
  }

  get survivalSeconds(): number {
    return this.state.playTicks * this.#dt;
  }

  get allPlayersReady(): boolean {
    return this.state.players.every((p) => p.connected && p.calibrated);
  }

  player(id: PlayerId): Player | undefined {
    return this.state.players.find((p) => p.id === id);
  }

  /** Returns everything that happened since the last call. */
  drainEvents(): GameEvent[] {
    const events = this.#events;
    this.#events = [];
    return events;
  }

  // ---- Lifecycle -----------------------------------------------------------

  setPlayerStatus(id: PlayerId, status: { connected?: boolean; calibrated?: boolean }): void {
    const player = this.player(id);
    if (!player) return;
    player.connected = status.connected ?? player.connected;
    // Calibration belongs to a connection: a returning phone has to confirm it again.
    player.calibrated = player.connected && (status.calibrated ?? player.calibrated);

    const { phase } = this.state;
    if (phase === 'waiting' && this.allPlayersReady) this.#enter('ready');
    else if (phase === 'ready' && !this.allPlayersReady) this.#enter('waiting');
    else if (!player.connected) this.pause('connection');
  }

  /** Starts the first game, or a new one after game over. */
  start(): boolean {
    const { phase } = this.state;
    if ((phase !== 'ready' && phase !== 'gameover') || !this.allPlayersReady) return false;
    this.state.ball = this.#serve();
    this.state.playTicks = 0;
    this.state.bubbles = [];
    for (const player of this.state.players) {
      player.storedBonus = null;
      player.activeBonus = null;
      player.paddle.cooldown = player.paddle.contactHeat = player.paddle.ghost = 0;
    }
    this.#ticksToSpawn = this.#ticksBetween(this.config.bonus.firstSpawnSeconds);
    this.#beginCountdown();
    return true;
  }

  /** Abandons a paused game and starts over. */
  restart(): boolean {
    if (this.state.phase === 'paused' && this.allPlayersReady) this.#enter('ready');
    return this.start();
  }

  pause(reason: PauseReason = 'player'): boolean {
    if (this.state.phase !== 'playing' && this.state.phase !== 'countdown') return false;
    this.state.pauseReason = reason;
    this.#enter('paused');
    return true;
  }

  resume(): boolean {
    if (this.state.phase !== 'paused' || !this.allPlayersReady) return false;
    this.#beginCountdown();
    return true;
  }

  #beginCountdown(): void {
    const { countdownSeconds, tickRate } = this.config.simulation;
    this.state.countdownTicks = Math.round(countdownSeconds * tickRate);
    this.#enter('countdown');
  }

  #enter(phase: Phase): void {
    this.state.phase = phase;
    if (phase !== 'paused') this.state.pauseReason = null;
    if (phase !== 'playing') {
      // The ball is now frozen; leave nothing for the renderer to interpolate.
      this.state.ball.prevX = this.state.ball.x;
      this.state.ball.prevY = this.state.ball.y;
    }
    this.#events.push({ type: 'phase', phase });
  }

  // ---- Input ---------------------------------------------------------------

  command(id: PlayerId, command: PlayerCommand): void {
    const player = this.player(id);
    if (!player || this.state.phase === 'paused') return;
    switch (command.type) {
      case 'move':
        moveTarget(this.config.paddle, player.zone, player.paddle, command.dx, command.dy);
        break;
      case 'rotate':
        player.paddle.targetAngle = command.angle;
        break;
      case 'activate-bonus':
        this.#activateBonus(player);
        break;
    }
  }

  #activateBonus(player: Player): void {
    const kind = player.storedBonus;
    if (!kind || player.activeBonus || this.state.phase !== 'playing') return;
    const seconds = BONUSES[kind].durationSeconds(this.config);
    player.storedBonus = null;
    player.activeBonus = { kind, ticksLeft: Math.round(seconds * this.config.simulation.tickRate) };
    this.#events.push({ type: 'bonus-activated', player: player.id, kind });
  }

  // ---- Simulation ----------------------------------------------------------

  /** Advances the game by one fixed step. */
  step(): void {
    const { state } = this;
    if (state.phase === 'paused') return;
    for (const { paddle, zone } of state.players) {
      stepPaddle(this.config.paddle, zone, paddle, this.#dt);
    }
    if (state.phase === 'countdown') {
      if (--state.countdownTicks <= 0) this.#enter('playing');
    } else if (state.phase === 'playing') {
      this.#stepBall();
      this.#stepBonuses();
      state.playTicks++;
      if (state.ball.y - this.config.ball.radius > this.config.arena.height) this.#enter('gameover');
    }
  }

  #stepBall(): void {
    const { config, state } = this;
    const { ball, players } = state;
    const dt = this.#dt;
    moveBall(config, ball, dt);

    for (const player of players) {
      const { paddle, activeBonus } = player;
      paddle.cooldown = Math.max(0, paddle.cooldown - dt);
      paddle.ghost = Math.max(0, paddle.ghost - dt);
      paddle.contactHeat = Math.max(0, paddle.contactHeat - config.antiStall.recovery * dt);
      if (paddle.ghost > 0) continue;

      const hit = activeBonus ? BONUSES[activeBonus.kind].modifyHit(config.hit, config) : config.hit;
      const contact = collideWithPaddle(config, ball, paddle, hit);
      if (contact) {
        ball.lastHitBy = player.id;
        paddle.contactHeat++;
        this.#events.push({ type: 'paddle-hit', player: player.id, boosted: activeBonus !== null, ...contact });
      }
    }

    collideWithWalls(config, ball, (contact) => this.#events.push({ type: 'wall-hit', ...contact }));

    for (const { paddle, zone } of players) {
      if (paddle.ghost > 0) continue;
      // Being wedged heats up as fast as a contact every 50 ms.
      if (yieldToBall(config, ball, paddle, zone)) paddle.contactHeat += 20 * dt;
      if (paddle.contactHeat > config.antiStall.burst) {
        paddle.contactHeat = 0;
        paddle.ghost = config.antiStall.ghostSeconds;
      }
    }
  }

  #stepBonuses(): void {
    const { config, state } = this;
    for (const player of state.players) {
      if (player.activeBonus && --player.activeBonus.ticksLeft <= 0) {
        this.#events.push({ type: 'bonus-expired', player: player.id, kind: player.activeBonus.kind });
        player.activeBonus = null;
      }
    }

    const { ball } = state;
    const owner = ball.lastHitBy === null ? undefined : this.player(ball.lastHitBy);
    const reach = config.ball.radius + config.bonus.radius;
    state.bubbles = state.bubbles.filter((bubble) => {
      const distance = distanceToSegment(bubble.x, bubble.y, ball.prevX, ball.prevY, ball.x, ball.y);
      if (owner && distance <= reach) {
        owner.storedBonus = bubble.kind;
        this.#events.push({ type: 'bonus-collected', player: owner.id, bubble });
        return false;
      }
      return ++bubble.ageTicks < bubble.lifeTicks;
    });

    if (--this.#ticksToSpawn <= 0) {
      this.#ticksToSpawn = this.#ticksBetween(config.bonus.spawnSeconds);
      if (state.bubbles.length < config.bonus.maxOnScreen) this.#spawnBubble();
    }
  }

  #spawnBubble(): void {
    const { arena, bonus, simulation } = this.config;
    const { ball, bubbles } = this.state;
    for (let attempt = 0; attempt < 10; attempt++) {
      const x = this.#between(bonus.margin, arena.width - bonus.margin);
      const y = this.#between(bonus.margin, arena.height * bonus.zoneHeight);
      const isClear =
        Math.hypot(x - ball.x, y - ball.y) >= bonus.clearance &&
        bubbles.every((b) => Math.hypot(x - b.x, y - b.y) >= bonus.radius * 3);
      if (!isClear) continue;
      const bubble = {
        id: this.#nextBubbleId++,
        kind: BONUS_KINDS[Math.floor(this.#random() * BONUS_KINDS.length)]!,
        x,
        y,
        ageTicks: 0,
        lifeTicks: Math.round(bonus.lifetimeSeconds * simulation.tickRate),
      };
      bubbles.push(bubble);
      this.#events.push({ type: 'bonus-spawned', bubble });
      return;
    }
  }

  // ---- Helpers -------------------------------------------------------------

  #serve(): Ball {
    const { arena, ball } = this.config;
    const x = arena.width / 2;
    const angle = this.#between(-ball.serveSpread, ball.serveSpread);
    return {
      x,
      y: ball.serveY,
      vx: Math.sin(angle) * ball.serveSpeed,
      vy: Math.cos(angle) * ball.serveSpeed,
      prevX: x,
      prevY: ball.serveY,
      lastHitBy: null,
    };
  }

  #between(min: number, max: number): number {
    return min + this.#random() * (max - min);
  }

  #ticksBetween([min, max]: [number, number]): number {
    return Math.round(this.#between(min, max) * this.config.simulation.tickRate);
  }
}
