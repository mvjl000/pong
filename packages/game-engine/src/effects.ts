import type { GameConfig } from '@tiltball/config';
import type { EffectKind, Player } from './types.ts';

/** How long each effect lasts once collected. What it does is up to the part of the engine it affects. */
export const EFFECT_SECONDS: Record<EffectKind, (config: GameConfig) => number> = {
  floor: (config) => config.effect.floorSeconds,
  long: (config) => config.effect.longPaddleSeconds,
  short: (config) => config.effect.shortPaddleSeconds,
};

const HARMFUL: ReadonlySet<EffectKind> = new Set(['short']);

/** Whether players would rather not collect it. */
export const isHarmful = (kind: EffectKind): boolean => HARMFUL.has(kind);

/** How long a player's paddle should be with everything that is working on it. */
export function paddleLength(config: GameConfig, effects: Player['effects']): number {
  const { longPaddleFactor, shortPaddleFactor } = config.effect;
  return config.paddle.width * (effects.long ? longPaddleFactor : 1) * (effects.short ? shortPaddleFactor : 1);
}

export const EFFECT_KINDS = Object.keys(EFFECT_SECONDS) as EffectKind[];
