import { Texture } from 'pixi.js';

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement('canvas');
  element.width = width;
  element.height = height;
  return [element, element.getContext('2d')!];
}

/** Soft round light. Pre-drawn sprites look like a glow filter at a fraction of the cost. */
export function glowTexture(): Texture {
  const size = 256;
  const [element, context] = canvas(size, size);
  const gradient = context.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  gradient.addColorStop(0, 'rgba(255,255,255,1)');
  gradient.addColorStop(0.25, 'rgba(255,255,255,0.42)');
  gradient.addColorStop(0.55, 'rgba(255,255,255,0.1)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, size, size);
  return Texture.from(element);
}

/** The halo of a bar, with `spread` of light around it. */
export function barGlowTexture(width: number, height: number, spread: number): Texture {
  const [element, context] = canvas(width + spread * 2, height + spread * 2);
  // Draw the bar off-canvas so that only its blurred shadow shows.
  const away = element.width * 2;
  context.shadowColor = '#fff';
  context.shadowOffsetX = away;
  for (const blur of [spread * 0.9, spread * 0.4]) {
    context.shadowBlur = blur;
    context.fillRect(spread - away, spread, width, height);
  }
  return Texture.from(element);
}
