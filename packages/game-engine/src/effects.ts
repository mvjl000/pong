import type { GameConfig } from '@tiltball/config';
import type { EffectKind, Player } from './types.ts';

interface EffectRules {
  /**
   * What it changes about its owner's game. Only one effect at a time can change the same thing:
   * collecting another one replaces it. Effects on different things run side by side.
   */
  changes: 'floor' | 'paddle-length';
  seconds(config: GameConfig): number;
  /** Whether players would rather not collect it. */
  isHarmful?: boolean;
}

/** The rules of each effect. Carrying it out is up to the part of the engine it changes. */
const EFFECTS: Record<EffectKind, EffectRules> = {
  floor: { changes: 'floor', seconds: (config) => config.effect.floorSeconds },
  long: { changes: 'paddle-length', seconds: (config) => config.effect.longPaddleSeconds },
  short: { changes: 'paddle-length', seconds: (config) => config.effect.shortPaddleSeconds, isHarmful: true },
};

export const EFFECT_KINDS = Object.keys(EFFECTS) as EffectKind[];

export const isHarmful = (kind: EffectKind): boolean => EFFECTS[kind].isHarmful ?? false;

/** Starts an effect in place of whatever was changing the same thing, itself included. */
export function startEffect(config: GameConfig, player: Player, kind: EffectKind): void {
  for (const other of EFFECT_KINDS) {
    if (EFFECTS[other].changes === EFFECTS[kind].changes) delete player.effects[other];
  }
  const totalTicks = Math.round(EFFECTS[kind].seconds(config) * config.simulation.tickRate);
  player.effects[kind] = { ticksLeft: totalTicks, totalTicks };
}

/** How long a player's paddle should be right now. */
export function paddleLength({ paddle, effect }: GameConfig, { effects }: Player): number {
  if (effects.long) return paddle.width * effect.longPaddleFactor;
  if (effects.short) return paddle.width * effect.shortPaddleFactor;
  return paddle.width;
}
