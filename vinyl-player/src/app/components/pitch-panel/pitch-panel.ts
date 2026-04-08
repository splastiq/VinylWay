import { Component, ElementRef, ViewChild, inject, signal } from '@angular/core';
import { AudioService } from '../../services/audio.service';

@Component({
  selector: 'app-pitch-panel',
  template: `
    <div class="pitch-panel" [class.pitch-panel--collapsed]="collapsed()">
      <div class="pitch-panel__header">
        <p class="pitch-panel__title">Pitch</p>
        <button
          class="pitch-toggle-btn"
          type="button"
          [attr.aria-label]="collapsed() ? 'Показать питч-слайдер' : 'Скрыть питч-слайдер'"
          (click)="collapsed.update(v => !v)"
        >
          <i [class]="collapsed() ? 'bi bi-eye-slash' : 'bi bi-eye'"></i>
        </button>
      </div>

      <div class="pitch-slider-wrap">
        <div
          #pitchTrack
          class="pitch-track"
          role="slider"
          tabindex="0"
          aria-label="Pitch control"
          aria-valuemin="-16"
          aria-valuemax="16"
          [attr.aria-valuenow]="audio.pitchAriaValue()"
          [attr.aria-valuetext]="audio.pitchAriaText()"
          (pointerdown)="onPitchDown($event)"
          (pointermove)="onPitchMove($event)"
          (pointerup)="onPitchUp($event)"
          (pointercancel)="onPitchUp($event)"
          (keydown)="onPitchKey($event)"
        >
          <span class="pitch-track__center" aria-hidden="true"></span>
          <span
            class="pitch-track__thumb"
            [style.top.%]="audio.pitchThumbTop()"
            aria-hidden="true"
          ></span>
        </div>
        <div class="pitch-scale" aria-hidden="true">
          <span>-</span>
          <span>0</span>
          <span>+</span>
        </div>
      </div>

      <p class="pitch-value">{{ audio.pitchText() }}</p>
    </div>
  `,
})
export class PitchPanelComponent {
  protected readonly audio = inject(AudioService);
  readonly collapsed = signal(false);

  @ViewChild('pitchTrack') private trackRef!: ElementRef<HTMLElement>;

  onPitchDown(event: PointerEvent): void {
    const el = this.trackRef.nativeElement;
    el.setPointerCapture(event.pointerId);
    this.audio.beginPitchDrag(event.pointerId, event.clientY, el);
  }

  onPitchMove(event: PointerEvent): void {
    this.audio.updatePitchDrag(event.pointerId, event.clientY, this.trackRef.nativeElement);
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
      case 'ArrowUp':   event.preventDefault(); this.audio.setPitchPercent(current - step); break;
      case 'ArrowDown': event.preventDefault(); this.audio.setPitchPercent(current + step); break;
      case 'Home':      event.preventDefault(); this.audio.setPitchPercent(-16); break;
      case 'End':       event.preventDefault(); this.audio.setPitchPercent(16);  break;
      case '0':         event.preventDefault(); this.audio.setPitchPercent(0);   break;
    }
  }
}
