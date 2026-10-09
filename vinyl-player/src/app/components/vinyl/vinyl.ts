import { Component, ElementRef, inject, ChangeDetectionStrategy } from '@angular/core';
import { AudioService } from '../../services/audio.service';

@Component({
  selector: 'button[app-vinyl]',
  templateUrl: './vinyl.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  host: {
    class:
      'outline outline-2 -outline-offset-2 outline-neutral-500/50 dark:outline-neutral-400/50 ' +
      'relative w-[var(--disc-size)] h-[var(--disc-size)] portrait:shrink-0 border-0 p-0 rounded-full cursor-grab touch-none select-none [background:radial-gradient(circle_at_50%_50%,rgba(255,255,255,0.12),transparent_12%),repeating-radial-gradient(circle_at_center,rgba(255,255,255,0.04)_0_2px,rgba(0,0,0,0.16)_2px_4px),radial-gradient(circle_at_35%_30%,rgba(255,255,255,0.18),transparent_16%),radial-gradient(circle_at_center,#191919_0_33%,#0c0c0c_62%,#020202_100%)] shadow-[inset_0_0_0_2px_rgba(255,255,255,0.04),inset_0_-18px_32px_rgba(0,0,0,0.42),0_24px_54px_rgba(0,0,0,0.42)] transition-shadow duration-[160ms] active:cursor-grabbing [&.is-touching]:cursor-grabbing active:shadow-[inset_0_0_0_2px_rgba(255,255,255,0.04),inset_0_-18px_32px_rgba(0,0,0,0.42),0_30px_70px_rgba(255,123,61,0.18)] [&.is-touching]:shadow-[inset_0_0_0_2px_rgba(255,255,255,0.04),inset_0_-18px_32px_rgba(0,0,0,0.42),0_30px_70px_rgba(255,123,61,0.18)]',
    '[class.is-touching]': 'audio.isDragging()',
    '[style.transform]': '"rotate(" + audio.visualRotation() + "deg)"',
    '(pointerdown)': 'onPointerDown($event)',
    '(touchstart)': 'audio.unlockAudioSync()',
    '(touchend)': 'audio.unlockAudioSync()',
    '(click)': 'audio.unlockAudioSync()',
    '(pointermove)': 'onPointerMove($event)',
    '(pointerup)': 'onPointerUp($event)',
    '(pointercancel)': 'onPointerUp($event)',
    '(lostpointercapture)': 'onLostCapture($event)',
  },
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
    if (!this.audio.isDragging()) return;
    this.audio.unlockAudioSync();
    const { angle, radius } = this.pointerAngle(event);
    this.audio.updateDrag(event.pointerId, angle, radius);
  }

  onPointerUp(event: PointerEvent): void {
    this.audio.unlockAudioSync();
    const el = this.elRef.nativeElement;
    if (el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
    this.audio.endDrag(event.pointerId);
  }

  onLostCapture(event: PointerEvent): void {
    this.audio.endDrag(event.pointerId);
  }
}
