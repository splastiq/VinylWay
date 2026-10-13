import { Injectable, OnDestroy, computed, inject, signal } from '@angular/core';
import { TrackStorageService } from './track-storage.service';
import { clamp, normalizeAngleDelta } from '../utils/math.utils';
import { formatTime } from '../utils/format.utils';
import {
  REVOLUTION_SECONDS,
  MAX_SCRATCH_SPEED,
  MIN_DRAG_RADIUS,
  PITCH_RANGE_PERCENT,
  SEEK_SMOOTHING_SAMPLES,
  InternalState,
} from './audio.constants';
import { cubicSample } from './audio.helpers';

export { PITCH_RANGE_PERCENT } from './audio.constants';

@Injectable({ providedIn: 'root' })
export class AudioService implements OnDestroy {
  private readonly trackStorage = inject(TrackStorageService);
  private loadVersion = 0;
  private decoder: OfflineAudioContext | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly firstTouch = () => this.unlockAudioSync();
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
  private readonly _trackId = signal<string | null>(null);
  private readonly _trackStatus = signal('Ожидание файла');
  private readonly _playhead = signal(0);
  private readonly _visualRotation = signal(0);

  readonly buffer = this._buffer.asReadonly();
  readonly isPlaying = this._isPlaying.asReadonly();
  readonly isDragging = this._isDragging.asReadonly();
  readonly pitchPercent = this._pitchPercent.asReadonly();
  readonly trackName = this._trackName.asReadonly();
  readonly trackId = this._trackId.asReadonly();
  readonly trackStatus = this._trackStatus.asReadonly();
  readonly playhead = this._playhead.asReadonly();
  readonly visualRotation = this._visualRotation.asReadonly();
  readonly isLooping = signal(false);
  readonly isReversed = signal(false);
  readonly audioReady = signal(false);
  readonly isMuted = signal(false);

  setMuted(muted: boolean): void {
    this.isMuted.set(muted);
    const { audioContext, masterGain } = this._s;
    if (!audioContext || !masterGain) return;
    const now = audioContext.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setTargetAtTime(muted ? 0 : 1, now, 0.003);
  }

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
    () => ((this._pitchPercent() + PITCH_RANGE_PERCENT) / (PITCH_RANGE_PERCENT * 2)) * 100,
  );
  readonly pitchAriaValue = computed(() => this._pitchPercent().toFixed(1));
  readonly pitchAriaText = computed(() => {
    const p = this._pitchPercent();
    return `${p >= 0 ? '+' : ''}${p.toFixed(1)} percent`;
  });

  constructor() {
    // iOS unlock fallback: first touch anywhere creates the AudioContext synchronously
    document.addEventListener('touchstart', this.firstTouch, { once: true });
    void this.restoreTrack();
  }

  private async restoreTrack(): Promise<void> {
    const file = await this.trackStorage.read();
    if (this.loadVersion !== 0) return;
    if (file) {
      await this.loadTrack(file);
      if (this._buffer() || Number(this.loadVersion) !== 1) return;
    }
    await this.loadDemoTrack();
  }

  // ── Animation loop ───────────────────────────────────────────────────────
  private _startAnimationLoop(): void {
    if (this._s.rafId) return;
    const loop = () => {
      const s = this._s;
      s.rafId = 0;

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

      if (s.isPlaying || s.isDragging || Math.abs(s.renderSpeed) > 0.0001) {
        s.rafId = requestAnimationFrame(loop);
      }
    };
    this._s.rafId = requestAnimationFrame(loop);
  }

  private scheduleIdleSuspend(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    this.idleTimer = null;
    if (this._s.isPlaying || this._s.isDragging) return;

    // Allow the speed ramp and the initial iOS unlock to finish before sleeping.
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      const s = this._s;
      if (s.isPlaying || s.isDragging) return;
      s.renderSpeed = 0;
      if (s.audioContext?.state === 'running') {
        void s.audioContext.suspend().catch(() => {});
      }
    }, 300);
  }

  ngOnDestroy(): void {
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    cancelAnimationFrame(this._s.rafId);
    document.removeEventListener('touchstart', this.firstTouch);
    if (this._s.audioContext) {
      this._s.audioContext.onstatechange = null;
      void this._s.audioContext.close().catch(() => {});
    }
  }

  // ── Audio graph ──────────────────────────────────────────────────────────

  /**
   * Synchronous — must be called directly inside a user-gesture handler
   * (before any `await`) so iOS Safari allows audio playback.
   */
  unlockAudioSync(): void {
    if (!this._s.audioContext) this._createAudioGraph();
    const context = this._s.audioContext!;
    this.audioReady.set(context.state === 'running');
    if (context.state !== 'running' && context.state !== 'closed') {
      // Start a silent source inside the gesture, including when the context
      // was created earlier for automatic track decoding on iOS.
      const source = context.createBufferSource();
      source.buffer = context.createBuffer(1, 1, context.sampleRate);
      source.connect(context.destination);
      source.onended = () => source.disconnect();
      source.start();
      void context.resume().catch(() => {
        this._trackStatus.set('Коснитесь пластинки ещё раз для запуска аудио');
      });
    }
    this.scheduleIdleSuspend();
  }

  private _createAudioGraph(): void {
    const w = window as unknown as Record<string, unknown>;
    const AudioContextClass =
      (w['AudioContext'] as typeof AudioContext | undefined) ??
      (w['webkitAudioContext'] as typeof AudioContext | undefined);
    if (!AudioContextClass) throw new Error('Web Audio API недоступен в этом браузере.');

    // Old iOS (webkitAudioContext) ignores or rejects constructor options
    let ctx: AudioContext;
    try {
      ctx = new AudioContextClass({ latencyHint: 'interactive' });
    } catch {
      ctx = new AudioContextClass();
    }
    const processor = ctx.createScriptProcessor(1024, 1, 2);
    const masterGain = ctx.createGain();
    masterGain.gain.value = this.isMuted() ? 0 : 1;
    const s = this._s;

    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      const outL = event.outputBuffer.getChannelData(0);
      const outR = event.outputBuffer.getChannelData(1);
      outL.fill(0);
      outR.fill(0);

      const buf = s.buffer;
      if (!buf) {
        s.renderSpeed = 0;
        return;
      }

      const duration = buf.duration;
      const srcRate = buf.sampleRate;
      const chL = buf.getChannelData(0);
      const chR = buf.numberOfChannels > 1 ? buf.getChannelData(1) : chL;
      let ph = s.playhead;
      let speed = s.renderSpeed;
      const step = (s.targetSpeed - speed) / outL.length;

      for (let i = 0; i < outL.length; i++) {
        speed += step;
        if ((ph <= 0 && speed < 0) || (ph >= duration && speed > 0)) {
          if (this.isLooping() && s.isPlaying && !s.isDragging) {
            const offset = speed < 0 ? duration : -duration;
            ph += offset;
            s.lastVisualPlayhead += offset;
          } else {
            speed = 0;
          }
        }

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

      const reachedBoundary =
        (ph >= duration && s.targetSpeed > 0.001) || (ph <= 0 && s.targetSpeed < -0.001);
      if (reachedBoundary && !this.isLooping() && !s.isDragging) {
        s.isPlaying = false;
        s.targetSpeed = 0;
        speed = 0;
        this._isPlaying.set(false);
        this._trackStatus.set('Трек завершен');
        this.scheduleIdleSuspend();
      }

      s.playhead = ph;
      s.renderSpeed = speed;
    };

    // iOS sometimes silences ScriptProcessorNode with 0 input channels.
    // A silent oscillator keeps the audio graph active.
    const pump = ctx.createOscillator();
    const pumpGain = ctx.createGain();
    pumpGain.gain.value = 0;
    pump.connect(pumpGain);
    pumpGain.connect(processor);
    pump.start();

    processor.connect(masterGain);
    masterGain.connect(ctx.destination);

    s.audioContext = ctx;
    ctx.onstatechange = () => {
      this.audioReady.set(ctx.state === 'running');
      // A new gesture can arrive while the previous suspend promise is pending.
      if (ctx.state === 'suspended' && (s.isPlaying || s.isDragging)) {
        void ctx.resume().catch(() => {});
      } else if (ctx.state === 'running') {
        this.scheduleIdleSuspend();
      }
    };
    this.audioReady.set(ctx.state === 'running');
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
  private decodeTrack(bytes: ArrayBuffer): Promise<AudioBuffer> {
    // Offline decoding does not open the audio output before the first gesture.
    this.decoder ??= new OfflineAudioContext(2, 1, 44100);
    return this.decoder.decodeAudioData(bytes);
  }

  private _applyBuffer(buffer: AudioBuffer, name: string, status: string, trackId: string): void {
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
    this._trackId.set(trackId);
    this._trackStatus.set(status);
    this.scheduleIdleSuspend();
  }

  async loadTrack(file: File): Promise<void> {
    const version = ++this.loadVersion;
    this._trackName.set('Загрузка...');
    this._trackStatus.set('Декодирование аудио');
    try {
      const bytes = await file.arrayBuffer();
      const decoded = await this.decodeTrack(bytes);
      if (version !== this.loadVersion) return;
      this._applyBuffer(
        decoded,
        file.name,
        'Трек загружен, готов к воспроизведению',
        `file:${file.name}:${file.size}:${file.lastModified}`,
      );
      this.trackStorage.save(file);
    } catch (err) {
      if (version !== this.loadVersion) return;
      console.error(err);
      this._s.buffer = null;
      this._s.isPlaying = false;
      this._s.targetSpeed = 0;
      this._s.renderSpeed = 0;
      this._buffer.set(null);
      this._isPlaying.set(false);
      this._trackId.set(null);
      this._trackName.set('Ошибка загрузки');
      this._trackStatus.set('Не удалось декодировать этот файл');
      this.scheduleIdleSuspend();
    }
  }

  async loadDemoTrack(): Promise<void> {
    const version = ++this.loadVersion;
    this._trackName.set('Загрузка демо...');
    this._trackStatus.set('Загрузка scratch_tool.mp3');
    try {
      if (this._s.demoBuffer) {
        this._applyBuffer(
          this._s.demoBuffer,
          'scratch_tool.mp3',
          'Демо-трек готов',
          'demo:scratch_tool.mp3',
        );
        this.trackStorage.save(null);
        return;
      }

      const response = await fetch('scratch_tool.mp3');
      if (!response.ok) throw new Error('Не удалось загрузить дефолтовый трек');
      const bytes = await response.arrayBuffer();
      const decoded = await this.decodeTrack(bytes);
      if (version !== this.loadVersion) return;

      this._s.demoBuffer = decoded;
      this._applyBuffer(decoded, 'scratch_tool.mp3', 'Демо-трек готов', 'demo:scratch_tool.mp3');
      this.trackStorage.save(null);
    } catch (err) {
      if (version !== this.loadVersion) return;
      console.error(err);
      this._trackName.set('Ошибка демо');
      this._trackStatus.set('Не удалось загрузить демо-трек');
    }
  }

  // ── Playback controls ────────────────────────────────────────────────────
  private _baseSpeed(): number {
    return (1 + this._s.pitchPercent / 100) * (this.isReversed() ? -1 : 1);
  }

  toggleLoop(): void {
    this.isLooping.update((value) => !value);
  }

  toggleReverse(): void {
    this.isReversed.update((value) => !value);
    const s = this._s;
    if (s.isPlaying && !s.isDragging) {
      this.preparePlaybackPosition();
      s.targetSpeed = this._baseSpeed();
    }
  }

  private preparePlaybackPosition(): void {
    const s = this._s;
    const duration = s.buffer?.duration ?? 0;
    if ((!this.isReversed() && s.playhead >= duration) || (this.isReversed() && s.playhead <= 0)) {
      s.playhead = this.isReversed() ? Math.max(0, duration - 1 / s.buffer!.sampleRate) : 0;
      s.lastVisualPlayhead = s.playhead;
      this._playhead.set(s.playhead);
      this._scheduleSmoothing();
    }
  }

  private _scheduleSmoothing(): void {
    this._s.seekSmoothingSamples = SEEK_SMOOTHING_SAMPLES;
  }

  async togglePlayback(): Promise<void> {
    const s = this._s;
    if (!s.buffer) return;

    await this.ensureAudioGraph();

    if (!s.isPlaying) this.preparePlaybackPosition();

    s.isPlaying = !s.isPlaying;
    if (!s.isDragging) s.targetSpeed = s.isPlaying ? this._baseSpeed() : 0;

    this._isPlaying.set(s.isPlaying);
    this._trackStatus.set(s.isPlaying ? 'Воспроизведение' : 'Пауза');
    this._startAnimationLoop();
    this.scheduleIdleSuspend();
  }

  seekTo(time: number): void {
    const s = this._s;
    if (!s.buffer) return;
    s.playhead = clamp(time, 0, s.buffer.duration);
    s.lastVisualPlayhead = s.playhead;
    this._scheduleSmoothing();
    this._playhead.set(s.playhead);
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

  beginPitchDrag(
    pointerId: number,
    clientPos: number,
    trackEl: HTMLElement,
    horizontal = false,
  ): void {
    this._s.pitchPointerId = pointerId;
    this._updatePitchFromPointer(clientPos, trackEl, horizontal);
  }

  updatePitchDrag(
    pointerId: number,
    clientPos: number,
    trackEl: HTMLElement,
    horizontal = false,
  ): void {
    if (pointerId !== this._s.pitchPointerId) return;
    this._updatePitchFromPointer(clientPos, trackEl, horizontal);
  }

  endPitchDrag(pointerId: number): void {
    if (pointerId !== this._s.pitchPointerId) return;
    this._s.pitchPointerId = null;
  }

  private _updatePitchFromPointer(
    clientPos: number,
    trackEl: HTMLElement,
    horizontal = false,
  ): void {
    const rect = trackEl.getBoundingClientRect();
    const ratio = horizontal
      ? clamp((clientPos - rect.left) / rect.width, 0, 1)
      : clamp((clientPos - rect.top) / rect.height, 0, 1);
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
    this._startAnimationLoop();
    this.scheduleIdleSuspend();
    return true;
  }

  updateDrag(pointerId: number, angle: number, radius: number): void {
    const s = this._s;
    if (!s.isDragging || pointerId !== s.activePointerId) return;
    if (radius < MIN_DRAG_RADIUS) {
      s.targetSpeed = 0;
      return;
    }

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
    this.scheduleIdleSuspend();
  }
}
