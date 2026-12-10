import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  viewChild,
  ChangeDetectionStrategy,
} from '@angular/core';
import { AudioService } from '../../services/audio.service';
import { PreferencesService } from '../../services/preferences.service';
import { normalizeAngleDelta } from '../../utils/math.utils';

const LABEL_CENTER_RADIUS = 8;
const LABEL_ANGLE_STEP = Math.PI / 60;
const LABEL_BEND_IDLE_MS = 140;

/**
 * The host button is static: its grooves gradient is radially symmetric and its
 * shadows must not spin, so it is painted once. Only the inner `rotor` (label,
 * artwork, sticker) rotates, on its own GPU layer (`will-change: transform`),
 * driven by direct style writes from the audio frame loop. Rotation therefore
 * costs a composite per frame instead of a repaint plus change detection.
 */
@Component({
  selector: 'button[app-vinyl]',
  templateUrl: './vinyl.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class:
      'outline outline-2 -outline-offset-2 outline-neutral-500/50 dark:outline-neutral-400/50 ' +
      'relative w-[var(--disc-size)] h-[var(--disc-size)] portrait:shrink-0 border-0 p-0 rounded-full cursor-grab touch-none select-none [background:repeating-radial-gradient(circle_at_center,rgba(255,255,255,0.04)_0_2px,rgba(0,0,0,0.16)_2px_4px),radial-gradient(circle_at_center,#191919_0_33%,#0c0c0c_62%,#020202_100%)] shadow-[inset_0_0_0_2px_rgba(255,255,255,0.04),inset_0_-18px_32px_rgba(0,0,0,0.42),0_24px_54px_rgba(0,0,0,0.42)] transition-shadow duration-[160ms] active:cursor-grabbing [&.is-touching]:cursor-grabbing active:shadow-[inset_0_0_0_2px_rgba(255,255,255,0.04),inset_0_-18px_32px_rgba(0,0,0,0.42),0_30px_70px_rgb(var(--accent-rgb)/0.18)] [&.is-touching]:shadow-[inset_0_0_0_2px_rgba(255,255,255,0.04),inset_0_-18px_32px_rgba(0,0,0,0.42),0_30px_70px_rgb(var(--accent-rgb)/0.18)]',
    '[class.is-touching]': 'audio.isDragging()',
    '(pointerdown)': 'onPointerDown($event)',
    '(touchstart)': 'audio.unlockAudioSync()',
    '(touchend)': 'audio.unlockAudioSync()',
    '(click)': 'audio.unlockAudioSync()',
    '(pointerup)': 'onPointerUp($event)',
    '(pointercancel)': 'onPointerUp($event)',
    '(lostpointercapture)': 'onLostCapture($event)',
    '(window:blur)': 'cancelGesture()',
  },
})
export class VinylComponent {
  protected readonly audio = inject(AudioService);
  protected readonly preferences = inject(PreferencesService);
  private readonly elRef = inject(ElementRef<HTMLButtonElement>);
  private readonly rotor = viewChild.required<ElementRef<HTMLElement>>('rotor');
  private readonly label = viewChild.required<ElementRef<HTMLElement>>('label');
  /** Cached on pointerdown: the host never moves during a drag. */
  private rect: DOMRect | null = null;
  private lastRotation = NaN;
  private labelGesture: { pointerId: number; radius: number; angle: number | null } | null = null;
  private labelIdleTimer: ReturnType<typeof setTimeout> | undefined;
  private scratchPointer: number | null = null;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const host: HTMLElement = this.elRef.nativeElement;
      const style = this.rotor().nativeElement.style;
      const remove = this.audio.addFrameSink((frame) => {
        if (frame.rotation === this.lastRotation) return;
        this.lastRotation = frame.rotation;
        style.transform = `rotate(${frame.rotation}deg)`;
      });
      // Bound manually: a template listener would mark the view dirty and run
      // change detection on every pointermove (≈60 Hz while scratching).
      host.addEventListener('pointermove', this.onPointerMove, { passive: true });
      destroyRef.onDestroy(() => {
        this.cancelGesture();
        remove();
        host.removeEventListener('pointermove', this.onPointerMove);
      });
    });
  }

  private pointerAngle(event: PointerEvent): { angle: number; radius: number } {
    const rect = (this.rect ??= this.elRef.nativeElement.getBoundingClientRect());
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    return { angle: Math.atan2(dy, dx), radius: Math.hypot(dx, dy) };
  }

  onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || this.labelGesture || this.audio.isDragging()) return;
    event.preventDefault();
    // Must be synchronous so iOS Safari allows audio in this gesture
    this.audio.unlockAudioSync();
    this.rect = this.elRef.nativeElement.getBoundingClientRect();
    const { angle, radius } = this.pointerAngle(event);
    // Measure the label itself because the rotor's bounding box changes as it spins.
    const labelRadius = this.label().nativeElement.offsetWidth / 2;
    if (radius <= labelRadius) {
      if (!this.audio.buffer()) return;
      this.labelGesture = {
        pointerId: event.pointerId,
        radius: labelRadius,
        angle: radius >= LABEL_CENTER_RADIUS ? angle : null,
      };
      this.elRef.nativeElement.setPointerCapture(event.pointerId);
      return;
    }
    if (this.audio.beginDrag(event.pointerId, angle, radius)) {
      this.scratchPointer = event.pointerId;
      this.elRef.nativeElement.setPointerCapture(event.pointerId);
    }
  }

  private readonly onPointerMove = (event: PointerEvent): void => {
    const gesture = this.labelGesture;
    if (gesture) {
      if (event.pointerId !== gesture.pointerId) return;
      const { angle, radius } = this.pointerAngle(event);
      if (radius > gesture.radius || radius < LABEL_CENTER_RADIUS) {
        gesture.angle = null;
        this.clearLabelBend();
        return;
      }
      const delta = normalizeAngleDelta(angle - (gesture.angle ?? angle));
      gesture.angle ??= angle;
      if (Math.abs(delta) < LABEL_ANGLE_STEP) return;
      gesture.angle = angle;
      this.audio.setLabelBend(delta > 0 ? 1 : -1);
      clearTimeout(this.labelIdleTimer);
      this.labelIdleTimer = setTimeout(() => this.clearLabelBend(), LABEL_BEND_IDLE_MS);
      return;
    }

    if (!this.audio.isDragging()) return;
    this.audio.unlockAudioSync();
    const { angle, radius } = this.pointerAngle(event);
    this.audio.updateDrag(event.pointerId, angle, radius);
  };

  onPointerUp(event: PointerEvent): void {
    this.audio.unlockAudioSync();
    const el = this.elRef.nativeElement;
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
    this.onLostCapture(event);
  }

  onLostCapture(event: PointerEvent): void {
    if (this.labelGesture?.pointerId === event.pointerId) {
      this.endLabelGesture();
      return;
    }
    if (this.scratchPointer === event.pointerId) {
      this.scratchPointer = null;
      this.audio.endDrag(event.pointerId);
      this.rect = null;
    }
  }

  protected cancelGesture(): void {
    this.endLabelGesture();
    const pointer = this.scratchPointer;
    this.scratchPointer = null;
    this.rect = null;
    if (pointer === null) return;
    this.audio.endDrag(pointer);
    const el = this.elRef.nativeElement;
    if (el.hasPointerCapture(pointer)) el.releasePointerCapture(pointer);
  }

  protected endLabelGesture(): void {
    if (!this.labelGesture) return;
    const { pointerId } = this.labelGesture;
    this.labelGesture = null;
    this.clearLabelBend();
    const el = this.elRef.nativeElement;
    if (el.hasPointerCapture(pointerId)) el.releasePointerCapture(pointerId);
  }

  private clearLabelBend(): void {
    clearTimeout(this.labelIdleTimer);
    this.labelIdleTimer = undefined;
    this.audio.setLabelBend(0);
  }
}
