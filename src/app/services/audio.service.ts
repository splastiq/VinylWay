import { Injectable, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import { PreferencesService } from './preferences.service';
import { createLoopRegion, wrapLoopPosition, LoopRegion } from './loop.helpers';
import { TrackStorageService } from './track-storage.service';
import { clamp, normalizeAngleDelta } from '../utils/math.utils';
import { formatTime } from '../utils/format.utils';
import {
  REVOLUTION_SECONDS,
  MAX_SCRATCH_SPEED,
  MIN_DRAG_RADIUS,
  SEEK_SMOOTHING_SAMPLES,
  InternalState,
} from './audio.constants';
import { cubicSample } from './audio.helpers';
import { extractTrackMetadata } from './artwork.helpers';
import type { TransportControl } from '../../audio/vinyl-renderer';
import { BackgroundAudio } from './background-audio';

/**
 * Per-frame transport snapshot delivered to frame sinks. The object is reused
 * between frames to avoid allocations; read it synchronously, never store it.
 */
export interface AudioFrame {
  /** requestAnimationFrame timestamp of this frame. */
  time: number;
  playhead: number;
  duration: number;
  /** Disc rotation in degrees, wrapped to [0, 360). */
  rotation: number;
  isDragging: boolean;
}

export type AudioFrameSink = (frame: AudioFrame) => void;

/** The `playhead` signal only feeds text and CUE UI, so 8 Hz is plenty. */
const PLAYHEAD_SIGNAL_INTERVAL_MS = 125;

@Injectable({ providedIn: 'root' })
export class AudioService implements OnDestroy {
  private readonly background = new BackgroundAudio({
    play: () => { if (!this._s.isPlaying) this.togglePlayback(); },
    pause: () => { if (this._s.isPlaying) this.togglePlayback(); },
    seek: time => this.seekTo(time),
  });
  private readonly onVisibility = () => {
    if (document.hidden) {
      if (this._s.activePointerId !== null) this.endDrag(this._s.activePointerId);
      this.setMuted(false);
    } else this.requestFrame();
    this.syncWorklet();
  };
  private worklet: AudioWorkletNode | null = null;
  private workletBuffer: AudioBuffer | null = null;
  private workletGeneration = 0;
  private workletRevision = 0;
  private workletControl = '';
  private workletSeek = true;
  readonly audioEngine = signal<'loading' | 'worklet' | 'legacy'>('loading');
  readonly keyLockNotice = signal('');
  readonly audioUnderruns = signal(0);
  private readonly trackStorage = inject(TrackStorageService);
  private readonly preferences = inject(PreferencesService);
  readonly pitchRange = this.preferences.pitchRange.asReadonly();
  private loadVersion = 0;
  private decoder: OfflineAudioContext | null = null;
  private motorRamp: { from: number; to: number; total: number; remaining: number } | null = null;

  private advanceMotorRamp(): number {
    const ramp = this.motorRamp!;
    ramp.remaining -= 1;
    const speed = ramp.from + (ramp.to - ramp.from) * (1 - ramp.remaining / ramp.total);
    if (ramp.remaining === 0) this.motorRamp = null;
    return speed;
  }
  private demoArtwork: Blob | null = null;
  private demoDisplayName: string | null = null;
  private demoTitle: string | null = null;
  private demoArtist: string | null = null;
  private demoMetadataReady = false;
  readonly trackLoading = signal(true);
  readonly metadataLoading = signal(true);
  readonly waveformLoading = signal(false);
  readonly artworkLoading = signal(false);
  readonly trackReady = computed(() => !!this.buffer() && !this.trackLoading() &&
    !this.metadataLoading() && !this.waveformLoading() && !this.artworkLoading());
  private destroyed = false;
  readonly artworkUrl = signal<string | null>(null);

  private setArtwork(artwork: Blob | null): void {
    const previous = this.artworkUrl();
    this.artworkUrl.set(artwork ? URL.createObjectURL(artwork) : null);
    this.artworkLoading.set(!!artwork);
    if (previous) URL.revokeObjectURL(previous);
  }

  private async loadMetadata(file: Blob, version: number, demo = false): Promise<void> {
    try {
      const { artwork, displayName, title, artist } = await extractTrackMetadata(file);
      if (this.destroyed) return;
      if (demo) {
        this.demoArtwork = artwork;
        this.demoDisplayName = displayName;
        this.demoTitle = title;
        this.demoArtist = artist;
        this.demoMetadataReady = true;
      }
      if (version === this.loadVersion) {
        this.setArtwork(artwork);
        if (displayName) this._trackName.set(displayName);
        this._trackTitle.set(title);
        this._trackArtist.set(artist);
      }
    } catch (error) {
      console.warn('[metadata] unavailable', error);
    } finally {
      if (version === this.loadVersion) this.metadataLoading.set(false);
    }
  }

  finishArtwork(url: string): void {
    if (this.artworkUrl() === url) this.artworkLoading.set(false);
  }

  finishWaveformPreparation(buffer: AudioBuffer): void {
    if (this._s.buffer === buffer) this.waveformLoading.set(false);
  }

  private beginTrackLoad(): void {
    this.trackLoading.set(true);
    this.metadataLoading.set(true);
    this.waveformLoading.set(false);
    this.setArtwork(null);
    this.clearRegionLoop();
    this.motorRamp = null;
    this._s.buffer = null;
    this._s.isPlaying = false;
    this._s.isDragging = false;
    this._s.targetSpeed = this._s.renderSpeed = 0;
    this._buffer.set(null);
    this._isPlaying.set(false);
    this._isDragging.set(false);
    this._trackId.set(null);
    this.requestFrame();
  }

  discardArtwork(url: string): void {
    if (this.artworkUrl() === url) this.setArtwork(null);
  }
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly firstTouch = () => this.unlockAudioSync();
  private readonly finishAudioGesture = () => {
    if (this._s.isPlaying || this._s.isDragging) this.background.unlock();
    const context = this._s.audioContext;
    if (context && context.state !== 'running' && context.state !== 'closed') {
      this.unlockAudioSync();
    }
  };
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
  private readonly _trackName = signal('No track loaded');
  private readonly _trackTitle = signal<string | null>(null);
  private readonly _trackArtist = signal<string | null>(null);
  private readonly _trackId = signal<string | null>(null);
  private readonly _trackStatus = signal('Waiting for a track');
  /** Throttled (~8 Hz while animating); use `currentPlayhead()` for exact reads. */
  private readonly _playhead = signal(0);
  private readonly frameSinks = new Set<AudioFrameSink>();
  private readonly frame: AudioFrame = {
    time: 0,
    playhead: 0,
    duration: 0,
    rotation: 0,
    isDragging: false,
  };
  private lastPlayheadSignalAt = -Infinity;

  readonly buffer = this._buffer.asReadonly();
  readonly isPlaying = this._isPlaying.asReadonly();
  readonly isDragging = this._isDragging.asReadonly();
  readonly pitchPercent = this._pitchPercent.asReadonly();
  readonly trackName = this._trackName.asReadonly();
  readonly trackTitle = computed(() => this._trackTitle() || this._trackName());
  readonly trackArtist = this._trackArtist.asReadonly();
  readonly trackId = this._trackId.asReadonly();
  readonly trackStatus = this._trackStatus.asReadonly();
  readonly playhead = this._playhead.asReadonly();
  readonly isLooping = signal(true);
  readonly activeLoop = signal<LoopRegion | null>(null);
  readonly activeLoopBeats = signal<number | null>(null);
  readonly loopMessage = signal('');

  clearRegionLoop(): void {
    this.activeLoop.set(null);
    this.activeLoopBeats.set(null);
    this.loopMessage.set('');
    this.workletSeek = true;
    this.requestFrame();
  }

  toggleRegionLoop(bpm: number | null | undefined, beats: number): void {
    if (this.activeLoop()) { this.clearRegionLoop(); return; }
    const buffer = this._s.buffer;
    if (!buffer) return;
    if (!bpm || !Number.isFinite(bpm) || bpm <= 0) {
      this.loopMessage.set('Loop unavailable: BPM has not been detected.');
      return;
    }
    const region = createLoopRegion(this._s.playhead, buffer.duration, bpm, beats);
    if (!region) {
      this.loopMessage.set('Not enough track remaining for ' + beats + ' beats.');
      return;
    }
    this.activeLoop.set(region);
    this.activeLoopBeats.set(beats);
    this.loopMessage.set('');
    this._scheduleSmoothing();
  }

  resizeRegionLoop(bpm: number | null | undefined, beats: number): void {
    const active = this.activeLoop();
    if (!active || !bpm || !this._s.buffer) return;
    const region = createLoopRegion(active.start, this._s.buffer.duration, bpm, beats);
    if (!region) {
      this.loopMessage.set('Not enough track remaining for ' + beats + ' beats.');
      return;
    }
    this.activeLoop.set(region);
    this.activeLoopBeats.set(beats);
    this.loopMessage.set('');
    this._scheduleSmoothing();
    this.requestFrame();
  }
  readonly isReversed = signal(false);
  readonly audioReady = signal(false);
  readonly isMuted = signal(false);
  readonly volume = signal(100);
  readonly keyLock = signal(false);

  setVolume(value: number): void {
    if (!Number.isFinite(value)) return;
    this.volume.set(clamp(value, 0, 100));
    this.updateMasterGain();
    try { localStorage.setItem('vinyl-way-volume', String(this.volume())); } catch {}
  }

  toggleKeyLock(): void {
    this.unlockAudioSync();
    if (this.audioEngine() === 'legacy') return;
    this.keyLock.update(value => !value);
    this._scheduleSmoothing();
    this.requestFrame();
    try { localStorage.setItem('vinyl-way-key-lock', String(this.keyLock())); } catch {}
  }

  setMuted(muted: boolean): void {
    this.isMuted.set(muted);
    this.updateMasterGain();
  }

  private updateMasterGain(): void {
    const { audioContext, masterGain } = this._s;
    if (!audioContext || !masterGain) return;
    const now = audioContext.currentTime;
    masterGain.gain.cancelScheduledValues(now);
    masterGain.gain.setTargetAtTime(this.isMuted() ? 0 : this.volume() / 100, now, 0.003);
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
    () => ((this._pitchPercent() + this.pitchRange()) / (this.pitchRange() * 2)) * 100,
  );
  readonly pitchAriaValue = computed(() => this._pitchPercent().toFixed(1));
  readonly pitchAriaText = computed(() => {
    const p = this._pitchPercent();
    return `${p >= 0 ? '+' : ''}${p.toFixed(1)} percent`;
  });

  constructor() {
    effect(() => {
      this.background.metadata(this.trackTitle(), this.trackArtist(), this.artworkUrl());
      this.background.playing(this.isPlaying());
    });
    document.addEventListener('visibilitychange', this.onVisibility);
    try {
      this.isLooping.set(localStorage.getItem('vinyl-way-loop') !== 'disabled');
      this.keyLock.set(localStorage.getItem('vinyl-way-key-lock') === 'true');
      const savedVolume = localStorage.getItem('vinyl-way-volume');
      if (savedVolume !== null && Number.isFinite(Number(savedVolume))) {
        this.volume.set(clamp(Number(savedVolume), 0, 100));
      }
    } catch {
      // Keep the default when browser storage is unavailable.
    }
    effect(() => {
      const range = this.pitchRange();
      untracked(() => this.setPitchPercent(clamp(this._s.pitchPercent, -range, range)));
    });
    // iOS unlock fallback: first touch anywhere creates the AudioContext synchronously
    document.addEventListener('touchstart', this.firstTouch, { once: true });
    // Touch user activation is granted on release, unlike mouse pointerdown.
    document.addEventListener('pointerup', this.finishAudioGesture, true);
    document.addEventListener('touchend', this.finishAudioGesture, true);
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

  /** Exact transport position, for one-off reads (CUE write, seeking). */
  currentPlayhead(): number {
    return this._s.playhead;
  }

  /** Last delivered frame snapshot (valid between frames; do not store). */
  lastFrame(): Readonly<AudioFrame> {
    return this.frame;
  }

  /**
   * Registers a callback invoked inside the animation frame with the current
   * transport state. Sinks write straight to the DOM, bypassing change
   * detection, so 60 Hz visuals never mark Angular views dirty.
   */
  addFrameSink(sink: AudioFrameSink): () => void {
    this.frameSinks.add(sink);
    this.requestFrame();
    return () => this.frameSinks.delete(sink);
  }

  /** Delivers at least one frame; keeps running while the transport moves. */
  requestFrame(): void {
    if (this._s.rafId || this.destroyed) return;
    this._s.rafId = requestAnimationFrame(this.frameLoop);
  }

  private readonly frameLoop = (time: number): void => {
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

    this.syncWorklet();
    const duration = s.buffer?.duration ?? 0;
    const ph = clamp(s.playhead, 0, duration);
    const delta = ph - s.lastVisualPlayhead;
    // Wrapping keeps float precision stable during long sessions.
    s.visualRotation = (s.visualRotation + (delta / REVOLUTION_SECONDS) * 360) % 360;
    if (s.visualRotation < 0) s.visualRotation += 360;
    s.lastVisualPlayhead = ph;

    const keepRunning =
      s.isPlaying || s.isDragging || this.motorRamp !== null || Math.abs(s.renderSpeed) > 0.0001;

    const frame = this.frame;
    frame.time = time;
    frame.playhead = ph;
    frame.duration = duration;
    frame.rotation = s.visualRotation;
    frame.isDragging = s.isDragging;
    for (const sink of this.frameSinks) sink(frame);

    // Signals drive Angular templates; keep their rate low and always publish
    // the final resting value when the loop stops.
    if (!keepRunning || time - this.lastPlayheadSignalAt >= PLAYHEAD_SIGNAL_INTERVAL_MS) {
      this.lastPlayheadSignalAt = time;
      this._playhead.set(ph);
      this.background.position(duration, ph, s.renderSpeed);
    }
    this._isDragging.set(s.isDragging);

    if (keepRunning) s.rafId = requestAnimationFrame(this.frameLoop);
  };

  private _startAnimationLoop(): void {
    this.requestFrame();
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
      if (this.motorRamp) {
        this.scheduleIdleSuspend();
        return;
      }
      s.renderSpeed = 0;
      if (s.audioContext?.state === 'running') {
        void s.audioContext.suspend().catch(() => {});
      }
    }, this.motorRamp ? 1300 : 300);
  }

  ngOnDestroy(): void {
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.background.destroy();
    this.destroyed = true;
    this.setArtwork(null);
    if (this.idleTimer !== null) clearTimeout(this.idleTimer);
    cancelAnimationFrame(this._s.rafId);
    this.frameSinks.clear();
    this.worklet?.port.close();
    this.worklet?.disconnect();
    document.removeEventListener('touchstart', this.firstTouch);
    document.removeEventListener('pointerup', this.finishAudioGesture, true);
    document.removeEventListener('touchend', this.finishAudioGesture, true);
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
    if (this._s.isPlaying || this._s.isDragging) this.background.unlock();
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
        this._trackStatus.set('Tap the record again to enable audio');
      });
    }
    this.scheduleIdleSuspend();
  }

  private _createAudioGraph(): void {
    const w = window as unknown as Record<string, unknown>;
    const AudioContextClass =
      (w['AudioContext'] as typeof AudioContext | undefined) ??
      (w['webkitAudioContext'] as typeof AudioContext | undefined);
    if (!AudioContextClass) throw new Error('Web Audio API is not supported in this browser.');

    // Old iOS (webkitAudioContext) ignores or rejects constructor options
    let ctx: AudioContext;
    try {
      ctx = new AudioContextClass({ latencyHint: 'interactive' });
    } catch {
      ctx = new AudioContextClass();
    }
    const processor = ctx.createScriptProcessor(1024, 1, 2);
    const masterGain = ctx.createGain();
    masterGain.gain.value = this.isMuted() ? 0 : this.volume() / 100;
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
      const step = this.motorRamp ? 0 : (s.targetSpeed - speed) / outL.length;
      // Signal reads and loop-invariant values are hoisted out of the
      // per-sample loop (≈48k iterations per second).
      const looping = this.isLooping();
      const region = this.activeLoop();
      const outputRate = ctx.sampleRate;
      let ampSpeed = NaN;
      let amp = 0;

      for (let i = 0; i < outL.length; i++) {
        speed = this.motorRamp ? this.advanceMotorRamp() : speed + step;
        if (region && !s.isDragging && (s.isPlaying || this.motorRamp) &&
            ((speed > 0 && (ph >= region.end || ph < region.start)) ||
             (speed < 0 && (ph <= region.start || ph > region.end)))) {
          const wrapped = wrapLoopPosition(ph, region, speed);
          s.lastVisualPlayhead += wrapped - ph;
          ph = wrapped;
        }
        if ((ph <= 0 && speed < 0) || (ph >= duration && speed > 0)) {
          if (!region && looping && (s.isPlaying || this.motorRamp) && !s.isDragging) {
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
        // Speed is constant during steady playback, so pow() runs once per block.
        if (speed !== ampSpeed) {
          ampSpeed = speed;
          amp = Math.min(1, Math.pow(Math.abs(speed), 0.35));
        }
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

        ph = clamp(ph + speed / outputRate, 0, duration);
      }

      const reachedBoundary =
        (ph >= duration && s.targetSpeed > 0.001) || (ph <= 0 && s.targetSpeed < -0.001);
      if (reachedBoundary && !region && !looping && !s.isDragging) {
        s.isPlaying = false;
        s.targetSpeed = 0;
        speed = 0;
        this.motorRamp = null;
        this._isPlaying.set(false);
        this._trackStatus.set('Track ended');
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
    void this.initializeWorklet(ctx, processor, pump, masterGain);
  }

  private async initializeWorklet(ctx: AudioContext, legacy: ScriptProcessorNode, pump: OscillatorNode, gain: GainNode): Promise<void> {
    try {
      if (!window.isSecureContext || !ctx.audioWorklet) throw new Error('AudioWorklet requires HTTPS or localhost.');
      await ctx.audioWorklet.addModule(new URL('audio/vinyl-processor.js', document.baseURI).href);
      if (this.destroyed || ctx.state === 'closed') return;
      const node = new AudioWorkletNode(ctx, 'vinyl-renderer', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
      this.worklet = node;
      node.port.onmessage = ({ data }) => {
        if (data.generation !== this.workletGeneration || data.revision !== this.workletRevision || this.workletSeek) return;
        const s = this._s;
        s.playhead = data.position;
        s.lastVisualPlayhead = data.position;
        s.visualRotation = (s.visualRotation + data.advance / REVOLUTION_SECONDS * 360) % 360;
        s.renderSpeed = data.speed;
        this.audioUnderruns.set(data.underruns);
        if (this.motorRamp) {
          if (data.rampRemaining > 0) this.motorRamp.remaining = data.rampRemaining;
          else this.motorRamp = null;
        }
        if (data.ended && s.isPlaying) {
          s.isPlaying = false;
          s.targetSpeed = 0;
          this._isPlaying.set(false);
          this._trackStatus.set('Track ended');
          this.scheduleIdleSuspend();
        }
        this.keyLockNotice.set(data.keyLockBypassed ? 'Key Lock supports speeds from 25% to 250%. Outside this range, vinyl pitch is used.' : '');
      };
      node.onprocessorerror = () => {
        this._s.isPlaying = false;
        this._s.isDragging = false;
        this._s.targetSpeed = this._s.renderSpeed = 0;
        this.motorRamp = null;
        this._isPlaying.set(false);
        this._isDragging.set(false);
        this.scheduleIdleSuspend();
        this.keyLockNotice.set('Audio engine stopped. Reload the app to restart audio.');
        this._trackStatus.set('Audio engine error');
      };
      legacy.disconnect();
      legacy.onaudioprocess = null;
      pump.stop();
      this._s.processor = node;
      this.audioEngine.set('worklet');
      this.workletSeek = true;
      this.syncWorklet();
      node.connect(gain);
    } catch (error) {
      console.warn('[audio] AudioWorklet unavailable; vinyl-only fallback', error);
      this.audioEngine.set('legacy');
      this.keyLock.set(false);
      this.keyLockNotice.set(!window.isSecureContext
        ? 'Key Lock requires AudioWorklet. Open the app over HTTPS (or localhost on this device).'
        : 'AudioWorklet could not start. Key Lock is unavailable; reload the app to retry.');
    }
  }

  private syncWorklet(): void {
    const node = this.worklet;
    const s = this._s;
    if (!node) return;
    if (!s.buffer) {
      if (this.workletBuffer) {
        this.workletBuffer = null;
        node.port.postMessage({ type: 'track', generation: ++this.workletGeneration, sampleRate: 44100, left: new Float32Array(0), right: new Float32Array(0) });
        this.workletControl = '';
      }
      return;
    }
    if (s.buffer !== this.workletBuffer) {
      this.workletBuffer = s.buffer;
      const left = new Float32Array(s.buffer.getChannelData(0));
      const right = new Float32Array(s.buffer.getChannelData(s.buffer.numberOfChannels > 1 ? 1 : 0));
      node.port.postMessage({ type: 'track', generation: ++this.workletGeneration, sampleRate: s.buffer.sampleRate, left, right }, [left.buffer, right.buffer]);
      this.workletSeek = true;
      this.workletControl = '';
    }
    const control: TransportControl = {
      revision: 0, playing: s.isPlaying, dragging: s.isDragging, targetSpeed: s.targetSpeed,
      repeat: this.isLooping(), keyLock: this.keyLock(), loop: this.activeLoop(),
      ramp: this.motorRamp ? { from: this.motorRamp.from, to: this.motorRamp.to, total: this.motorRamp.total } : null,
      ...(this.workletSeek ? { seek: s.playhead } : {}),
    };
    const signature = JSON.stringify(control);
    if (signature === this.workletControl && !this.workletSeek) return;
    this.workletControl = signature;
    this.workletSeek = false;
    control.revision = ++this.workletRevision;
    node.port.postMessage({ type: 'control', control });
  }

  // ── Track loading ────────────────────────────────────────────────────────
  private decodeTrack(bytes: ArrayBuffer): Promise<AudioBuffer> {
    // Offline decoding does not open the audio output before the first gesture.
    this.decoder ??= new OfflineAudioContext(2, 1, 44100);
    return this.decoder.decodeAudioData(bytes);
  }

  private _applyBuffer(buffer: AudioBuffer, name: string, status: string, trackId: string): void {
    this.clearRegionLoop();
    this.workletSeek = true;
    this.motorRamp = null;
    this.setArtwork(null);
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
    this.waveformLoading.set(true);
    this._isPlaying.set(false);
    this._isDragging.set(false);
    this._playhead.set(0);
    this._trackName.set(name);
    this._trackTitle.set(null);
    this._trackArtist.set(null);
    this._trackId.set(trackId);
    this._trackStatus.set(status);
    this.scheduleIdleSuspend();
    this.requestFrame();
  }

  async loadTrack(file: File): Promise<void> {
    const version = ++this.loadVersion;
    this.beginTrackLoad();
    this._trackName.set('Loading...');
    this._trackTitle.set(null);
    this._trackArtist.set(null);
    this._trackStatus.set('Decoding audio');
    try {
      const bytes = await file.arrayBuffer();
      const decoded = await this.decodeTrack(bytes);
      if (version !== this.loadVersion) return;
      this._applyBuffer(
        decoded,
        file.name,
        'Track loaded and ready to play',
        `file:${file.name}:${file.size}:${file.lastModified}`,
      );
      this.trackStorage.save(file);
      await this.loadMetadata(file, version);
    } catch (err) {
      if (version !== this.loadVersion) return;
      console.error(err);
      this._s.buffer = null;
      this._s.isPlaying = false;
      this._s.targetSpeed = 0;
      this._s.renderSpeed = 0;
      this._buffer.set(null);
      this.setArtwork(null);
      this._isPlaying.set(false);
      this._trackId.set(null);
      this._trackName.set('Loading error');
      this._trackStatus.set('Could not decode this audio file');
      this.scheduleIdleSuspend();
      this.metadataLoading.set(false);
      this.waveformLoading.set(false);
    } finally {
      if (version === this.loadVersion) this.trackLoading.set(false);
    }
  }

  async loadDemoTrack(): Promise<void> {
    const version = ++this.loadVersion;
    this.beginTrackLoad();
    this._trackName.set('Loading demo...');
    this._trackTitle.set(null);
    this._trackArtist.set(null);
    this._trackStatus.set('Loading scratch_tool.mp3');
    try {
      if (this._s.demoBuffer && this.demoMetadataReady) {
        this._applyBuffer(
          this._s.demoBuffer,
          'scratch_tool.mp3',
          'Demo track ready',
          'demo:scratch_tool.mp3',
        );
        this.trackStorage.save(null);
        this.setArtwork(this.demoArtwork);
        if (this.demoDisplayName) this._trackName.set(this.demoDisplayName);
        this._trackTitle.set(this.demoTitle);
        this._trackArtist.set(this.demoArtist);
        this.metadataLoading.set(false);
        return;
      }

      const response = await fetch('scratch_tool.mp3');
      if (!response.ok) throw new Error('Could not load the default track');
      const bytes = await response.arrayBuffer();
      // decodeAudioData() detaches `bytes`, so copy them for the tag reader first.
      const file = new Blob([bytes], { type: 'audio/mpeg' });
      const decoded = await this.decodeTrack(bytes);
      if (version !== this.loadVersion) return;

      this._s.demoBuffer = decoded;
      this._applyBuffer(decoded, 'scratch_tool.mp3', 'Demo track ready', 'demo:scratch_tool.mp3');
      this.trackStorage.save(null);
      await this.loadMetadata(file, version, true);
    } catch (err) {
      if (version !== this.loadVersion) return;
      console.error(err);
      this._trackName.set('Demo loading error');
      this._trackStatus.set('Could not load the demo track');
      this.metadataLoading.set(false);
      this.waveformLoading.set(false);
    } finally {
      if (version === this.loadVersion) this.trackLoading.set(false);
    }
  }

  // ── Playback controls ────────────────────────────────────────────────────
  private bendSlower = false;
  private bendFaster = false;
  private labelBend: -1 | 0 | 1 = 0;

  setLabelBend(direction: -1 | 0 | 1): void {
    if (this.labelBend === direction) return;
    this.labelBend = direction;
    this.setPitchPercent(this._s.pitchPercent);
  }

  setPitchBend(direction: -1 | 1, held: boolean): void {
    if (direction === -1) this.bendSlower = held;
    else this.bendFaster = held;
    this.setPitchPercent(this._s.pitchPercent);
  }

  private _baseSpeed(): number {
    const faster = this.bendFaster || this.labelBend === 1;
    const slower = this.bendSlower || this.labelBend === -1;
    const bend = Number(faster) - Number(slower);
    return (1 + this._s.pitchPercent / 100) * (1 + bend * 0.08) * (this.isReversed() ? -1 : 1);
  }

  toggleLoop(): void {
    this.isLooping.update((value) => !value);
    this.requestFrame();
    try {
      localStorage.setItem('vinyl-way-loop', this.isLooping() ? 'enabled' : 'disabled');
    } catch {}
  }

  toggleReverse(): void {
    this.motorRamp = null;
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
      this.requestFrame();
    }
  }

  private _scheduleSmoothing(): void {
    this.workletSeek = true;
    this._s.seekSmoothingSamples = SEEK_SMOOTHING_SAMPLES;
  }

  togglePlayback(): void {
    const s = this._s;
    if (!s.buffer || !this.trackReady()) return;
    this.workletSeek = true;

    // Pausing (including a system interruption) must never try to restart the media output.
    if (!s.isPlaying) this.unlockAudioSync();

    if (!s.isPlaying && !s.isDragging) this.preparePlaybackPosition();

    s.isPlaying = !s.isPlaying;
    if (s.isDragging) s.shouldResumeAfterDrag = s.isPlaying;
    if (!s.isDragging) s.targetSpeed = s.isPlaying ? this._baseSpeed() : 0;
    this.motorRamp = null;
    if (!s.isDragging && this.preferences.realisticMotor()) {
      const samples = Math.round(s.audioContext!.sampleRate);
      this.motorRamp = { from: s.renderSpeed, to: s.targetSpeed, total: samples, remaining: samples };
    }

    this._isPlaying.set(s.isPlaying);
    this._trackStatus.set(s.isPlaying ? 'Playing' : 'Paused');
    this.background.playing(s.isPlaying);
    if (s.isPlaying) this.background.unlock();
    this.syncWorklet();
    this._startAnimationLoop();
    this.scheduleIdleSuspend();
  }

  seekTo(time: number): void {
    const s = this._s;
    if (!s.buffer) return;
    const region = this.activeLoop();
    if (region && (time < region.start || time >= region.end)) this.clearRegionLoop();
    s.playhead = clamp(time, 0, s.buffer.duration);
    s.lastVisualPlayhead = s.playhead;
    this._scheduleSmoothing();
    this._playhead.set(s.playhead);
    this.syncWorklet();
    this.requestFrame();
  }

  rewindToStart(): void {
    this.clearRegionLoop();
    this.motorRamp = null;
    const s = this._s;
    if (!s.buffer) return;
    s.playhead = 0;
    s.renderSpeed = 0;
    s.visualRotation = 0;
    s.lastVisualPlayhead = 0;
    s.targetSpeed = s.isPlaying && !s.isDragging ? this._baseSpeed() : 0;
    this._scheduleSmoothing();
    this._playhead.set(0);
    this._trackStatus.set(s.isPlaying ? 'Playing from the beginning' : 'At the beginning');
    this.requestFrame();
  }

  // ── Pitch ────────────────────────────────────────────────────────────────
  setPitchPercent(value: number): void {
    const s = this._s;
    s.pitchPercent = clamp(value, -this.pitchRange(), this.pitchRange());
    if (s.isPlaying && !s.isDragging) s.targetSpeed = this._baseSpeed();
    if (this.motorRamp && s.isPlaying && !s.isDragging) {
      this.motorRamp.from = s.renderSpeed;
      this.motorRamp.to = s.targetSpeed;
      this.motorRamp.total = this.motorRamp.remaining;
    }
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
    const range = this.pitchRange();
    this.setPitchPercent(ratio * range * 2 - range);
  }

  // ── Vinyl drag / scratch ─────────────────────────────────────────────────
  beginDrag(pointerId: number, angle: number, radius: number): boolean {
    const s = this._s;
    if (!s.buffer || !this.trackReady() || radius < MIN_DRAG_RADIUS) return false;
    this.motorRamp = null;

    s.isDragging = true;
    s.shouldResumeAfterDrag = s.isPlaying;
    s.activePointerId = pointerId;
    s.lastDragAngle = angle;
    s.lastDragTime = performance.now();
    s.dragVelocity = 0;
    s.targetSpeed = 0;

    this._isDragging.set(true);
    this._trackStatus.set('Manual record control');
    this.background.unlock();
    this.syncWorklet();
    this._startAnimationLoop();
    this.scheduleIdleSuspend();
    return true;
  }

  updateDrag(pointerId: number, angle: number, radius: number): void {
    const s = this._s;
    if (!s.isDragging || pointerId !== s.activePointerId) return;
    if (radius < MIN_DRAG_RADIUS) {
      s.targetSpeed = 0;
      this.syncWorklet();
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
        ? 'Record held'
        : s.dragVelocity > 0
          ? 'Scrubbing forward'
          : 'Scrubbing backward';
    this._trackStatus.set(label);
    this.syncWorklet();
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
    this._trackStatus.set(s.isPlaying ? 'Playing' : 'Paused');
    this.scheduleIdleSuspend();
    this.syncWorklet();
  }
}
