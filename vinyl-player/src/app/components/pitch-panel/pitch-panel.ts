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
import { PITCH_RANGE_PERCENT } from '../../services/audio.constants';

@Component({
  selector: 'app-pitch-panel',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './pitch-panel.html',
})
export class PitchPanelComponent {
  protected readonly audio = inject(AudioService);
  readonly pitchRange = PITCH_RANGE_PERCENT;
  readonly layout = input<'side' | 'bottom'>('side');

  @ViewChild('pitchTrack') private trackRef!: ElementRef<HTMLElement>;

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
    const el = this.trackRef.nativeElement;
    el.setPointerCapture(event.pointerId);
    const isH = this.layout() === 'bottom';
    this.audio.beginPitchDrag(event.pointerId, isH ? event.clientX : event.clientY, el, isH);
  }

  onPitchMove(event: PointerEvent): void {
    const isH = this.layout() === 'bottom';
    this.audio.updatePitchDrag(
      event.pointerId,
      isH ? event.clientX : event.clientY,
      this.trackRef.nativeElement,
      isH,
    );
  }

  onPitchUp(event: PointerEvent): void {
    const el = this.trackRef.nativeElement;
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
    this.audio.endPitchDrag(event.pointerId);
  }

  onPitchKey(event: KeyboardEvent): void {
    const step = event.shiftKey ? 1 : 0.5;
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
        this.audio.setPitchPercent(-this.pitchRange);
        break;
      case 'End':
        event.preventDefault();
        this.audio.setPitchPercent(this.pitchRange);
        break;
      case '0':
        event.preventDefault();
        this.audio.setPitchPercent(0);
        break;
    }
  }
}
