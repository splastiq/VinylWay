import { Directive, input, output } from '@angular/core';

@Directive({
  selector: 'button[appPointerAction]',
  host: {
    '[style.touch-action]': '"none"',
    '(pointerdown)': 'onDown($event)',
    '(pointerup)': 'onUp($event)',
    '(pointercancel)': 'cancel($event)',
    '(lostpointercapture)': 'cancel($event)',
    '(window:blur)': 'reset()',
    '(click)': 'onClick($event)',
  },
})
export class PointerActionDirective {
  readonly activateOnRelease = input(false);
  readonly activated = output<void>();
  private pointerId: number | null = null;

  onDown(event: PointerEvent): void {
    if (event.button !== 0 || this.pointerId !== null) return;
    event.preventDefault();
    this.pointerId = event.pointerId;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    if (!this.activateOnRelease()) this.activated.emit();
  }

  onUp(event: PointerEvent): void {
    if (event.pointerId !== this.pointerId) return;
    this.reset();
    if (this.activateOnRelease()) this.activated.emit();
  }

  cancel(event: PointerEvent): void {
    if (event.pointerId === this.pointerId) this.reset();
  }

  reset(): void { this.pointerId = null; }

  onClick(event: MouseEvent): void {
    // Keep keyboard and assistive activation; ignore the follow-up pointer click.
    if (event.detail === 0) this.activated.emit();
  }
}
