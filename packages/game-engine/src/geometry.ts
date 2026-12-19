/**
 * Circle versus box tests, done in the box's own frame by treating the circle as a point
 * and growing the box by the circle's radius (which rounds its corners).
 */

export interface Contact {
  /** Unit normal pointing out of the box. */
  nx: number;
  ny: number;
}

/**
 * First contact as a point moves from A to B, with `t` in 0..1. Returns null when there is
 * none, or when the point moves away or starts inside.
 */
export function sweepRoundedBox(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  halfW: number,
  halfH: number,
  radius: number,
): (Contact & { t: number }) | null {
  const dx = bx - ax;
  const dy = by - ay;
  let hit: (Contact & { t: number }) | null = null;
  const consider = (t: number, nx: number, ny: number) => {
    if (t >= 0 && t <= 1 && (!hit || t < hit.t)) hit = { t, nx, ny };
  };

  if (dx !== 0) {
    const side = dx > 0 ? -1 : 1;
    const t = (side * (halfW + radius) - ax) / dx;
    if (Math.abs(ay + dy * t) <= halfH) consider(t, side, 0);
  }
  if (dy !== 0) {
    const side = dy > 0 ? -1 : 1;
    const t = (side * (halfH + radius) - ay) / dy;
    if (Math.abs(ax + dx * t) <= halfW) consider(t, 0, side);
  }

  const lengthSq = dx * dx + dy * dy;
  if (lengthSq > 0) {
    for (const cx of [-halfW, halfW]) {
      for (const cy of [-halfH, halfH]) {
        const fx = ax - cx;
        const fy = ay - cy;
        const approach = fx * dx + fy * dy;
        const gap = fx * fx + fy * fy - radius * radius;
        const discriminant = approach * approach - lengthSq * gap;
        if (approach >= 0 || gap < 0 || discriminant < 0) continue;
        const t = (-approach - Math.sqrt(discriminant)) / lengthSq;
        const nx = (fx + dx * t) / radius;
        const ny = (fy + dy * t) / radius;
        // Only the outward quarter of the corner circle is on the rounded outline.
        if (nx * cx >= 0 && ny * cy >= 0) consider(t, nx, ny);
      }
    }
  }
  return hit;
}

/** Shortest way out for a point inside the rounded box, or null when it is outside. */
export function overlapRoundedBox(
  px: number,
  py: number,
  halfW: number,
  halfH: number,
  radius: number,
): (Contact & { depth: number }) | null {
  const dx = px - Math.max(-halfW, Math.min(halfW, px));
  const dy = py - Math.max(-halfH, Math.min(halfH, py));
  const distance = Math.hypot(dx, dy);
  if (distance >= radius) return null;
  if (distance > 0) return { nx: dx / distance, ny: dy / distance, depth: radius - distance };

  const toSide = halfW - Math.abs(px);
  const toFace = halfH - Math.abs(py);
  return toSide < toFace
    ? { nx: px < 0 ? -1 : 1, ny: 0, depth: toSide + radius }
    : { nx: 0, ny: py < 0 ? -1 : 1, depth: toFace + radius };
}

/** Distance from a point to the segment AB. */
export function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSq));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}
