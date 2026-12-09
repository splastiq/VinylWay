import { cubicSample } from '../app/services/audio.helpers';
import { SoundTouchTempo } from './soundtouch-tempo';

export interface TransportControl {
  revision: number;
  playing: boolean;
  dragging: boolean;
  targetSpeed: number;
  repeat: boolean;
  keyLock: boolean;
  loop: { start: number; end: number } | null;
  ramp: { from: number; to: number; total: number } | null;
  seek?: number;
}

export class VinylRenderer {
  private left: Float32Array = new Float32Array(0);
  private right: Float32Array = this.left;
  private sourceRate = 44100;
  private control: TransportControl = { revision: 0, playing: false, dragging: false,
    targetSpeed: 0, repeat: true, keyLock: false, loop: null, ramp: null };
  private readonly tempo: SoundTouchTempo;
  private ramp: { from: number; to: number; total: number; remaining: number } | null = null;
  private mode = '';
  private smoothRemaining = 0;
  private lastLeft = 0;
  private lastRight = 0;
  private smoothSpeed = 0;
  position = 0;
  speed = 0;
  advance = 0;
  ended = false;
  revision = 0;
  keyLockBypassed = false;

  constructor(private readonly outputRate: number) { this.tempo = new SoundTouchTempo(outputRate); }
  get duration(): number { return this.left.length / this.sourceRate; }
  get rampRemaining(): number { return this.ramp?.remaining ?? 0; }
  get underruns(): number { return this.tempo.underruns; }

  load(left: Float32Array, right: Float32Array, sourceRate: number): void {
    this.left = left;
    this.right = right;
    this.sourceRate = sourceRate;
    this.position = this.speed = this.advance = 0;
    this.ramp = null;
    this.control = { ...this.control, playing: false, dragging: false, targetSpeed: 0, loop: null, ramp: null };
    this.ended = false;
    this.reset();
  }

  private reset(): void {
    this.tempo.reset();
    this.mode = '';
    this.smoothRemaining = Math.round(this.outputRate * 0.005);
  }

  update(next: TransportControl): void {
    if (next.seek !== undefined) {
      this.position = Math.max(0, Math.min(this.duration, next.seek));
      this.advance = 0;
      this.reset();
    }
    if (next.dragging !== this.control.dragging || next.keyLock !== this.control.keyLock ||
        next.playing !== this.control.playing || next.loop?.start !== this.control.loop?.start ||
        next.loop?.end !== this.control.loop?.end || Math.sign(next.targetSpeed) !== Math.sign(this.control.targetSpeed)) this.reset();
    if (next.ramp && (next.ramp.from !== this.control.ramp?.from || next.ramp.to !== this.control.ramp?.to || next.ramp.total !== this.control.ramp?.total)) {
      this.ramp = { ...next.ramp, remaining: next.ramp.total };
      this.speed = next.ramp.from;
    } else if (!next.ramp) this.ramp = null;
    if (next.targetSpeed !== this.control.targetSpeed) this.smoothSpeed = Math.round(this.outputRate * 0.015);
    this.control = next;
    this.revision = next.revision;
    this.ended = false;
  }

  private normalize(): void {
    const c = this.control;
    const region = c.dragging ? null : c.loop;
    const start = region?.start ?? 0;
    const end = region?.end ?? this.duration;
    const loop = !c.dragging && (c.playing || this.ramp !== null) && (!!region || c.repeat);
    if (loop && end > start && ((this.speed > 0 && (this.position >= end || this.position < start)) ||
        (this.speed < 0 && (this.position <= start || this.position > end)))) {
      const length = end - start;
      this.position = start + ((this.position - start) % length + length) % length;
      if (this.speed < 0 && this.position === start) this.position = end - 1 / this.sourceRate;
    } else if (!loop && ((this.position >= this.duration && this.speed > 0) || (this.position <= 0 && this.speed < 0))) {
      this.position = Math.max(0, Math.min(this.duration, this.position));
      this.speed = 0;
      if (!c.dragging && c.playing) this.ended = true;
    }
  }

  process(outL: Float32Array, outR: Float32Array): void {
    outL.fill(0); outR.fill(0);
    if (!this.left.length) return;
    const c = this.control;
    this.keyLockBypassed = c.keyLock && c.playing && !c.dragging && (Math.abs(c.targetSpeed) < 0.25 || Math.abs(c.targetSpeed) > 2.5);
    const locked = c.keyLock && c.playing && !c.dragging && !this.ramp && !this.keyLockBypassed;
    const mode = locked ? `lock:${Math.sign(c.targetSpeed)}` : 'vinyl';
    if (mode !== this.mode) { this.tempo.reset(); this.mode = mode; this.smoothRemaining = Math.round(this.outputRate * 0.005); }
    if (locked) {
      // WSOLA pulls original-pitch PCM; tempo changes never resample the source pitch.
      this.speed = c.targetSpeed;
      this.normalize();
      if (this.ended) return;
      const region = c.loop;
      this.tempo.render(this.left, this.right, this.sourceRate, this.position, this.speed,
        region?.start ?? 0, region?.end ?? this.duration, !!region || c.repeat, outL, outR);
    }
    for (let i = 0; i < outL.length; i++) {
      if (this.ended) { outL[i] = outR[i] = 0; continue; }
      if (!locked) {
        if (this.ramp) {
          const r = this.ramp;
          this.speed = r.from + (r.to - r.from) * (1 - --r.remaining / r.total);
          if (r.remaining <= 0) this.ramp = null;
        } else if (this.smoothSpeed > 0) this.speed += (c.targetSpeed - this.speed) / this.smoothSpeed--;
        else this.speed = c.targetSpeed;
        this.normalize();
        if (Math.abs(this.speed) > 0.0001 && !this.ended) {
          const amp = Math.min(1, Math.pow(Math.abs(this.speed), 0.35));
          outL[i] = cubicSample(this.left, this.position * this.sourceRate) * amp;
          outR[i] = cubicSample(this.right, this.position * this.sourceRate) * amp;
        }
      }
      if (this.smoothRemaining > 0) {
        const blend = 1 - this.smoothRemaining-- / Math.round(this.outputRate * 0.005);
        outL[i] = this.lastLeft + (outL[i] - this.lastLeft) * blend;
        outR[i] = this.lastRight + (outR[i] - this.lastRight) * blend;
      }
      this.lastLeft = outL[i]; this.lastRight = outR[i];
      const delta = this.ended ? 0 : this.speed / this.outputRate;
      this.position += delta;
      this.advance += delta;
      this.normalize();
    }
  }
}
