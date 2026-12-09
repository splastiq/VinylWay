import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it } from 'vitest';

it('registers the standalone worklet bundle and renders through its MessagePort protocol', () => {
  const messages: { position: number; underruns: number; revision: number }[] = [];
  let Processor: any;
  class HostProcessor {
    port = { onmessage: null as any, postMessage: (data: any) => messages.push(data) };
  }
  const code = readFileSync(new URL('../../public/audio/vinyl-processor.js', import.meta.url), 'utf8');
  runInNewContext(code, { sampleRate: 44100, AudioWorkletProcessor: HostProcessor,
    registerProcessor: (name: string, Constructor: any) => {
      expect(name).toBe('vinyl-renderer'); Processor = Constructor;
    } });
  const processor = new Processor();
  const source = Float32Array.from({ length: 44100 * 4 }, (_, i) => Math.sin(i * 2 * Math.PI * 440 / 44100) * 0.5);
  processor.port.onmessage({ data: { type: 'track', generation: 1, left: source, right: source, sampleRate: 44100 } });
  processor.port.onmessage({ data: { type: 'control', control: {
    revision: 1, playing: true, dragging: false, keyLock: true, targetSpeed: 1.08,
    loop: null, repeat: true, ramp: null, seek: 0,
  } } });
  let peak = 0;
  for (let b = 0; b < 400; b++) {
    const outputs = [[new Float32Array(128), new Float32Array(128)]];
    expect(processor.process([], outputs)).toBe(true);
    for (const sample of outputs[0][0]) {
      expect(Number.isFinite(sample)).toBe(true);
      peak = Math.max(peak, Math.abs(sample));
    }
  }
  expect(peak).toBeGreaterThan(0.1);
  expect(messages.length).toBeGreaterThan(20);
  expect(messages.at(-1)?.underruns).toBe(0);
  expect(messages.at(-1)?.revision).toBe(1);
});
