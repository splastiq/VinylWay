import { Stretch } from '@soundtouchjs/core';
import { cubicSample } from '../app/services/audio.helpers';

/** Pull-based WSOLA: decoded PCM lets us provide lookahead without starving 128-frame blocks. */
export class SoundTouchTempo {
  private readonly stretch: Stretch;
  private readonly input = new Float32Array(2048);
  private readonly output = new Float32Array(256);
  private cursor = 0;
  private ready = false;
  underruns = 0;

  constructor(private readonly outputRate: number) {
    this.stretch = new Stretch({ sampleRate: outputRate, createBuffers: true });
    this.stretch.setStretchParameters({ sequenceMs: 60, seekWindowMs: 20, overlapMs: 12, quickSeek: true });
  }

  reset(): void {
    this.stretch.clear();
    this.ready = false;
  }

  render(left: Float32Array, right: Float32Array, sourceRate: number, position: number,
    speed: number, start: number, end: number, loop: boolean, outL: Float32Array, outR: Float32Array): void {
    if (!Number.isFinite(speed) || Math.abs(speed) < 0.0001 || end <= start) {
      outL.fill(0); outR.fill(0); return;
    }
    const direction = Math.sign(speed);
    const step = direction * sourceRate / this.outputRate;
    if (!this.ready) { this.cursor = position * sourceRate; this.ready = true; }
    this.stretch.tempo = Math.abs(speed);
    const first = start * sourceRate;
    const last = end * sourceRate;
    const length = last - first;
    const count = outL.length;
    // At most 16 input chunks per render quantum, including initial priming.
    for (let attempt = 0; this.stretch.outputBuffer!.frameCount < count && attempt < 16; attempt++) {
      for (let i = 0; i < 1024; i++) {
        if (loop) this.cursor = first + ((this.cursor - first) % length + length) % length;
        const valid = this.cursor >= first && this.cursor < last;
        this.input[i * 2] = valid ? cubicSample(left, this.cursor) : 0;
        this.input[i * 2 + 1] = valid ? cubicSample(right, this.cursor) : 0;
        this.cursor += step;
      }
      this.stretch.inputBuffer!.putSamples(this.input, 0, 1024);
      this.stretch.process();
    }
    const available = Math.min(count, this.stretch.outputBuffer!.frameCount);
    if (available < count) this.underruns++;
    this.stretch.outputBuffer!.extract(this.output, 0, available);
    this.stretch.outputBuffer!.receive(available);
    for (let i = 0; i < count; i++) {
      outL[i] = i < available ? this.output[i * 2] : 0;
      outR[i] = i < available ? this.output[i * 2 + 1] : 0;
    }
  }
}
