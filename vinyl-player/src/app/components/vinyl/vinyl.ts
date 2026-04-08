import { Component, ElementRef, inject } from '@angular/core';
import { AudioService } from '../../services/audio.service';

@Component({
  selector: 'button[app-vinyl]',
  host: {
    class: 'vinyl',
    'touch-action': 'none',
    '[class.is-touching]': 'audio.isDragging()',
    '[style.transform]': '"rotate(" + audio.visualRotation() + "deg)"',
    '(pointerdown)': 'onPointerDown($event)',
    '(pointermove)': 'onPointerMove($event)',
    '(pointerup)': 'onPointerUp($event)',
    '(pointercancel)': 'onPointerUp($event)',
    '(lostpointercapture)': 'onLostCapture($event)',
  },
  template: `
    <span class="vinyl__grooves" aria-hidden="true"></span>
    <span class="vinyl__label" aria-hidden="true">
      <span class="vinyl__label-ring"></span>
      <span class="vinyl__spindle"></span>
    </span>
  `,
})
export class VinylComponent {
  protected readonly audio = inject(AudioService);
  private readonly elRef = inject(ElementRef<HTMLButtonElement>);

  private pointerAngle(event: PointerEvent): { angle: number; radius: number } {
    const rect = this.elRef.nativeElement.getBoundingClientRect();
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    return { angle: Math.atan2(dy, dx), radius: Math.hypot(dx, dy) };
  }

  onPointerDown(event: PointerEvent): void {
    // Must be synchronous so iOS Safari allows audio in this gesture
    this.audio.unlockAudioSync();
    const { angle, radius } = this.pointerAngle(event);
    if (this.audio.beginDrag(event.pointerId, angle, radius)) {
      this.elRef.nativeElement.setPointerCapture(event.pointerId);
    }
  }

  onPointerMove(event: PointerEvent): void {
    const { angle, radius } = this.pointerAngle(event);
    this.audio.updateDrag(event.pointerId, angle, radius);
  }

  onPointerUp(event: PointerEvent): void {
    const el = this.elRef.nativeElement;
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
    this.audio.endDrag(event.pointerId);
  }

  onLostCapture(event: PointerEvent): void {
    this.audio.endDrag(event.pointerId);
  }
}
