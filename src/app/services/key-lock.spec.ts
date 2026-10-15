import { describe, expect, it } from 'vitest';
import { KeyLockProcessor } from './key-lock';

describe('KeyLockProcessor', () => {
  const sampleRate = 44100;
  const source = Float32Array.from({ length: sampleRate * 6 }, (_, i) =>
    Math.sin(2 * Math.PI * 440 * i / sampleRate));
  const right = Float32Array.from(source, value => -value);

  it.each([0.5, 0.92, 1, 1.08, 1.5, 2, -0.92, -2])('preserves 440 Hz at speed %s and keeps stereo phase', speed => {
    const processor = new KeyLockProcessor();
    let crossings = 0;
    let previous = 0;
    let position = sampleRate * 3;
    for (let i = 0; i < sampleRate; i++) {
      processor.render(source, right, position, 1, Math.sign(speed), false);
      if (previous <= 0 && processor.left > 0) crossings++;
      if (i % 1024 === 0) expect(Math.abs(processor.left + processor.right)).toBeLessThan(1e-6);
      previous = processor.left;
      position += speed;
    }
    expect(Math.abs(crossings - 440)).toBeLessThan(4);
  });

  it('handles differing source/output rates', () => {
    const processor = new KeyLockProcessor();
    let crossings = 0;
    let previous = 0;
    const step = sampleRate / 48000;
    for (let i = 0; i < 48000; i++) {
      processor.render(source, source, sampleRate + i * step * 1.16, step, 1, false);
      if (previous <= 0 && processor.left > 0) crossings++;
      previous = processor.left;
    }
    expect(Math.abs(crossings - 440)).toBeLessThan(4);
  });

  it('resets after a seek and produces finite output at loop boundaries', () => {
    const processor = new KeyLockProcessor();
    for (let i = 0; i < 3000; i++) processor.render(source, source, source.length - 10 + i, 1, 1, true);
    expect(Number.isFinite(processor.left)).toBe(true);
    processor.reset();
    processor.render(source, source, 125, 1, 1, false);
    expect(processor.left).toBeCloseTo(source[125], 6);
  });
});
