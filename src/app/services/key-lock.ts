import { cubicSample } from './audio.helpers';

/** Stereo-linked waveform-similarity overlap-add; the transport owns the playhead. */
export class KeyLockProcessor {
  private age = 0;
  private readonly hop = 1024;
  private previous = 0;
  private current = 0;
  private direction = 0;
  private readonly weights = Float32Array.from({ length: 1024 }, (_, i) =>
    0.5 - 0.5 * Math.cos(Math.PI * i / 1024));
  left = 0;
  right = 0;

  reset(): void { this.direction = 0; }

  private position(position: number, length: number, loop: boolean): number {
    return loop ? ((position % length) + length) % length : position;
  }

  private sample(channel: Float32Array, position: number, loop: boolean): number {
    const p = this.position(position, channel.length, loop);
    return p < 0 || p >= channel.length ? 0 : cubicSample(channel, p);
  }

  render(left: Float32Array, right: Float32Array, position: number, step: number, direction: number, loop: boolean): void {
    if (direction !== this.direction) {
      this.direction = direction;
      this.age = 0;
      this.current = position;
      this.previous = position - this.hop * step * direction;
    }
    if (this.age === this.hop) {
      this.age = 0;
      this.previous = this.current;
      const continuation = this.previous + this.hop * step * direction;
      let best = -Infinity;
      let bestOffset = 0;
      // Search only once per grain; one shared alignment preserves stereo phase.
      for (let offset = -256; offset <= 256; offset += 8) {
        let dot = 0;
        let energyA = 0;
        let energyB = 0;
        for (let i = 0; i < this.hop; i += 8) {
          const aPos = Math.floor(this.position(continuation + i * step * direction, left.length, loop));
          const bPos = Math.floor(this.position(position + offset * step + i * step * direction, left.length, loop));
          const a = left[aPos] ?? 0;
          const b = left[bPos] ?? 0;
          dot += a * b;
          energyA += a * a;
          energyB += b * b;
        }
        const score = dot / Math.sqrt(energyA * energyB + 1e-12) - Math.abs(offset) * 1e-7;
        if (score > best) { best = score; bestOffset = offset; }
      }
      this.current = position + bestOffset * step;
    }
    const weight = this.weights[this.age];
    const a = this.previous + (this.hop + this.age) * step * direction;
    const b = this.current + this.age * step * direction;
    this.left = this.sample(left, a, loop) * (1 - weight) + this.sample(left, b, loop) * weight;
    this.right = this.sample(right, a, loop) * (1 - weight) + this.sample(right, b, loop) * weight;
    this.age++;
  }
}
