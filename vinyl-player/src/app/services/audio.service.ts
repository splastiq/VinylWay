import { Injectable, computed, signal } from '@angular/core';
import { createDemoTrackBuffer } from '../demo-track';

const RPM = 33.3333333333;
const REVOLUTION_SECONDS = 60 / RPM;
const MAX_SCRATCH_SPEED = 6;
const MIN_DRAG_RADIUS = 36;
const PITCH_RANGE_PERCENT = 16;
const SEEK_SMOOTHING_SAMPLES = 48;

function clamp(v: number, min: number, max: number) {
  return Math.min(max, Math.max(min, v));
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

function normalizeAngleDelta(delta: number): number {
  let a = delta;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function cubicSample(channel: Float32Array, position: number): number {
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

interface InternalState {
  audioContext: AudioContext | null;
  processor: ScriptProcessorNode | null;
  masterGain: GainNode | null;
  buffer: AudioBuffer | null;
  playhead: number;
  targetSpeed: number;
  renderSpeed: number;
  isPlaying: boolean;
  isDragging: boolean;
  shouldResumeAfterDrag: boolean;
  activePointerId: number | null;
  lastDragAngle: number;
  lastDragTime: number;
  dragVelocity: number;
  pitchPercent: number;
  pitchPointerId: number | null;
  visualRotation: number;
  lastVisualPlayhead: number;
  seekSmoothingSamples: number;
  lastOutputLeft: number;
  lastOutputRight: number;
  demoBuffer: AudioBuffer | null;
  rafId: number;
}

@Injectable({ providedIn: 'root' })
export class AudioService {
  // ── Internal mutable state for the audio processor ──────────────────────
  private readonly _s: InternalState = {
    audioContext: null,
    processor: null,
    masterGain: null,
    buffer: null,
    playhead: 0,
    targetSpeed: 0,
    renderSpeed: 0,
    isPlaying: false,
    isDragging: false,
    shouldResumeAfterDrag: false,
    activePointerId: null,
    lastDragAngle: 0,
    lastDragTime: 0,
    dragVelocity: 0,
    pitchPercent: 0,
    pitchPointerId: null,
    visualRotation: 0,
    lastVisualPlayhead: 0,
    seekSmoothingSamples: 0,
    lastOutputLeft: 0,
    lastOutputRight: 0,
    demoBuffer: null,
    rafId: 0,
  };

  // ── Public reactive signals ──────────────────────────────────────────────
  private readonly _buffer = signal<AudioBuffer | null>(null);
  private readonly _isPlaying = signal(false);
  private readonly _isDragging = signal(false);
  private readonly _pitchPercent = signal(0);
  private readonly _trackName = signal('Трек не загружен');
  private readonly _trackStatus = signal('Ожидание файла');
  private readonly _playhead = signal(0);
  private readonly _visualRotation = signal(0);

  readonly buffer = this._buffer.asReadonly();
  readonly isPlaying = this._isPlaying.asReadonly();
  readonly isDragging = this._isDragging.asReadonly();
  readonly pitchPercent = this._pitchPercent.asReadonly();
  readonly trackName = this._trackName.asReadonly();
  readonly trackStatus = this._trackStatus.asReadonly();
  readonly playhead = this._playhead.asReadonly();
  readonly visualRotation = this._visualRotation.asReadonly();

  readonly duration = computed(() => this._buffer()?.duration ?? 0);
  readonly progress = computed(() => {
    const dur = this.duration();
    return dur > 0 ? (this._playhead() / dur) * 100 : 0;
  });
  readonly currentTimeText = computed(() => formatTime(this._playhead()));
  readonly durationText = computed(() => formatTime(this.duration()));
  readonly pitchText = computed(() => {
    const p = this._pitchPercent();
    return `${p >= 0 ? '+' : ''}${p.toFixed(1)}%`;
  });
  readonly pitchThumbTop = computed(
    () =>
      ((this._pitchPercent() + PITCH_RANGE_PERCENT) / (PITCH_RANGE_PERCENT * 2)) * 100,
  );
  readonly pitchAriaValue = computed(() => this._pitchPercent().toFixed(1));
  readonly pitchAriaText = computed(() => {
    const p = this._pitchPercent();
    return `${p >= 0 ? '+' : ''}${p.toFixed(1)} percent`;
  });

  constructor() {
    this._startAnimationLoop();
    // iOS unlock fallback: first touch anywhere creates the AudioContext synchronously
    document.addEventListener(
      'touchstart',
      () => this.unlockAudioSync(),
      { once: true, passive: true },
    );
  }

  // ── Animation loop ───────────────────────────────────────────────────────
  private _startAnimationLoop(): void {
    const loop = () => {
      const s = this._s;

      if (s.isDragging) {
        const idle = (performance.now() - s.lastDragTime) / 1000;
        if (idle > 0.045) {
          s.dragVelocity *= 0.72;
          if (Math.abs(s.dragVelocity) < 0.015) s.dragVelocity = 0;
          s.targetSpeed = s.dragVelocity;
        }
      }

      const ph = clamp(s.playhead, 0, s.buffer?.duration ?? 0);
      const delta = ph - s.lastVisualPlayhead;
      s.visualRotation += (delta / REVOLUTION_SECONDS) * 360;
      s.lastVisualPlayhead = ph;

      this._playhead.set(ph);
      this._visualRotation.set(s.visualRotation);
      this._isDragging.set(s.isDragging);

      s.rafId = requestAnimationFrame(loop);
    };
    this._s.rafId = requestAnimationFrame(loop);
  }

  // ── Audio graph ──────────────────────────────────────────────────────────

  /**
   * Synchronous — must be called directly inside a user-gesture handler
   * (before any `await`) so iOS Safari allows audio playback.
   */
  unlockAudioSync(): void {
    if (!this._s.audioContext) this._createAudioGraph();
    // Intentionally not awaited — iOS only needs the call to happen
    // synchronously within the gesture; the Promise resolves on its own.
    if (this._s.audioContext!.state === 'suspended') {
      this._s.audioContext!.resume().catch(() => {});
    }
  }

  private _createAudioGraph(): void {
    const w = window as unknown as Record<string, unknown>;
    const AudioContextClass =
      (w['AudioContext'] as typeof AudioContext | undefined) ??
      (w['webkitAudioContext'] as typeof AudioContext | undefined);
    if (!AudioContextClass) throw new Error('Web Audio API недоступен в этом браузере.');

    const ctx = new AudioContextClass({ latencyHint: 'interactive' });
    const processor = ctx.createScriptProcessor(1024, 0, 2);
    const masterGain = ctx.createGain();
    const s = this._s;

    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      const outL = event.outputBuffer.getChannelData(0);
      const outR = event.outputBuffer.getChannelData(1);
      outL.fill(0);
      outR.fill(0);

      const buf = s.buffer;
      if (!buf) { s.renderSpeed = 0; return; }

      const duration = buf.duration;
      const srcRate = buf.sampleRate;
      const chL = buf.getChannelData(0);
      const chR = buf.numberOfChannels > 1 ? buf.getChannelData(1) : chL;
      let ph = s.playhead;
      let speed = s.renderSpeed;
      const step = (s.targetSpeed - speed) / outL.length;

      for (let i = 0; i < outL.length; i++) {
        speed += step;
        if ((ph <= 0 && speed < 0) || (ph >= duration && speed > 0)) speed = 0;

        if (Math.abs(speed) <= 0.0001 || ph < 0 || ph > duration) {
          outL[i] = outR[i] = 0;
          s.lastOutputLeft = s.lastOutputRight = 0;
          continue;
        }

        const pos = ph * srcRate;
        const amp = Math.min(1, Math.pow(Math.abs(speed), 0.35));
        let fl = cubicSample(chL, pos) * amp;
        let fr = cubicSample(chR, pos) * amp;

        if (s.seekSmoothingSamples > 0) {
          const blend = 1 - s.seekSmoothingSamples / SEEK_SMOOTHING_SAMPLES;
          fl = s.lastOutputLeft + (fl - s.lastOutputLeft) * blend;
          fr = s.lastOutputRight + (fr - s.lastOutputRight) * blend;
          s.seekSmoothingSamples--;
        }

        outL[i] = fl;
        outR[i] = fr;
        s.lastOutputLeft = fl;
        s.lastOutputRight = fr;

        ph = clamp(ph + speed / ctx.sampleRate, 0, duration);
      }

      if (ph >= duration && s.targetSpeed > 0.001 && !s.isDragging) {
        s.isPlaying = false;
        s.targetSpeed = 0;
        speed = 0;
        this._isPlaying.set(false);
        this._trackStatus.set('Трек завершен');
      }

      s.playhead = ph;
      s.renderSpeed = speed;
    };

    processor.connect(masterGain);
    masterGain.connect(ctx.destination);

    s.audioContext = ctx;
    s.processor = processor;
    s.masterGain = masterGain;
  }

  async ensureAudioGraph(): Promise<void> {
    if (!this._s.audioContext) this._createAudioGraph();
    if (this._s.audioContext!.state === 'suspended') {
      await this._s.audioContext!.resume();
    }
  }

  // ── Track loading ────────────────────────────────────────────────────────
  private _applyBuffer(buffer: AudioBuffer, name: string, status: string): void {
    const s = this._s;
    s.buffer = buffer;
    s.playhead = 0;
    s.targetSpeed = 0;
    s.renderSpeed = 0;
    s.isPlaying = false;
    s.isDragging = false;
    s.dragVelocity = 0;
    s.visualRotation = 0;
    s.lastVisualPlayhead = 0;
    s.seekSmoothingSamples = 0;
    s.lastOutputLeft = 0;
    s.lastOutputRight = 0;

    this._buffer.set(buffer);
    this._isPlaying.set(false);
    this._isDragging.set(false);
    this._playhead.set(0);
    this._visualRotation.set(0);
    this._trackName.set(name);
    this._trackStatus.set(status);
  }

  async loadTrack(file: File): Promise<void> {
    this._trackName.set('Загрузка...');
    this._trackStatus.set('Декодирование аудио');
    try {
      await this.ensureAudioGraph();
      const bytes = await file.arrayBuffer();
      const decoded = await this._s.audioContext!.decodeAudioData(bytes.slice(0));
      this._applyBuffer(decoded, file.name, 'Трек загружен, готов к воспроизведению');
    } catch (err) {
      console.error(err);
      this._s.buffer = null;
      this._s.isPlaying = false;
      this._s.targetSpeed = 0;
      this._s.renderSpeed = 0;
      this._buffer.set(null);
      this._isPlaying.set(false);
      this._trackName.set('Ошибка загрузки');
      this._trackStatus.set('Не удалось декодировать этот файл');
    }
  }

  async loadDemoTrack(): Promise<void> {
    this._trackName.set('Загрузка демо...');
    this._trackStatus.set('Загрузка scratch_tool.mp3');
    try {
      await this.ensureAudioGraph();
      const ctx = this._s.audioContext!;

      if (this._s.demoBuffer) {
        this._applyBuffer(this._s.demoBuffer, 'scratch_tool.mp3', 'Демо-трек готов');
        return;
      }

      let decoded: AudioBuffer;
      try {
        const response = await fetch('scratch_tool.mp3');
        const bytes = await response.arrayBuffer();
        decoded = await ctx.decodeAudioData(bytes);
      } catch {
        decoded = createDemoTrackBuffer(ctx, null);
      }

      this._s.demoBuffer = decoded;
      this._applyBuffer(decoded, 'scratch_tool.mp3', 'Демо-трек готов');
    } catch (err) {
      console.error(err);
      this._trackName.set('Ошибка демо');
      this._trackStatus.set('Не удалось загрузить демо-трек');
    }
  }

  // ── Playback controls ────────────────────────────────────────────────────
  private _baseSpeed(): number {
    return 1 + this._s.pitchPercent / 100;
  }

  private _scheduleSmoothing(): void {
    this._s.seekSmoothingSamples = SEEK_SMOOTHING_SAMPLES;
  }

  async togglePlayback(): Promise<void> {
    const s = this._s;
    if (!s.buffer) return;

    await this.ensureAudioGraph();

    if (!s.isPlaying && s.playhead >= (s.buffer?.duration ?? 0)) {
      s.playhead = 0;
      s.lastVisualPlayhead = 0;
      this._scheduleSmoothing();
    }

    s.isPlaying = !s.isPlaying;
    if (!s.isDragging) s.targetSpeed = s.isPlaying ? this._baseSpeed() : 0;

    this._isPlaying.set(s.isPlaying);
    this._trackStatus.set(s.isPlaying ? 'Воспроизведение' : 'Пауза');
  }

  rewindToStart(): void {
    const s = this._s;
    if (!s.buffer) return;
    s.playhead = 0;
    s.renderSpeed = 0;
    s.visualRotation = 0;
    s.lastVisualPlayhead = 0;
    s.targetSpeed = s.isPlaying && !s.isDragging ? this._baseSpeed() : 0;
    this._scheduleSmoothing();
    this._playhead.set(0);
    this._visualRotation.set(0);
    this._trackStatus.set(s.isPlaying ? 'Воспроизведение с начала' : 'Головка в начале');
  }

  // ── Pitch ────────────────────────────────────────────────────────────────
  setPitchPercent(value: number): void {
    const s = this._s;
    s.pitchPercent = clamp(value, -PITCH_RANGE_PERCENT, PITCH_RANGE_PERCENT);
    if (s.isPlaying && !s.isDragging) s.targetSpeed = this._baseSpeed();
    this._pitchPercent.set(s.pitchPercent);
  }

  beginPitchDrag(pointerId: number, clientY: number, trackEl: HTMLElement): void {
    this._s.pitchPointerId = pointerId;
    this._updatePitchFromPointer(clientY, trackEl);
  }

  updatePitchDrag(pointerId: number, clientY: number, trackEl: HTMLElement): void {
    if (pointerId !== this._s.pitchPointerId) return;
    this._updatePitchFromPointer(clientY, trackEl);
  }

  endPitchDrag(pointerId: number): void {
    if (pointerId !== this._s.pitchPointerId) return;
    this._s.pitchPointerId = null;
  }

  private _updatePitchFromPointer(clientY: number, trackEl: HTMLElement): void {
    const rect = trackEl.getBoundingClientRect();
    const ratio = clamp((clientY - rect.top) / rect.height, 0, 1);
    this.setPitchPercent(ratio * PITCH_RANGE_PERCENT * 2 - PITCH_RANGE_PERCENT);
  }

  // ── Vinyl drag / scratch ─────────────────────────────────────────────────
  beginDrag(pointerId: number, angle: number, radius: number): boolean {
    const s = this._s;
    if (!s.buffer || radius < MIN_DRAG_RADIUS) return false;

    s.isDragging = true;
    s.shouldResumeAfterDrag = s.isPlaying;
    s.activePointerId = pointerId;
    s.lastDragAngle = angle;
    s.lastDragTime = performance.now();
    s.dragVelocity = 0;
    s.targetSpeed = 0;

    this._isDragging.set(true);
    this._trackStatus.set('Ручное управление пластинкой');
    return true;
  }

  updateDrag(pointerId: number, angle: number, radius: number): void {
    const s = this._s;
    if (!s.isDragging || pointerId !== s.activePointerId) return;
    if (radius < MIN_DRAG_RADIUS) { s.targetSpeed = 0; return; }

    const now = performance.now();
    const elapsed = Math.max((now - s.lastDragTime) / 1000, 0.008);
    const deltaClockwise = normalizeAngleDelta(angle - s.lastDragAngle);
    const deltaSeconds = (deltaClockwise / (Math.PI * 2)) * REVOLUTION_SECONDS;

    s.playhead = clamp(s.playhead + deltaSeconds, 0, s.buffer?.duration ?? 0);
    this._scheduleSmoothing();

    const instant = clamp(deltaSeconds / elapsed, -MAX_SCRATCH_SPEED, MAX_SCRATCH_SPEED);
    s.dragVelocity = s.dragVelocity * 0.54 + instant * 0.46;
    s.targetSpeed = s.dragVelocity;
    s.lastDragAngle = angle;
    s.lastDragTime = now;

    const label =
      Math.abs(s.dragVelocity) < 0.12
        ? 'Пластинка удерживается'
        : s.dragVelocity > 0
          ? 'Скраб вперед'
          : 'Скраб назад';
    this._trackStatus.set(label);
  }

  getDebugInfo(): string {
    const ctx = this._s.audioContext;
    const lines = [
      `AudioContext: ${ctx ? ctx.state : 'null'}`,
      `sampleRate: ${ctx?.sampleRate ?? '—'}`,
      `buffer: ${this._s.buffer ? `${this._s.buffer.duration.toFixed(1)}s` : 'null'}`,
      `isPlaying: ${this._s.isPlaying}`,
      `targetSpeed: ${this._s.targetSpeed.toFixed(3)}`,
      `renderSpeed: ${this._s.renderSpeed.toFixed(3)}`,
      `playhead: ${this._s.playhead.toFixed(2)}`,
    ];
    return lines.join('\n');
  }

  endDrag(pointerId: number): void {
    const s = this._s;
    if (!s.isDragging || pointerId !== s.activePointerId) return;
    s.isDragging = false;
    s.activePointerId = null;
    s.dragVelocity = 0;
    s.targetSpeed = s.shouldResumeAfterDrag ? this._baseSpeed() : 0;
    s.isPlaying = s.shouldResumeAfterDrag;
    this._isDragging.set(false);
    this._isPlaying.set(s.isPlaying);
    this._trackStatus.set(s.isPlaying ? 'Воспроизведение' : 'Пауза');
  }
}
