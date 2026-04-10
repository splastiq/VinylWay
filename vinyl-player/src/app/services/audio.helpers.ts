import { clamp } from '../utils/math.utils';

export function cubicSample(channel: Float32Array, position: number): number {
  const last = channel.length - 1;
  const base = Math.floor(position);
  const frac = position - base;
  const y0 = channel[clamp(base - 1, 0, last)];
  const y1 = channel[clamp(base, 0, last)];
  const y2 = channel[clamp(base + 1, 0, last)];
  const y3 = channel[clamp(base + 2, 0, last)];
  return (
    0.5 *
    (2 * y1 +
      (-y0 + y2) * frac +
      (2 * y0 - 5 * y1 + 4 * y2 - y3) * frac * frac +
      (-y0 + 3 * y1 - 3 * y2 + y3) * frac * frac * frac)
  );
}
