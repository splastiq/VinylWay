import { describe, expect, it } from 'vitest';
import { TransportControl, VinylRenderer } from './vinyl-renderer';

const rate = 44100;
const source = Float32Array.from({ length: rate * 8 }, (_, i) => Math.sin(2 * Math.PI * 440 * i / rate) * 0.5);
const opposite = Float32Array.from(source, x => -x);
function command(overrides: Partial<TransportControl> = {}): TransportControl {
  return { revision: 1, playing: true, dragging: false, targetSpeed: 1, repeat: true,
    keyLock: true, loop: null, ramp: null, seek: 2, ...overrides };
}
function render(engine: VinylRenderer, blocks = 400) {
  const left = new Float32Array(128), right = new Float32Array(128);
  const samples = new Float32Array(blocks * 128);
  for (let b = 0; b < blocks; b++) {
    engine.process(left, right);
    samples.set(left, b * 128);
    expect(left.every(Number.isFinite)).toBe(true);
    expect(right.every(Number.isFinite)).toBe(true);
  }
  return samples;
}
function frequency(samples: Float32Array, sampleRate = rate) {
  let crossings = 0;
  const start = 4096;
  for (let i = start + 1; i < samples.length; i++) if (samples[i - 1] <= 0 && samples[i] > 0) crossings++;
  return crossings * sampleRate / (samples.length - start);
}

describe('SoundTouch transport in 128-frame AudioWorklet quanta', () => {
  it.each([0.5, 0.92, 1, 1.08, 1.5, 2, -0.92, -2])('keeps pitch at speed %s without starving the renderer', speed => {
    const engine = new VinylRenderer(rate);
    engine.load(source, opposite, rate);
    engine.update(command({ targetSpeed: speed }));
    const samples = render(engine);
    expect(frequency(samples)).toBeCloseTo(440, -1);
    expect(engine.underruns).toBe(0);
    const l = new Float32Array(128), r = new Float32Array(128);
    engine.process(l, r);
    expect(l.every((x, i) => Math.abs(x + r[i]) < 1e-5)).toBe(true);
  });
  it('handles 44.1 kHz sources on a 48 kHz audio device', () => {
    const engine = new VinylRenderer(48000);
    engine.load(source, source, rate);
    engine.update(command({ targetSpeed: 1.16 }));
    expect(frequency(render(engine), 48000)).toBeCloseTo(440, -1);
    expect(engine.underruns).toBe(0);
  });
  it('changes pitch normally with Key Lock disabled', () => {
    const engine = new VinylRenderer(rate);
    engine.load(source, source, rate);
    engine.update(command({ keyLock: false, targetSpeed: 1.5 }));
    expect(frequency(render(engine))).toBeCloseTo(660, -1);
  });
  it('keeps time advancing when changing locked tempo without resetting the source', () => {
    const engine = new VinylRenderer(rate);
    engine.load(source, source, rate);
    engine.update(command());
    render(engine, 200);
    const position = engine.position;
    engine.update(command({ revision: 2, seek: undefined, targetSpeed: 1.08 }));
    const output = render(engine);
    expect(engine.position).toBeCloseTo(position + output.length / rate * 1.08, 5);
    expect(frequency(output)).toBeCloseTo(440, -1);
    expect(engine.underruns).toBe(0);
  });
  it.each([1, -1])('preserves region loop boundaries at direction %s', direction => {
    const engine = new VinylRenderer(rate);
    engine.load(source, source, rate);
    engine.update(command({ targetSpeed: direction, seek: 1, loop: { start: 1, end: 1.5 } }));
    render(engine);
    expect(engine.position).toBeGreaterThanOrEqual(1);
    expect(engine.position).toBeLessThanOrEqual(1.5);
    expect(engine.underruns).toBe(0);
  });
  it('supports scratching, seek, pause and resuming Key Lock', () => {
    const engine = new VinylRenderer(rate);
    engine.load(source, source, rate);
    engine.update(command()); render(engine, 20);
    engine.update(command({ dragging: true, seek: 3, targetSpeed: -1 }));
    render(engine, 20);
    expect(engine.position).toBeLessThan(3);
    engine.update(command({ playing: false, dragging: false, seek: undefined, targetSpeed: 0 }));
    render(engine, 20);
    const paused = engine.position;
    render(engine, 20);
    expect(engine.position).toBe(paused);
    engine.update(command({ seek: 4, targetSpeed: 0.92 }));
    expect(frequency(render(engine))).toBeCloseTo(440, -1);
  });
  it('completes a one-second motor stop without leaving the engine running', () => {
    const engine = new VinylRenderer(rate);
    engine.load(source, source, rate);
    engine.update(command({ playing: false, targetSpeed: 0, ramp: { from: 1, to: 0, total: rate } }));
    render(engine);
    expect(engine.speed).toBe(0);
    expect(engine.rampRemaining).toBe(0);
  });
  it('stops at the track end when repeat is disabled', () => {
    const engine = new VinylRenderer(rate);
    engine.load(source, source, rate);
    engine.update(command({ seek: 7.9, repeat: false }));
    render(engine, 100);
    expect(engine.ended).toBe(true);
    expect(engine.position).toBe(8);
  });
});
