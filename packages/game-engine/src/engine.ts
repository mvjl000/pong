import { createGameConfig, type GameConfig } from '@tiltball/config';
import {
  collideWithPaddle,
  collideWithWalls,
  type Floor,
  forgetSoftTouches,
  hitBall,
  moveBall,
  yieldToBall,
} from './ball.ts';
import { EFFECT_KINDS, effectKindsFor, effectTarget, paddleLength, startEffect } from './effects.ts';
import { distanceToSegment } from './geometry.ts';
import { createPaddle, moveTarget, stepPaddle } from './paddle.ts';
import type {
  Ball,
  GameEvent,
  GameState,
  Paddle,
  PauseReason,
  Phase,
  Player,
  PlayerCommand,
  PlayerId,
  Zone,
} from './types.ts';

export interface EngineOptions {
  config?: GameConfig;
  /** Everyone who could join, in the order they sit from left to right. */
  playerIds?: PlayerId[];
  /** Returns 0..1; inject a seeded one for reproducible games. */
  random?: () => number;
}

/** Forgets recent hits and swings, for a new ball. */
function settle(paddle: Paddle): void {
  paddle.cooldown = paddle.swing = paddle.recovery = 0;
  paddle.softHit = null;
  forgetSoftTouches(paddle);
}

const isReady = (player: Player) => player.connected && player.calibrated;

/**
 * The whole game: rules, physics and state, with no knowledge of rendering, networking
 * or wall-clock time. Call `step()` at `config.simulation.tickRate`.
 *
 * Whoever is ready when a game starts takes part: alone in the whole arena, or against
 * each other with the arena split between them.
 */
export class GameEngine {
  readonly config: GameConfig;
  readonly state: GameState;
  readonly #random: () => number;
  #events: GameEvent[] = [];
  #ticksToSpawn = 0;
  #nextBubbleId = 1;
  /** Serves go to the players in turn. */
  #serveCount = 0;
  /** Whose paddle the ball has slipped through, until something hits it again. */
  #slipped: PlayerId | null = null;

  constructor({ config = createGameConfig(), playerIds = ['p1', 'p2'], random = Math.random }: EngineOptions = {}) {
    this.config = config;
    this.#random = random;
    const { width, height } = config.arena;
    const zone: Zone = { left: 0, right: width, top: 0, bottom: height };
    this.state = {
      phase: 'waiting',
      mode: 'solo',
      pauseReason: null,
      countdownTicks: 0,
      playTicks: 0,
      lastPoint: null,
      winner: null,
      gaveWay: null,
      ball: this.#serve(),
      players: playerIds.map((id) => ({
        id,
        connected: false,
        calibrated: false,
        inGame: false,
        zone,
        score: 0,
        paddle: createPaddle(config.paddle, zone),
        effects: {},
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

  /** The players taking part in the current game, from left to right. */
  get participants(): Player[] {
    return this.state.players.filter((p) => p.inGame);
  }

  /** Someone is ready, and nobody who has joined is still setting up. */
  get canStart(): boolean {
    const { players } = this.state;
    return players.some(isReady) && players.every((p) => isReady(p) || !p.connected);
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
    if (phase === 'waiting' || phase === 'ready') this.#updateLobby();
    else if (player.inGame && !isReady(player)) this.pause('connection');
  }

  /** Starts a game with everyone who is ready, from the lobby or after game over. */
  start(): boolean {
    const { state } = this;
    if ((state.phase !== 'ready' && state.phase !== 'gameover') || !this.canStart) return false;
    this.#reset();
    this.#serveCount = this.#random() < 0.5 ? 0 : 1;
    state.ball = this.#serve();
    this.#ticksToSpawn = this.#ticksBetween(this.config.effect.firstSpawnSeconds);
    this.#beginCountdown(this.config.simulation.countdownSeconds);
    return true;
  }

  /** Starts over, also in the middle of a paused game. */
  restart(): boolean {
    if (this.state.phase === 'paused' && this.canStart && this.participants.every(isReady)) this.#enter('ready');
    return this.start();
  }

  pause(reason: PauseReason = 'player'): boolean {
    if (this.state.phase !== 'playing' && this.state.phase !== 'countdown') return false;
    this.state.pauseReason = reason;
    this.#enter('paused');
    return true;
  }

  resume(): boolean {
    if (this.state.phase !== 'paused' || !this.participants.every(isReady)) return false;
    this.#beginCountdown(this.config.simulation.countdownSeconds);
    return true;
  }

  /** Leaves a paused or finished game, so that players can join or leave. */
  returnToLobby(): boolean {
    if (this.state.phase !== 'paused' && this.state.phase !== 'gameover') return false;
    this.#reset();
    this.#enter(this.canStart ? 'ready' : 'waiting');
    return true;
  }

  #updateLobby(): void {
    this.#arrange();
    const phase = this.canStart ? 'ready' : 'waiting';
    if (phase !== this.state.phase) this.#enter(phase);
  }

  /** Gives everyone who is ready an equal share of the arena. */
  #arrange(): void {
    const { state, config } = this;
    const ready = state.players.filter(isReady);
    const isUnchanged = state.players.every((p) => p.inGame === isReady(p));
    if (isUnchanged) return;
    state.mode = ready.length > 1 ? 'versus' : 'solo';
    for (const player of state.players) player.inGame = isReady(player);
    const share = config.arena.width / ready.length;
    ready.forEach((player, i) => {
      player.zone = { left: share * i, right: share * (i + 1), top: 0, bottom: config.arena.height };
      player.paddle = createPaddle(config.paddle, player.zone);
    });
  }

  #reset(): void {
    const { state } = this;
    this.#arrange();
    state.playTicks = 0;
    state.lastPoint = null;
    state.winner = null;
    state.gaveWay = null;
    this.#slipped = null;
    state.bubbles = [];
    for (const player of state.players) {
      player.score = 0;
      player.effects = {};
      player.paddle.width = this.config.paddle.width;
      player.paddle.contactHeat = player.paddle.ghost = 0;
      player.paddle.broken = false;
      settle(player.paddle);
    }
  }

  #beginCountdown(seconds: number): void {
    this.state.countdownTicks = Math.round(seconds * this.config.simulation.tickRate);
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
    if (!player?.inGame || this.state.phase === 'paused') return;
    switch (command.type) {
      case 'move':
        moveTarget(
          this.config.paddle,
          player.zone,
          player.paddle,
          player.effects.flip ? -command.dx : command.dx,
          command.dy,
        );
        break;
      case 'rotate':
        player.paddle.targetAngle = command.angle;
        break;
      case 'swing':
        this.#swing(player);
        break;
    }
  }

  #swing({ id, paddle }: Player): void {
    if (this.state.phase !== 'playing' || paddle.recovery > 0) return;
    if (paddle.softHit) {
      // Only just too late: make it the hit it was meant to be.
      const contact = hitBall(this.config, this.state.ball, paddle, paddle.softHit.strike, true);
      this.#slipped = null;
      this.#events.push({ type: 'paddle-hit', player: id, ...contact });
      return;
    }
    paddle.swing = this.config.swing.earlySeconds;
    paddle.recovery = this.config.swing.recoverySeconds;
  }

  // ---- Simulation ----------------------------------------------------------

  /** Advances the game by one fixed step. */
  step(): void {
    const { state } = this;
    if (state.phase === 'paused') return;
    for (const player of this.participants) {
      const { paddle, zone } = player;
      stepPaddle(this.config.paddle, zone, paddle, paddleLength(this.config, player), this.#dt);
    }
    if (state.phase === 'countdown') {
      if (--state.countdownTicks <= 0) this.#enter('playing');
    } else if (state.phase === 'playing') {
      this.#stepBall();
      this.#stepEffects();
      state.playTicks++;
      if (state.ball.y - this.config.ball.radius > this.config.arena.height) this.#loseBall();
    }
  }

  /** Solo, losing the ball ends the game. In a match it costs whoever's side it fell on. */
  #loseBall(): void {
    const { state } = this;
    const { participants } = this;
    const loser = participants.find((p) => state.ball.x < p.zone.right) ?? participants.at(-1)!;
    this.#events.push({ type: 'ball-lost', player: loser.id, x: state.ball.x });
    state.gaveWay = this.#slipped === loser.id ? loser.id : null;
    this.#slipped = null;
    if (state.mode === 'solo') return this.#enter('gameover');

    const { pointsToWin, breakSeconds } = this.config.versus;
    for (const player of participants) {
      if (player === loser) continue;
      player.score++;
      state.lastPoint = player.id;
      if (player.score >= pointsToWin) state.winner = player.id;
    }
    if (state.winner) return this.#enter('gameover');
    state.ball = this.#serve();
    for (const { paddle } of participants) settle(paddle);
    this.#beginCountdown(breakSeconds);
  }

  #stepBall(): void {
    const { config, state } = this;
    const { ball } = state;
    const players = this.participants;
    const dt = this.#dt;
    moveBall(config, ball, dt);

    for (const player of players) {
      const { paddle } = player;
      paddle.cooldown = Math.max(0, paddle.cooldown - dt);
      paddle.swing = Math.max(0, paddle.swing - dt);
      paddle.recovery = Math.max(0, paddle.recovery - dt);
      if (paddle.softHit && (paddle.softHit.age += dt) > config.swing.lateSeconds) paddle.softHit = null;
      paddle.softTouchAge += dt;
      paddle.ghost = Math.max(0, paddle.ghost - dt);
      paddle.contactHeat = Math.max(0, paddle.contactHeat - config.antiStall.recovery * dt);
      if (paddle.ghost > 0) continue;

      const { x, y, vx, vy } = ball;
      const contact = collideWithPaddle(config, ball, paddle);
      if (contact && paddle.softTouches > config.swing.maxSoftTouches) {
        // Let the ball through as if it had never touched. A late tap can still save it.
        Object.assign(ball, { x, y, vx, vy });
        this.#slipped = player.id;
        this.#breakPaddle(player);
      } else if (contact) {
        this.#slipped = null;
        ball.lastHitBy = player.id;
        paddle.contactHeat++;
        for (const other of players) {
          if (other === player) continue;
          other.paddle.softHit = null;
          forgetSoftTouches(other.paddle);
        }
        this.#events.push({ type: 'paddle-hit', player: player.id, ...contact });
      }
    }

    const floors = players
      .filter((p) => p.effects.floor)
      .map((p): Floor => ({ owner: p.id, left: p.zone.left, right: p.zone.right }));
    collideWithWalls(config, ball, floors, (contact, floorOf) => {
      // Too late to change a hit once the ball has gone on to something else.
      for (const { paddle } of players) {
        paddle.softHit = null;
        // A ball that has been down to the floor is no longer being balanced.
        if (floorOf) forgetSoftTouches(paddle);
      }
      if (floorOf) this.#slipped = null;
      this.#events.push({ type: 'wall-hit', ...contact, floorOf });
    });

    for (const player of players) {
      const { paddle, zone } = player;
      if (paddle.ghost > 0) continue;
      // Being wedged heats up as fast as a contact every 50 ms.
      if (yieldToBall(config, ball, paddle, zone)) paddle.contactHeat += 20 * dt;
      if (paddle.contactHeat > config.antiStall.burst) {
        paddle.contactHeat = 0;
        this.#breakPaddle(player);
      }
    }
  }

  #breakPaddle({ id, paddle }: Player): void {
    paddle.ghost = this.config.antiStall.ghostSeconds;
    paddle.broken = true;
    this.#events.push({ type: 'paddle-broke', player: id, x: paddle.x, y: paddle.y });
  }

  #stepEffects(): void {
    const { config, state } = this;
    for (const player of this.participants) {
      for (const kind of EFFECT_KINDS) {
        const effect = player.effects[kind];
        if (!effect || --effect.ticksLeft > 0) continue;
        delete player.effects[kind];
        this.#events.push({ type: 'effect-expired', player: player.id, kind });
      }
    }

    const { ball } = state;
    const collector = ball.lastHitBy === null ? undefined : this.player(ball.lastHitBy);
    const reach = config.ball.radius + config.effect.radius;
    state.bubbles = state.bubbles.filter((bubble) => {
      const distance = distanceToSegment(bubble.x, bubble.y, ball.prevX, ball.prevY, ball.x, ball.y);
      const target = collector && effectTarget(bubble.kind, collector, this.participants);
      if (target && distance <= reach) {
        startEffect(config, target, bubble.kind);
        this.#events.push({ type: 'effect-collected', player: collector.id, target: target.id, bubble });
        return false;
      }
      return ++bubble.ageTicks < bubble.lifeTicks;
    });

    if (--this.#ticksToSpawn <= 0) {
      this.#ticksToSpawn = this.#ticksBetween(config.effect.spawnSeconds);
      if (state.bubbles.length < config.effect.maxOnScreen) this.#spawnBubble();
    }
  }

  #spawnBubble(): void {
    const { arena, effect, simulation } = this.config;
    const { ball, bubbles, mode } = this.state;
    const kinds = effectKindsFor(mode);
    for (let attempt = 0; attempt < 10; attempt++) {
      const x = this.#between(effect.margin, arena.width - effect.margin);
      const y = this.#between(effect.margin, arena.height * effect.zoneHeight);
      const isClear =
        Math.hypot(x - ball.x, y - ball.y) >= effect.clearance &&
        bubbles.every((b) => Math.hypot(x - b.x, y - b.y) >= effect.radius * 3);
      if (!isClear) continue;
      const bubble = {
        id: this.#nextBubbleId++,
        kind: kinds[Math.floor(this.#random() * kinds.length)]!,
        x,
        y,
        ageTicks: 0,
        lifeTicks: Math.round(effect.lifetimeSeconds * simulation.tickRate),
      };
      bubbles.push(bubble);
      this.#events.push({ type: 'effect-spawned', bubble });
      return;
    }
  }

  // ---- Helpers -------------------------------------------------------------

  #serve(): Ball {
    const { arena, ball } = this.config;
    const x = arena.width / 2;
    // Always at an angle in a match, so that it clearly goes to one side.
    const angle =
      this.state?.mode === 'versus'
        ? this.#between(ball.serveSpread * 0.4, ball.serveSpread) * (this.#serveCount++ % 2 ? 1 : -1)
        : this.#between(-ball.serveSpread, ball.serveSpread);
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
