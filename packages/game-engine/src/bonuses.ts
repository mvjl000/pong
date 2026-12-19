import type { GameConfig } from '@tiltball/config';
import type { BonusKind } from './types.ts';

/** How long each bonus lasts once collected. What it does is up to the part of the engine it affects. */
export const BONUS_SECONDS: Record<BonusKind, (config: GameConfig) => number> = {
  floor: (config) => config.bonus.floorSeconds,
};

export const BONUS_KINDS = Object.keys(BONUS_SECONDS) as BonusKind[];
