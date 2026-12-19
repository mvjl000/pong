import type { GameConfig } from '@tiltball/config';
import type { BonusKind } from './types.ts';

export type HitParams = GameConfig['hit'];

export interface BonusDefinition {
  durationSeconds(config: GameConfig): number;
  /** Adjusts how the owner's paddle hits the ball while the bonus is active. */
  modifyHit(hit: HitParams, config: GameConfig): HitParams;
}

/** To add a bonus, extend `BonusKind` and describe its effect here. Physics stays untouched. */
export const BONUSES: Record<BonusKind, BonusDefinition> = {
  'power-boost': {
    durationSeconds: (config) => config.powerBoost.durationSeconds,
    modifyHit: (hit, { powerBoost }) => ({
      ...hit,
      momentumTransfer: powerBoost.momentumTransfer,
      kick: powerBoost.kick,
      maxExitSpeed: powerBoost.maxExitSpeed,
    }),
  },
};

export const BONUS_KINDS = Object.keys(BONUSES) as BonusKind[];
