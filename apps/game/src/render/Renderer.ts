import { type GameConfig, playerIdentity } from '@tiltball/config';
import { type Bubble, type EffectKind, type GameEngine, type GameEvent, isHarmful, isTrap, type Player } from '@tiltball/game-engine';
import { Application, Container, FillGradient, Graphics, Sprite, type Texture } from 'pixi.js';
import { Flashes } from './Flashes.ts';
import { barGlowTexture, glowTexture } from './textures.ts';
import { COLORS } from './theme.ts';

const WALL = 6;
const PADDLE_GLOW = 60;
const FLOOR_GLOW = 88;
/** More soft touches than this can't be shown as separate lights. */
const MAX_LIGHTS = 8;
/** Where a paddle breaks, as shares of its width from the left. */
const CRACKS = [0, 0.27, 0.46, 0.72, 1];
const TRAIL_SECONDS = 0.16;

const playerColor = (id: string) => Number.parseInt(playerIdentity(id).color.slice(1), 16);
/** Mixes a colour towards black. */
const darken = (color: number, strength: number) =>
  [16, 8, 0].reduce((sum, shift) => sum | (Math.round(((color >> shift) & 255) * strength) << shift), 0);
const bubbleColor = (kind: EffectKind) => (isTrap(kind) ? COLORS.harm : COLORS.effect);
/** Brightness of something that is about to run out, 0.2..1. */
const expiryBlink = (secondsLeft: number) => (secondsLeft < 1.5 ? 0.6 + 0.4 * Math.cos(secondsLeft * 14) : 1);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Draws the engine's state. Reads it, never changes it. */
export class Renderer {
  readonly #engine: GameEngine;
  readonly #app = new Application();
  /** Everything inside is in arena units; only this container knows about pixels. */
  readonly #arena = new Container();
  readonly #flashes = new Flashes();
  readonly #trail = new Graphics();
  readonly #ball = new Container();
  readonly #paddles = new Map<string, PaddleView>();
  readonly #bubbles = new Map<number, BubbleView>();
  readonly #bubbleLayer = new Container();
  readonly #divider = new Graphics();
  readonly #floors = new Graphics();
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
      const view = new PaddleView(config, paddleGlow);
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
      this.#floors,
      this.#bubbleLayer,
      this.#trail,
      paddleLayer,
      this.#ball,
      this.#flashes.view,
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
        const color = this.#colorOf(event.player);
        if (!event.timed) {
          // The fireworks are for good timing; a soft touch only blows out one of the lights.
          const spot = event.counted && this.#paddles.get(event.player)?.lightPosition(event.softTouches);
          if (spot) this.#flashes.sparks(spot.x, spot.y, 0, 1, color, 5, 50);
          break;
        }
        const strength = Math.min(1, event.speed / 1600);
        this.#flashes.ring(event.x, event.y, color, 8, 60 + 110 * strength);
        const count = Math.round(10 * (0.5 + strength));
        this.#flashes.sparks(event.x, event.y, event.nx, event.ny, color, count, 70 + 170 * strength);
        this.#paddles.get(event.player)?.flash();
        break;
      }
      case 'paddle-broke': {
        const color = this.#colorOf(event.player);
        this.#flashes.sparks(event.x, event.y, 0, 1, color, 14, 130);
        this.#flashes.sparks(event.x, event.y, 0, -1, color, 6, 70);
        break;
      }
      case 'wall-hit':
        this.#flashes.wall(event.x, event.y, event.nx, event.ny, event.floorOf ? this.#effectColor(event.floorOf) : COLORS.light, Math.min(1, event.speed / 1400));
        break;
      case 'effect-collected': {
        const { x, y } = event.bubble;
        const { kind } = event.bubble;
        const color = isTrap(kind) ? COLORS.harm : this.#effectColor(event.player);
        this.#flashes.ring(x, y, color, 34, 120, 0.5);
        this.#flashes.sparks(x, y, 0, -1, color, 8, 110);
        this.#flashes.sparks(x, y, 0, 1, color, 8, 110);
        // Draws the eye from the bubble to what has just happened to the paddle.
        const paddle = this.#engine.player(event.target)?.paddle;
        if (paddle && kind !== 'floor') {
          this.#flashes.ring(paddle.x, paddle.y, isHarmful(kind) ? COLORS.harm : color, 30, 170, 0.5);
        }
        break;
      }
      case 'ball-lost': {
        const floor = this.#engine.config.arena.height;
        const color = this.#engine.state.mode === 'versus' ? this.#colorOf(event.player) : COLORS.ball;
        this.#flashes.sparks(event.x, floor, 0, -1, color, 18, 260);
        this.#flashes.ring(event.x, floor, color, 10, 220, 0.7);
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
      this.#paddles.get(player.id)?.draw(player, this.#colorOf(player.id), alpha, seconds, this.#time);
    }
    this.#drawFloors(state.players);
    this.#drawBubbles(state.bubbles);
    if (state.phase !== 'paused') this.#flashes.draw(seconds);
    this.#app.render();
  }

  /** Colours tell two players apart; a single player needs none. */
  #colorOf(player: string): number {
    return this.#engine.state.mode === 'versus' ? playerColor(player) : COLORS.light;
  }

  /** In a match an effect takes on its owner's colour. */
  #effectColor(player: string): number {
    return this.#engine.state.mode === 'versus' ? playerColor(player) : COLORS.effect;
  }

  /** A solid floor is as plain to see as the walls, and blinks before it goes. */
  #drawFloors(players: Player[]): void {
    this.#floors.clear();
    for (const { id, inGame, zone, effects } of players) {
      if (!inGame || !effects.floor) continue;
      const { ticksLeft, totalTicks } = effects.floor;
      const { tickRate } = this.#engine.config.simulation;
      const left = ticksLeft / tickRate;
      // Unrolls from the middle when it starts; it is solid from the first moment.
      const opening = Math.min(1, (totalTicks - ticksLeft) / tickRate / 0.2);
      const blink = expiryBlink(left);
      const half = ((zone.right - zone.left) / 2) * opening;
      const middle = (zone.left + zone.right) / 2;
      const color = this.#effectColor(id);
      // Light rising off the floor, in strips too thin to tell apart.
      for (let i = 0; i < FLOOR_GLOW / 4; i++) {
        const strength = 1 - (i * 4) / FLOOR_GLOW;
        this.#floors
          .rect(middle - half, zone.bottom - 4 * (i + 1), half * 2, 4)
          .fill({ color, alpha: 0.35 * strength ** 2 * blink });
      }
      this.#floors.rect(middle - half, zone.bottom - 2, half * 2, WALL + 2).fill({ color, alpha: blink });
    }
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

    // In a match the ball shows who hit it last, and so who would collect a bubble.
    const color = mode === 'versus' && ball.lastHitBy ? playerColor(ball.lastHitBy) : COLORS.ball;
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
        view = new BubbleView(bubble.kind, this.#engine.config.effect.radius, this.#light(bubbleColor(bubble.kind), 190, 0.35));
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

/**
 * Shows the soft touches left as lights inside the paddle. Each one puts out a light, a timed hit
 * brings them all back, and with none left the outline blinks: the next one breaks the paddle.
 */
class PaddleView {
  readonly view = new Container();
  readonly #glow: Sprite;
  readonly #body = new Graphics();
  /** Hangs beside the paddle while its steering is flipped. */
  readonly #flipped = EFFECT_ICONS.flip(new Graphics(), 24).fill(COLORS.harm);
  readonly #config: GameConfig;
  #flash = 0;
  #refill = 0;
  #lit = 0;
  /** The paddle's current length. */
  #width: number;

  constructor(config: GameConfig, glow: Texture) {
    this.#config = config;
    this.#width = config.paddle.width;
    this.#glow = new Sprite(glow);
    this.#glow.anchor.set(0.5);
    this.#glow.blendMode = 'add';
    this.view.addChild(this.#glow, this.#body, this.#flipped);
  }

  flash(): void {
    this.#flash = 1;
  }

  /** Where in the arena the light is that went out with the given soft touch. */
  lightPosition(softTouch: number): { x: number; y: number } | null {
    const { count } = this.#lights(softTouch);
    if (softTouch < 1 || softTouch > count) return null;
    const offset = this.#width * ((count - softTouch + 0.5) / count - 0.5);
    const { x, y } = this.view.position;
    return { x: x + Math.cos(this.view.rotation) * offset, y: y + Math.sin(this.view.rotation) * offset };
  }

  draw(player: Player, color: number, alpha: number, seconds: number, time: number): void {
    const { paddle, effects } = player;
    this.#width = paddle.width;
    this.view.visible = player.inGame;
    this.view.position.set(lerp(paddle.prevX, paddle.x, alpha), lerp(paddle.prevY, paddle.y, alpha));
    this.view.rotation = lerp(paddle.prevAngle, paddle.angle, alpha);

    this.#flipped.visible = Boolean(effects.flip);
    if (effects.flip) {
      // Upright below the paddle, or above it where there is no room.
      const distance = paddle.y > this.#config.arena.height - 70 ? -48 : 48;
      const { rotation } = this.view;
      this.#flipped.rotation = -rotation;
      this.#flipped.position.set(Math.sin(rotation) * distance, Math.cos(rotation) * distance);
      this.#flipped.alpha = expiryBlink(effects.flip.ticksLeft / this.#config.simulation.tickRate);
    }

    const { count, lit } = this.#lights(paddle.softTouches);
    if (lit > this.#lit) this.#refill = 1;
    this.#lit = lit;
    this.#refill = Math.max(0, this.#refill - seconds * 3);
    this.#flash = Math.max(0, this.#flash - seconds * 5);

    this.#body.clear();
    this.#glow.visible = !paddle.broken || paddle.ghost <= 0;
    if (!this.#glow.visible) {
      this.#drawPieces(color, 1 - paddle.ghost / this.#config.antiStall.ghostSeconds);
      return;
    }
    const isSwinging = paddle.swing > 0;
    const blink = lit === 0 ? 0.5 + 0.5 * Math.cos(time * 15) : 0;
    this.#glow.tint = color;
    this.#glow.alpha = Math.min(1, (isSwinging ? 0.8 : 0.35) + this.#flash * 0.5 + blink * 0.5);
    // The glow's spread stays the same; only the bar inside it is stretched.
    this.#glow.width = paddle.width + PADDLE_GLOW * 2;
    this.#drawBody(isSwinging || blink > 0.5 ? 0xffffff : color, color, count, lit, isSwinging);
    if (effects.long) this.#dimEnds(1 - expiryBlink(effects.long.ticksLeft / this.#config.simulation.tickRate));
  }

  #lights(softTouches: number): { count: number; lit: number } {
    const max = this.#config.swing.maxSoftTouches;
    // With too many to tell apart, show a single light that goes out with the last one.
    if (max > MAX_LIGHTS) return { count: 1, lit: softTouches < max ? 1 : 0 };
    return { count: max, lit: Math.max(0, max - softTouches) };
  }

  #drawBody(outline: number, color: number, count: number, lit: number, isSwinging: boolean): void {
    const w = this.#width;
    const h = this.#config.paddle.height;
    // Always whole and solid: every part of it can hit, lit or not.
    this.#body
      .roundRect(-w / 2, -h / 2, w, h, 4)
      .fill(darken(color, 0.3))
      .stroke({ width: 3, color: outline, alignment: 1 });
    const inset = 5;
    const gap = 4;
    const size = (w - inset * 2 - gap * (count - 1)) / count;
    for (let i = 0; i < lit; i++) {
      this.#body
        .roundRect(-w / 2 + inset + i * (size + gap), -h / 2 + inset, size, h - inset * 2, 1.5)
        .fill(isSwinging ? 0xffffff : color);
    }
    if (this.#refill > 0 && lit > 0) {
      this.#body.roundRect(-w / 2, -h / 2, w, h, 4).fill({ color: 0xffffff, alpha: this.#refill });
    }
  }

  /** The extra length flickers shortly before it goes. */
  #dimEnds(strength: number): void {
    const { width, height: h } = this.#config.paddle;
    const extra = (this.#width - width) / 2;
    if (extra <= 0 || strength <= 0) return;
    for (const x of [-this.#width / 2, width / 2]) {
      this.#body.rect(x, -h / 2, extra, h).fill({ color: COLORS.ground, alpha: strength });
    }
  }

  /** @param progress from breaking apart to being whole again, 0..1 */
  #drawPieces(color: number, progress: number): void {
    const w = this.#width;
    const h = this.#config.paddle.height;
    const apart = progress < 0.3 ? 1 - (1 - progress / 0.3) ** 3 : Math.min(1, (1 - progress) / 0.3);
    for (let i = 0; i < CRACKS.length - 1; i++) {
      const [from, to] = [(CRACKS[i]! - 0.5) * w, (CRACKS[i + 1]! - 0.5) * w];
      const middle = (from + to) / 2;
      // Slanted cuts, except at the paddle's own ends.
      const slantFrom = i === 0 ? 0 : 7;
      const slantTo = i === CRACKS.length - 2 ? 0 : 7;
      const turn = (i % 2 ? -0.5 : 0.35) * apart;
      const [dx, dy] = [(middle / w) * 90 * apart, (14 + (i % 2) * 16) * apart];
      const corner = (x: number, y: number) => [
        middle + dx + (x - middle) * Math.cos(turn) - y * Math.sin(turn),
        dy + (x - middle) * Math.sin(turn) + y * Math.cos(turn),
      ];
      this.#body
        .poly([
          ...corner(from + slantFrom, -h / 2),
          ...corner(to + slantTo, -h / 2),
          ...corner(to - slantTo, h / 2),
          ...corner(from - slantFrom, h / 2),
        ])
        .fill({ color: darken(color, 0.3), alpha: 1 - 0.3 * apart })
        .stroke({ width: 2.5, color, alignment: 1, alpha: 1 - 0.3 * apart });
    }
  }
}

const EFFECT_ICONS: Record<EffectKind, (graphics: Graphics, r: number) => Graphics> = {
  // A ball bouncing on a line.
  floor: (g, r) => g.roundRect(-r, 0.62 * r, 2 * r, 0.26 * r, 2).circle(0, -0.2 * r, 0.34 * r),
  // A bar being pulled apart.
  long: (g, r) =>
    g
      .roundRect(-0.5 * r, -0.16 * r, r, 0.32 * r, 2)
      .poly([-1.15 * r, 0, -0.65 * r, -0.45 * r, -0.65 * r, 0.45 * r])
      .poly([1.15 * r, 0, 0.65 * r, -0.45 * r, 0.65 * r, 0.45 * r]),
  // A bar being squeezed together.
  short: (g, r) =>
    g
      .roundRect(-0.28 * r, -0.16 * r, 0.56 * r, 0.32 * r, 2)
      .poly([-0.42 * r, 0, -1.0 * r, -0.45 * r, -1.0 * r, 0.45 * r])
      .poly([0.42 * r, 0, 1.0 * r, -0.45 * r, 1.0 * r, 0.45 * r]),
  // Left and right changing places.
  flip: (g, r) =>
    g
      .rect(-0.45 * r, -0.55 * r, 1.35 * r, 0.22 * r)
      .poly([-1.0 * r, -0.44 * r, -0.4 * r, -0.88 * r, -0.4 * r, 0])
      .rect(-0.9 * r, 0.33 * r, 1.35 * r, 0.22 * r)
      .poly([1.0 * r, 0.44 * r, 0.4 * r, 0, 0.4 * r, 0.88 * r]),
};

/** Makes a trap look like a mine, so that telling it apart doesn't depend on colour. */
function drawSpikes(radius: number, color: number): Graphics {
  const graphics = new Graphics();
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2;
    const point = (turn: number, distance: number) => [Math.cos(angle + turn) * distance, Math.sin(angle + turn) * distance];
    graphics.poly([...point(-0.16, radius + 1), ...point(0, radius + 13), ...point(0.16, radius + 1)]);
  }
  return graphics.fill(color);
}

class BubbleView {
  readonly view = new Container();
  readonly #ring = new Graphics();
  readonly #radius: number;
  readonly #color: number;

  constructor(kind: EffectKind, radius: number, glow: Sprite) {
    this.#radius = radius;
    this.#color = bubbleColor(kind);
    const r = radius * 0.52;
    const icon = EFFECT_ICONS[kind](new Graphics(), r).fill(this.#color);
    this.view.addChild(glow, this.#ring, icon);
    if (isTrap(kind)) this.view.addChild(drawSpikes(radius, this.#color));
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
      .fill({ color: this.#color, alpha: 0.12 })
      .stroke({ width: 2, color: this.#color, alpha: 0.35 })
      .moveTo(0, -r)
      .arc(0, 0, r, -Math.PI / 2, end)
      .stroke({ width: 4, color: this.#color });
  }
}
