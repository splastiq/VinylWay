import {
  Component,
  ElementRef,
  ViewChild,
  inject,
  input,
  computed,
  ChangeDetectionStrategy,
} from '@angular/core';
import { AudioService } from '../../services/audio.service';
import { PointerActionDirective } from '../../directives/pointer-action.directive';

@Component({
  selector: 'app-pitch-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './pitch-panel.html',
  imports: [PointerActionDirective],
})
export class PitchPanelComponent {
  protected readonly audio = inject(AudioService);
  readonly pitchRange = this.audio.pitchRange;
  readonly layout = input<'side' | 'bottom'>('side');
  protected readonly ticks = [10, 20, 30, 40, 60, 70, 80, 90];
  protected stepPitch(direction: -1 | 1): void {
    this.audio.setPitchPercent(Math.round((this.audio.pitchPercent() + direction * 0.1) * 10) / 10);
  }

  @ViewChild('pitchTrack') private trackRef!: ElementRef<HTMLElement>;
  private tapStart: { id: number; x: number; y: number; time: number } | null = null;
  private lastTap: { x: number; y: number; time: number } | null = null;

  protected readonly wrapperClass = computed(() =>
    this.layout() === 'bottom'
      ? 'group is-horizontal flex items-center gap-4 px-4 py-[0.6rem] rounded-[0.8rem] bg-black/5 dark:bg-black/[0.18] border border-black/10 dark:border-white/[0.06] text-slate-600 dark:text-[rgba(244,239,229,0.72)]'
      : 'group grid justify-items-center gap-[0.85rem] text-slate-600 dark:text-[rgba(244,239,229,0.72)]',
  );

  protected readonly sliderWrapClass = computed(() =>
    this.layout() === 'bottom'
      ? 'flex flex-1 items-center gap-2'
      : 'flex items-stretch gap-[0.8rem]',
  );

  onPitchDown(event: PointerEvent): void {
    if (this.tapStart) return;
    this.tapStart = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      time: performance.now(),
    };
    const el = this.trackRef.nativeElement;
    el.setPointerCapture(event.pointerId);
    const isH = this.layout() === 'bottom';
    this.audio.beginPitchDrag(event.pointerId, isH ? event.clientX : event.clientY, el, isH);
  }

  onPitchMove(event: PointerEvent): void {
    if (
      this.tapStart?.id === event.pointerId &&
      Math.hypot(event.clientX - this.tapStart.x, event.clientY - this.tapStart.y) > 8
    ) {
      this.lastTap = null;
      this.tapStart.time = -Infinity;
    }
    const isH = this.layout() === 'bottom';
    this.audio.updatePitchDrag(
      event.pointerId,
      isH ? event.clientX : event.clientY,
      this.trackRef.nativeElement,
      isH,
    );
  }

  onPitchUp(event: PointerEvent): void {
    if (this.tapStart?.id !== event.pointerId) return;
    const start = this.tapStart;
    this.tapStart = null;
    const el = this.trackRef.nativeElement;
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
    this.audio.endPitchDrag(event.pointerId);
    const now = performance.now();
    if (
      event.type === 'pointerup' &&
      now - start.time < 250 &&
      Math.hypot(event.clientX - start.x, event.clientY - start.y) <= 8
    ) {
      if (
        this.lastTap &&
        now - this.lastTap.time < 350 &&
        Math.hypot(event.clientX - this.lastTap.x, event.clientY - this.lastTap.y) <= 24
      ) {
        this.audio.setPitchPercent(0);
        this.lastTap = null;
      } else {
        this.lastTap = { x: event.clientX, y: event.clientY, time: now };
      }
    } else {
      this.lastTap = null;
    }
  }

  onPitchKey(event: KeyboardEvent): void {
    const step = event.shiftKey ? 1 : 0.1;
    const current = this.audio.pitchPercent();
    switch (event.key) {
      case 'ArrowUp':
      case 'ArrowLeft':
        event.preventDefault();
        this.audio.setPitchPercent(current - step);
        break;
      case 'ArrowDown':
      case 'ArrowRight':
        event.preventDefault();
        this.audio.setPitchPercent(current + step);
        break;
      case 'Home':
        event.preventDefault();
        this.audio.setPitchPercent(-this.pitchRange());
        break;
      case 'End':
        event.preventDefault();
        this.audio.setPitchPercent(this.pitchRange());
        break;
      case '0':
        event.preventDefault();
        this.audio.setPitchPercent(0);
        break;
    }
  }
}
