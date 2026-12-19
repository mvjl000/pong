/**
 * The controls are always laid out sideways. When the browser itself is upright, because of
 * rotation lock or because the phone was tilted far enough to flip it, they are turned instead.
 */
export interface Facing {
  /** How far the controls are turned within the page, in degrees clockwise. */
  turn: 0 | 90 | -90;
  /** Rotation of the controls from the phone's portrait position, like `screen.orientation.angle`. */
  angle: number;
  /** The way round the phone was last seen sideways: 90 has its bottom edge on the right. */
  sideways: 90 | 270;
}

/** @param screenAngle rotation of the screen from portrait, in degrees */
export function nextFacing(sideways: Facing['sideways'], isPortrait: boolean, screenAngle: number): Facing {
  const normalized = ((screenAngle % 360) + 360) % 360;
  if (!isPortrait) {
    const seen = normalized === 90 || normalized === 270 ? normalized : sideways;
    return { turn: 0, angle: normalized, sideways: seen };
  }
  // Keep facing the way they did before the browser flipped, so that nothing moves for the player.
  const turn = sideways === 90 ? 90 : -90;
  return { turn, angle: (normalized + turn + 360) % 360, sideways };
}

/** Converts a position in the page to one in the turned controls. */
export function toControls(
  turn: Facing['turn'],
  x: number,
  y: number,
  page: { width: number; height: number },
): { x: number; y: number } {
  switch (turn) {
    case 0:
      return { x, y };
    case 90:
      return { x: y, y: page.width - x };
    case -90:
      return { x: page.height - y, y: x };
  }
}
