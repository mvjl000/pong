const DEG = Math.PI / 180;

/**
 * How far the right-hand edge of the screen is raised above the left, in degrees.
 *
 * The orientation sensor's angles are relative to the phone in portrait and mix with each
 * other as it turns. Working out which way is up in the phone's own frame, and measuring
 * only the part along the screen's horizontal axis, isolates the sideways tilt: pitching
 * the phone towards or away from you turns it around that very axis and changes nothing.
 *
 * @param beta front-to-back tilt from `deviceorientation`, in degrees
 * @param gamma left-to-right tilt from `deviceorientation`, in degrees
 * @param screenAngle rotation of the screen from portrait, in degrees (90 or 270 in landscape)
 */
export function sideElevation(beta: number, gamma: number, screenAngle: number): number {
  const upX = -Math.cos(beta * DEG) * Math.sin(gamma * DEG);
  const upY = Math.sin(beta * DEG);
  const rightX = Math.cos(screenAngle * DEG);
  const rightY = -Math.sin(screenAngle * DEG);
  const slope = upX * rightX + upY * rightY;
  return Math.asin(Math.max(-1, Math.min(1, slope))) / DEG;
}

export interface TiltResponse {
  deadZone: number;
  sensitivity: number;
  maxAngle: number;
}

/**
 * Paddle angle in radians, clockwise positive, for an elevation in degrees relative to
 * neutral. Raising the right side turns the paddle counterclockwise, as if you held it.
 */
export function paddleAngle(elevation: number, { deadZone, sensitivity, maxAngle }: TiltResponse): number {
  // Subtracting the dead zone, rather than just ignoring it, avoids a jump at its edge.
  const beyond = Math.max(0, Math.abs(elevation) - deadZone);
  const degrees = Math.min(maxAngle, beyond * sensitivity);
  return -Math.sign(elevation) * degrees * DEG || 0;
}
