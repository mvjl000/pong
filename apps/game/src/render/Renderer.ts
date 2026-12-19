import { playerIdentity } from '@tiltball/config';
import type { Bubble, GameEngine, GameEvent, Player } from '@tiltball/game-engine';
import { Application, Container, FillGradient, Graphics, Sprite, type Texture } from 'pixi.js';
import { Effects } from './Effects.ts';
import { barGlowTexture, glowTexture } from './textures.ts';
import { COLORS } from './theme.ts';

const WALL = 6;
const PADDLE_GLOW = 60;
const TRAIL_SECONDS = 0.16;

const playerColor = (id: string) => Number.parseInt(playerIdentity(id).color.slice(1), 16);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Draws the engine's state. Reads it, never changes it. */
export class Renderer {
  readonly #engine: GameEngine;
  readonly #app = new Application();
  /** Everything inside is in arena units; only this container knows about pixels. */
  readonly #arena = new Container();
  readonly #effects = new Effects();
  readonly #trail = new Graphics();
  readonly #ball = new Container();
  readonly #paddles = new Map<string, PaddleView>();
  readonly #bubbles = new Map<number, BubbleView>();
  readonly #bubbleLayer = new Container();
  readonly #divider = new Graphics();
  #ballGlow!: Sprite;
  #glow!: Texture;
  #trailPoints: { x: number; y: number; age: number }[] = [];
  #time = 0;

  constructor(engine: GameEngine) {
    this.#engine = engine;
  }

  async init(container: HTMLElement): Promise<void> {
    await this.#app.init({
      backgroundAlpha: 0,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio, 2),
      resizeTo: container,
      // The host drives rendering from its own loop, right after the physics.
      autoStart: false,
    });
    container.appendChild(this.#app.canvas);

    this.#glow = glowTexture();
    const { config, state } = this.#engine;

    this.#ballGlow = this.#light(COLORS.ball, 150, 0.55);
    this.#ball.addChild(this.#ballGlow, new Graphics().circle(0, 0, config.ball.radius).fill(0xfff3d6));

    const paddleLayer = new Container();
    const paddleGlow = barGlowTexture(config.paddle.width, config.paddle.height, PADDLE_GLOW);
    for (const player of state.players) {
      const view = new PaddleView(config.paddle.width, config.paddle.height, paddleGlow);
      this.#paddles.set(player.id, view);
      paddleLayer.addChild(view.view);
    }

    // Where each half begins; only paddles stop here, so it is drawn lightly.
    const middle = config.arena.width / 2;
    for (let y = 10; y < config.arena.height; y += 32) this.#divider.rect(middle - 1, y, 2, 12);
    this.#divider.fill(COLORS.faint);

    this.#trail.blendMode = 'add';
    this.#arena.addChild(
      drawWalls(config.arena.width, config.arena.height),
      this.#divider,
      this.#bubbleLayer,
      this.#trail,
      paddleLayer,
      this.#ball,
      this.#effects.view,
    );
    this.#app.stage.addChild(this.#arena);
  }

  /** Converts a position in the browser window to arena units. */
  toArena(clientX: number, clientY: number): { x: number; y: number } {
    const rect = this.#app.canvas.getBoundingClientRect();
    return this.#arena.toLocal({ x: clientX - rect.left, y: clientY - rect.top });
  }

  handle(event: GameEvent): void {
    switch (event.type) {
      case 'paddle-hit': {
        const color = event.boosted ? COLORS.boost : this.#colorOf(event.player);
        const strength = Math.min(1, event.speed / 1600);
        this.#effects.ring(event.x, event.y, color, 8, 40 + 90 * strength * (event.boosted ? 1.5 : 1));
        const count = Math.round((event.boosted ? 16 : 6) * (0.5 + strength));
        this.#effects.sparks(event.x, event.y, event.nx, event.ny, color, count, 60 + 160 * strength);
        this.#paddles.get(event.player)?.flash();
        break;
      }
      case 'wall-hit':
        this.#effects.wall(event.x, event.y, event.nx, event.ny, COLORS.light, Math.min(1, event.speed / 1400));
        break;
      case 'bonus-collected': {
        const { x, y } = event.bubble;
        this.#effects.ring(x, y, COLORS.boost, 34, 120, 0.5);
        this.#effects.sparks(x, y, 0, -1, COLORS.boost, 8, 110);
        this.#effects.sparks(x, y, 0, 1, COLORS.boost, 8, 110);
        break;
      }
      case 'bonus-activated':
      case 'bonus-expired': {
        const paddle = this.#engine.player(event.player)?.paddle;
        if (!paddle) break;
        const isStart = event.type === 'bonus-activated';
        this.#effects.ring(paddle.x, paddle.y, isStart ? COLORS.boost : COLORS.light, isStart ? 20 : 90, isStart ? 190 : 60, 0.45);
        break;
      }
      case 'ball-lost': {
        const floor = this.#engine.config.arena.height;
        const color = this.#engine.state.mode === 'versus' ? this.#colorOf(event.player) : COLORS.ball;
        this.#effects.sparks(event.x, floor, 0, -1, color, 18, 260);
        this.#effects.ring(event.x, floor, color, 10, 220, 0.7);
        this.#trailPoints = [];
        break;
      }
    }
  }

  /** @param alpha how far real time is between the last two physics steps, 0..1 */
  draw(alpha: number, seconds: number): void {
    const { state } = this.#engine;
    this.#time += seconds;
    this.#fit();
    this.#drawBall(alpha, seconds);
    this.#divider.visible = state.mode === 'versus';
    for (const player of state.players) {
      this.#paddles.get(player.id)?.draw(player, this.#colorOf(player.id), alpha, seconds, this.#time, this.#engine);
    }
    this.#drawBubbles(state.bubbles);
    if (state.phase !== 'paused') this.#effects.draw(seconds);
    this.#app.render();
  }

  /** Colours tell two players apart; a single player needs none. */
  #colorOf(player: string): number {
    return this.#engine.state.mode === 'versus' ? playerColor(player) : COLORS.light;
  }

  #fit(): void {
    const { width, height } = this.#engine.config.arena;
    const { screen } = this.#app;
    const scale = Math.min(screen.width / (width + WALL * 2), screen.height / (height + WALL));
    this.#arena.scale.set(scale);
    this.#arena.position.set((screen.width - width * scale) / 2, (screen.height - (height - WALL) * scale) / 2);
  }

  #drawBall(alpha: number, seconds: number): void {
    const { ball, phase, mode } = this.#engine.state;
    const visible = phase === 'countdown' || phase === 'playing' || phase === 'paused';
    this.#ball.visible = visible;
    this.#trail.clear();
    if (!visible) {
      this.#trailPoints = [];
      return;
    }

    const x = lerp(ball.prevX, ball.x, alpha);
    const y = lerp(ball.prevY, ball.y, alpha);
    this.#ball.position.set(x, y);

    const heat = Math.hypot(ball.vx, ball.vy) > this.#engine.config.hit.maxExitSpeed * 0.9;
    // In a match the ball shows who hit it last, and so who would collect a bubble.
    const owned = mode === 'versus' && ball.lastHitBy ? playerColor(ball.lastHitBy) : COLORS.ball;
    const color = heat ? COLORS.boost : owned;
    this.#ballGlow.tint = color;

    if (phase === 'playing') {
      for (const point of this.#trailPoints) point.age += seconds;
      this.#trailPoints = this.#trailPoints.filter((p) => p.age < TRAIL_SECONDS);
      this.#trailPoints.push({ x, y, age: 0 });
    } else if (phase === 'countdown') {
      this.#trailPoints = [];
    }
    const { radius } = this.#engine.config.ball;
    for (let i = 1; i < this.#trailPoints.length; i++) {
      const from = this.#trailPoints[i - 1]!;
      const to = this.#trailPoints[i]!;
      const strength = 1 - from.age / TRAIL_SECONDS;
      this.#trail
        .moveTo(from.x, from.y)
        .lineTo(to.x, to.y)
        .stroke({ width: radius * 1.7 * strength, color, alpha: 0.4 * strength, cap: 'butt' });
    }
  }

  #drawBubbles(bubbles: Bubble[]): void {
    for (const [id, view] of this.#bubbles) {
      if (bubbles.some((b) => b.id === id)) continue;
      view.view.destroy({ children: true });
      this.#bubbles.delete(id);
    }
    for (const bubble of bubbles) {
      let view = this.#bubbles.get(bubble.id);
      if (!view) {
        view = new BubbleView(this.#engine.config.bonus.radius, this.#light(COLORS.boost, 190, 0.35));
        this.#bubbles.set(bubble.id, view);
        this.#bubbleLayer.addChild(view.view);
      }
      view.draw(bubble, this.#engine.config.simulation.tickRate, this.#time);
    }
  }

  #light(color: number, size: number, alpha: number): Sprite {
    const sprite = new Sprite(this.#glow);
    sprite.anchor.set(0.5);
    sprite.setSize(size);
    sprite.tint = color;
    sprite.alpha = alpha;
    sprite.blendMode = 'add';
    return sprite;
  }
}

/** Three solid walls that fade towards the open bottom edge. */
function drawWalls(width: number, height: number): Graphics {
  const fade = new FillGradient({
    type: 'linear',
    start: { x: 0, y: 0 },
    end: { x: 0, y: 1 },
    colorStops: [
      { offset: 0, color: 'rgba(91,116,173,1)' },
      { offset: 0.75, color: 'rgba(91,116,173,0.75)' },
      { offset: 1, color: 'rgba(91,116,173,0)' },
    ],
    textureSpace: 'local',
  });
  const graphics = new Graphics()
    .rect(-WALL, -WALL, width + WALL * 2, WALL)
    .fill(COLORS.wall)
    .rect(-WALL, 0, WALL, height)
    .fill(fade)
    .rect(width, 0, WALL, height)
    .fill(fade);
  for (let x = 8; x < width; x += 32) graphics.rect(x, height - 2, 12, 2);
  return graphics.fill(COLORS.faint);
}

/** The paddle doubles as the boost gauge: a pip when one is stored, a draining bar when active. */
class PaddleView {
  readonly view = new Container();
  readonly #glow: Sprite;
  readonly #body = new Graphics();
  readonly #width: number;
  readonly #height: number;
  #flash = 0;

  constructor(width: number, height: number, glow: Texture) {
    this.#width = width;
    this.#height = height;
    this.#glow = new Sprite(glow);
    this.#glow.anchor.set(0.5);
    this.#glow.blendMode = 'add';
    this.view.addChild(this.#glow, this.#body);
  }

  flash(): void {
    this.#flash = 1;
  }

  draw(player: Player, color: number, alpha: number, seconds: number, time: number, engine: GameEngine): void {
    const { paddle, activeBonus, storedBonus } = player;
    this.view.visible = player.inGame;
    this.view.position.set(lerp(paddle.prevX, paddle.x, alpha), lerp(paddle.prevY, paddle.y, alpha));
    this.view.rotation = lerp(paddle.prevAngle, paddle.angle, alpha);
    this.view.alpha = paddle.ghost > 0 ? 0.3 : 1;

    this.#flash = Math.max(0, this.#flash - seconds * 5);
    this.#glow.tint = activeBonus ? COLORS.boost : color;
    this.#glow.alpha = (activeBonus ? 0.95 : 0.35) + this.#flash * 0.5;

    const w = this.#width;
    const h = this.#height;
    this.#body.clear().roundRect(-w / 2, -h / 2, w, h, 4);
    if (activeBonus) {
      const { config } = engine;
      const left = activeBonus.ticksLeft / (config.powerBoost.durationSeconds * config.simulation.tickRate);
      this.#body
        .fill({ color, alpha: 0.45 })
        .roundRect((-w / 2) * left, -h / 2, w * left, h, 4)
        .fill(COLORS.boost);
    } else {
      this.#body.fill(color);
      if (storedBonus) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 6);
        this.#body.roundRect(-24, -h / 2, 48, h, 2).fill({ color: COLORS.boost, alpha: 0.7 + 0.3 * pulse });
      }
    }
  }
}

class BubbleView {
  readonly view = new Container();
  readonly #ring = new Graphics();
  readonly #radius: number;

  constructor(radius: number, glow: Sprite) {
    this.#radius = radius;
    const r = radius * 0.52;
    const bolt = new Graphics()
      .poly([0.25 * r, -r, -0.62 * r, 0.18 * r, -0.05 * r, 0.18 * r, -0.25 * r, r, 0.62 * r, -0.18 * r, 0.05 * r, -0.18 * r])
      .fill(COLORS.boost);
    this.view.addChild(glow, this.#ring, bolt);
  }

  draw(bubble: Bubble, tickRate: number, time: number): void {
    const age = bubble.ageTicks / tickRate;
    const left = (bubble.lifeTicks - bubble.ageTicks) / tickRate;
    const arrival = Math.min(1, age / 0.25);
    this.view.position.set(bubble.x, bubble.y + Math.sin(time * 2 + bubble.id) * 3);
    this.view.scale.set(arrival * (2 - arrival));
    this.view.alpha = left < 2.5 ? 0.55 + 0.45 * Math.cos(left * 12) : 1;

    const r = this.#radius;
    const end = -Math.PI / 2 + (left / (bubble.lifeTicks / tickRate)) * Math.PI * 2;
    this.#ring
      .clear()
      .circle(0, 0, r)
      .fill({ color: COLORS.boost, alpha: 0.12 })
      .stroke({ width: 2, color: COLORS.boost, alpha: 0.35 })
      .moveTo(0, -r)
      .arc(0, 0, r, -Math.PI / 2, end)
      .stroke({ width: 4, color: COLORS.boost });
  }
}
