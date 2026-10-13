import {
  Component,
  inject,
  ElementRef,
  viewChild,
  effect,
  OnDestroy,
  afterNextRender,
  ChangeDetectionStrategy,
  computed,
  signal,
  untracked,
} from '@angular/core';
import WaveSurfer from 'wavesurfer.js';
import { AudioService } from '../../services/audio.service';
import { CueService } from '../../services/cue.service';
import { PreferencesService } from '../../services/preferences.service';

const SCRATCH_WINDOW_SECONDS = 5;

@Component({
  selector: 'app-waveform',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './waveform.html',
})
export class WaveformComponent implements OnDestroy {
  protected readonly audio = inject(AudioService);
  protected readonly cues = inject(CueService);
  private readonly preferences = inject(PreferencesService);
  private readonly waveEl = viewChild.required<ElementRef<HTMLDivElement>>('wave');
  private ws: WaveSurfer | null = null;
  private wsLoaded = false;
  private zoomFrame = 0;
  private zoomTarget = { scale: 1, offset: 0 };
  private readonly displayedZoom = signal({ scale: 1, offset: 0 });
  private readonly zoomViewport = computed(() => {
    const duration = this.audio.duration();
    if (!this.audio.isDragging() || duration <= 0) return { scale: 1, start: 0 };
    const scale = Math.max(1, duration / SCRATCH_WINDOW_SECONDS);
    const position = this.audio.playhead() / duration;
    const start = Math.max(0, Math.min(position - 0.5 / scale, 1 - 1 / scale));
    return { scale, start };
  });
  protected readonly zoomTransform = computed(() => {
    const { scale, offset } = this.displayedZoom();
    return `translateX(${-offset * 100}%) scaleX(${scale})`;
  });

  protected positionPercent(time: number): number {
    const duration = this.audio.duration();
    if (duration <= 0) return 0;
    const { scale, offset } = this.displayedZoom();
    return (time / duration * scale - offset) * 100;
  }

  private animateZoom(scale: number, offset: number): void {
    if (scale === this.zoomTarget.scale && offset === this.zoomTarget.offset) return;
    this.zoomTarget = { scale, offset };
    cancelAnimationFrame(this.zoomFrame);
    const from = this.displayedZoom();
    const started = performance.now();
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      this.displayedZoom.set({ scale, offset });
      this.zoomFrame = 0;
      return;
    }
    const frame = (now: number) => {
      const progress = Math.min(1, (now - started) / 200);
      const eased = 1 - Math.pow(1 - progress, 3);
      // Wave geometry and overlay coordinates use the same interpolated state.
      this.displayedZoom.set({
        scale: from.scale + (scale - from.scale) * eased,
        offset: from.offset + (offset - from.offset) * eased,
      });
      this.zoomFrame = progress < 1 ? requestAnimationFrame(frame) : 0;
    };
    this.zoomFrame = requestAnimationFrame(frame);
  }

  private loadBuffer(buf: AudioBuffer): void {
    if (!this.ws) return;
    this.wsLoaded = false;
    this.ws.setTime(0);
    const channelData: Float32Array[] = Array.from({ length: buf.numberOfChannels }, (_, i) =>
      buf.getChannelData(i),
    );
    this.ws.load('', channelData, buf.duration);
  }

  constructor() {
    effect(() => {
      const { scale, start } = this.zoomViewport();
      untracked(() => this.animateZoom(scale, start * scale));
    });
    afterNextRender(() => {
      this.ws = WaveSurfer.create({
        container: this.waveEl().nativeElement,
        waveColor: this.preferences.isDark() ? 'rgba(255,255,255,0.28)' : 'rgba(15,23,42,0.35)',
        progressColor: '#ff7b3d',
        cursorColor: 'rgba(255, 153, 88, 0.85)',
        cursorWidth: 0,
        height: 64,
        interact: true,
        dragToSeek: { debounceTime: 0 },
        autoScroll: false,
        normalize: true,
      });

      this.ws.on('ready', () => {
        this.wsLoaded = true;
        this.ws?.setTime(this.audio.playhead());
      });
      this.ws.on('interaction', (time) => {
        if (!this.wsLoaded || !this.audio.buffer()) return;
        this.audio.unlockAudioSync();
        this.audio.seekTo(time);
      });
      this.ws.on('dragend', (position) => {
        if (!this.wsLoaded || !this.audio.buffer()) return;
        this.audio.seekTo(position * this.audio.duration());
      });

      const buf = this.audio.buffer();
      if (buf) this.loadBuffer(buf);
    });

    effect(() => {
      const dark = this.preferences.isDark();
      this.ws?.setOptions({ waveColor: dark ? 'rgba(255,255,255,0.28)' : 'rgba(15,23,42,0.35)' });
    });

    effect(() => {
      const buf = this.audio.buffer();
      if (!buf || !this.ws) return;
      this.loadBuffer(buf);
    });

    effect(() => {
      const t = this.audio.playhead();
      if (!this.ws || !this.wsLoaded) return;
      this.ws.setTime(t);
    });
  }

  ngOnDestroy(): void {
    cancelAnimationFrame(this.zoomFrame);
    this.ws?.destroy();
  }
}
