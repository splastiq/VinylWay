import {
  Component,
  ChangeDetectionStrategy,
  DestroyRef,
  ElementRef,
  afterNextRender,
  afterRenderEffect,
  effect,
  inject,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import { AudioService } from '../../services/audio.service';
import { CueService } from '../../services/cue.service';
import { PreferencesService } from '../../services/preferences.service';
import { clamp } from '../../utils/math.utils';
import { WaveformPeaks } from './waveform-peaks';
import { computePeaks } from './waveform-peaks.client';

const SCRATCH_WINDOW_SECONDS = 5;
const ZOOM_MS = 200;
const PROGRESS_COLOR = '#ff7b3d';
const waveColorFor = (dark: boolean) => (dark ? 'rgba(255,255,255,0.28)' : 'rgba(15,23,42,0.35)');

/**
 * Lightweight waveform optimized for iPad (Retina, WebKit):
 *
 * - Peaks are computed once per track in a Web Worker.
 * - Overview mode: two canvases (wave + progress colour) are drawn once per
 *   track/resize/theme. Progress is revealed by two opposing `translateX`
 *   transforms on composited layers, and the cursor and CUE markers move by
 *   `translateX` too. Playback costs only compositing, with no paint or layout.
 * - Scratch mode: a third canvas redraws only the visible 5 s window from the
 *   peaks (≈1 bin per device pixel, so it stays sharp instead of stretching a
 *   bitmap ×60). This happens only while the record is held.
 * - All per-frame work runs from the audio frame loop, outside change detection.
 */
@Component({
  selector: 'app-waveform',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './waveform.html',
})
export class WaveformComponent {
  protected readonly audio = inject(AudioService);
  protected readonly cues = inject(CueService);
  private readonly preferences = inject(PreferencesService);

  private readonly containerRef = viewChild.required<ElementRef<HTMLDivElement>>('container');
  private readonly baseRef = viewChild.required<ElementRef<HTMLCanvasElement>>('base');
  private readonly revealRef = viewChild.required<ElementRef<HTMLDivElement>>('reveal');
  private readonly progressRef = viewChild.required<ElementRef<HTMLCanvasElement>>('progress');
  private readonly zoomRef = viewChild.required<ElementRef<HTMLCanvasElement>>('zoom');
  private readonly cursorRef = viewChild<ElementRef<HTMLDivElement>>('cursor');
  private readonly cueRefs = viewChildren<ElementRef<HTMLDivElement>>('cueMarker');

  private ready = false;
  private peaks: WaveformPeaks | null = null;
  private peaksFor: AudioBuffer | null = null;
  private waveColor = waveColorFor(false);
  private width = 0;
  private overviewDirty = true;

  private zoomMode: boolean | null = null;
  private zoomAmount = 0;
  private zoomFrom = 0;
  private zoomTo = 0;
  private zoomStartedAt = 0;
  private viewStart = 0;
  private viewSpan = 0;

  private rafId = 0;
  private lastRenderTime = -1;
  private revealValue = NaN;
  private placed = new WeakMap<HTMLElement, number>();
  private seekPointer: number | null = null;
  private seekRect: DOMRect | null = null;
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  constructor() {
    const destroyRef = inject(DestroyRef);

    effect(() => {
      const buffer = this.audio.buffer();
      untracked(() => void this.loadPeaks(buffer));
    });

    effect(() => {
      this.waveColor = waveColorFor(this.preferences.isDark());
      this.overviewDirty = true;
      untracked(() => this.scheduleRender());
    });

    // Markers are created/removed by the template; position them once they exist.
    afterRenderEffect(() => {
      this.cueRefs();
      this.cursorRef();
      this.cues.times();
      untracked(() => this.scheduleRender());
    });

    afterNextRender(() => {
      this.ready = true;
      const container = this.containerRef().nativeElement;
      const observer = new ResizeObserver((entries) => {
        const box = entries[entries.length - 1].contentRect;
        this.resize(box.width, box.height);
      });
      observer.observe(container);
      // pointermove is bound manually: template listeners mark the view dirty
      // and would trigger change detection on every move.
      container.addEventListener('pointermove', this.onPointerMove, { passive: true });
      const removeSink = this.audio.addFrameSink((frame) => this.render(frame.time));
      destroyRef.onDestroy(() => {
        observer.disconnect();
        container.removeEventListener('pointermove', this.onPointerMove);
        removeSink();
        cancelAnimationFrame(this.rafId);
      });
    });
  }

  // ── Interaction ──────────────────────────────────────────────────────────
  protected onPointerDown(event: PointerEvent): void {
    if (!this.audio.buffer() || event.button > 0 || this.seekPointer !== null) return;
    this.audio.unlockAudioSync();
    const el = this.containerRef().nativeElement;
    this.seekPointer = event.pointerId;
    this.seekRect = el.getBoundingClientRect();
    el.setPointerCapture(event.pointerId);
    this.seekFromPointer(event);
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    if (event.pointerId === this.seekPointer) this.seekFromPointer(event);
  };

  protected onPointerUp(event: PointerEvent): void {
    if (event.pointerId !== this.seekPointer) return;
    if (event.type === 'pointerup') this.seekFromPointer(event);
    const el = this.containerRef().nativeElement;
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
    this.seekPointer = null;
    this.seekRect = null;
  }

  private seekFromPointer(event: PointerEvent): void {
    const rect = this.seekRect;
    const duration = this.audio.duration();
    if (!rect || rect.width <= 0 || duration <= 0) return;
    const ratio = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    const span = this.viewSpan > 0 ? this.viewSpan : duration;
    this.audio.seekTo(this.viewStart + ratio * span);
  }

  // ── Data & layout ────────────────────────────────────────────────────────
  private async loadPeaks(buffer: AudioBuffer | null): Promise<void> {
    this.peaks = null;
    this.peaksFor = buffer;
    this.clearCanvases();
    if (!buffer) return;
    const peaks = await computePeaks(buffer);
    if (this.peaksFor !== buffer) return;
    this.peaks = peaks;
    this.overviewDirty = true;
    this.scheduleRender();
  }

  private resize(width: number, height: number): void {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(width * dpr));
    const h = Math.max(1, Math.round(height * dpr));
    this.width = width;
    for (const canvas of this.canvases()) {
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
    }
    this.overviewDirty = true;
    this.placed = new WeakMap();
    this.revealValue = NaN;
    this.lastRenderTime = -1;
    this.scheduleRender();
  }

  private canvases(): HTMLCanvasElement[] {
    return [this.baseRef().nativeElement, this.progressRef().nativeElement, this.zoomRef().nativeElement];
  }

  private clearCanvases(): void {
    this.overviewDirty = true;
    if (!this.ready) return;
    for (const canvas of this.canvases()) {
      canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  // ── Rendering ────────────────────────────────────────────────────────────
  private scheduleRender(): void {
    if (this.rafId || !this.ready) return;
    this.rafId = requestAnimationFrame((time) => {
      this.rafId = 0;
      this.render(time);
    });
  }

  private render(time: number): void {
    // The audio loop and our own rAF can both fire in one frame.
    if (!this.ready || time === this.lastRenderTime) return;
    this.lastRenderTime = time;

    const frame = this.audio.lastFrame();
    const duration = frame.duration;
    const width = this.width;
    if (duration <= 0 || width <= 0) return;
    const peaks = this.peaks;
    const playhead = frame.playhead;

    const target = frame.isDragging ? 1 : 0;
    if (target !== this.zoomTo) {
      this.zoomFrom = this.zoomAmount;
      this.zoomTo = target;
      this.zoomStartedAt = time;
    }
    if (this.zoomAmount !== this.zoomTo) {
      const progress = this.reducedMotion.matches
        ? 1
        : Math.min(1, (time - this.zoomStartedAt) / ZOOM_MS);
      const eased = 1 - Math.pow(1 - progress, 3);
      this.zoomAmount =
        progress >= 1 ? this.zoomTo : this.zoomFrom + (this.zoomTo - this.zoomFrom) * eased;
    }

    if (peaks && this.overviewDirty) this.drawOverview(peaks, duration);

    if (this.zoomAmount > 0) {
      // Same geometry as the former `translateX(-offset) scaleX(scale)` zoom.
      const targetScale = Math.max(1, duration / SCRATCH_WINDOW_SECONDS);
      const targetStart = clamp(playhead / duration - 0.5 / targetScale, 0, 1 - 1 / targetScale);
      const scale = 1 + (targetScale - 1) * this.zoomAmount;
      const offset = targetStart * targetScale * this.zoomAmount;
      this.viewSpan = duration / scale;
      this.viewStart = (offset / scale) * duration;
      this.setZoomMode(true);
      if (peaks) {
        this.drawColumns(
          this.zoomRef().nativeElement, peaks, this.viewStart, this.viewSpan,
          playhead, PROGRESS_COLOR, this.waveColor,
        );
      }
    } else {
      this.viewStart = 0;
      this.viewSpan = duration;
      this.setZoomMode(false);
      this.setReveal(playhead / duration);
    }

    this.placeMarkers(playhead, width);
    if (this.zoomAmount !== this.zoomTo) this.scheduleRender();
  }

  private drawOverview(peaks: WaveformPeaks, duration: number): void {
    this.overviewDirty = false;
    const wave = this.waveColor;
    this.drawColumns(this.baseRef().nativeElement, peaks, 0, duration, Infinity, wave, wave);
    this.drawColumns(
      this.progressRef().nativeElement, peaks, 0, duration, Infinity, PROGRESS_COLOR, PROGRESS_COLOR,
    );
  }

  /**
   * One 1-device-pixel column per x: max peak of the covered bins, left
   * channel above the centre line and right below (as wavesurfer draws).
   * Columns before `splitTime` use `before`, the rest use `after`.
   */
  private drawColumns(
    canvas: HTMLCanvasElement,
    peaks: WaveformPeaks,
    start: number,
    span: number,
    splitTime: number,
    before: string,
    after: string,
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { width, height } = canvas;
    const mid = height / 2;
    ctx.clearRect(0, 0, width, height);
    const { left, right, binsPerSecond } = peaks;
    const bins = left.length;
    const startBin = start * binsPerSecond;
    const binsPerColumn = (span * binsPerSecond) / width;
    const splitColumn = ((splitTime - start) / span) * width;
    let color = before;
    ctx.fillStyle = color;
    for (let x = 0; x < width; x++) {
      if (x >= splitColumn && color !== after) {
        color = after;
        ctx.fillStyle = color;
      }
      const b0 = Math.max(0, Math.floor(startBin + x * binsPerColumn));
      if (b0 >= bins) break;
      const b1 = Math.min(bins, Math.max(b0 + 1, Math.floor(startBin + (x + 1) * binsPerColumn)));
      let top = 0;
      let bottom = 0;
      for (let b = b0; b < b1; b++) {
        if (left[b] > top) top = left[b];
        if (right[b] > bottom) bottom = right[b];
      }
      const up = top * mid;
      ctx.fillRect(x, mid - up, 1, Math.max(1, up + bottom * mid));
    }
  }

  private setZoomMode(zoom: boolean): void {
    if (zoom === this.zoomMode) return;
    this.zoomMode = zoom;
    this.zoomRef().nativeElement.style.visibility = zoom ? 'visible' : 'hidden';
    this.baseRef().nativeElement.style.visibility = zoom ? 'hidden' : 'visible';
    this.revealRef().nativeElement.style.visibility = zoom ? 'hidden' : 'visible';
    this.revealValue = NaN;
  }

  /** Clip-free progress: the wrapper slides right, its content slides back. */
  private setReveal(progress: number): void {
    const p = clamp(progress, 0, 1);
    if (Math.abs(p - this.revealValue) < 1e-5) return;
    this.revealValue = p;
    this.revealRef().nativeElement.style.transform = `translateX(${(p - 1) * 100}%)`;
    this.progressRef().nativeElement.style.transform = `translateX(${(1 - p) * 100}%)`;
  }

  private placeMarkers(playhead: number, width: number): void {
    const start = this.viewStart;
    const pxPerSecond = width / this.viewSpan;
    const cursor = this.cursorRef()?.nativeElement;
    if (cursor) this.moveTo(cursor, (playhead - start) * pxPerSecond);
    const times = this.cues.times();
    for (const ref of this.cueRefs()) {
      const el = ref.nativeElement;
      const time = times[Number(el.dataset['index'])];
      if (time == null) continue;
      const x = (time - start) * pxPerSecond;
      if (this.moveTo(el, x)) el.classList.toggle('is-flipped', x > width * 0.9);
    }
  }

  private moveTo(el: HTMLElement, x: number): boolean {
    if (this.placed.get(el) === x) return false;
    this.placed.set(el, x);
    el.style.transform = `translateX(${x}px)`;
    return true;
  }
}
