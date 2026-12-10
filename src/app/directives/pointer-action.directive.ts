import { Directive, OnDestroy, input, output } from '@angular/core';

@Directive({
  selector: 'button[appPointerAction]',
  host: {
    '[style.touch-action]': '"none"',
    '(pointerdown)': 'onDown($event)',
    '(pointerup)': 'onUp($event)',
    '(pointercancel)': 'cancel($event)',
    '(lostpointercapture)': 'cancel($event)',
    '(window:blur)': 'reset()',
    '(blur)': 'reset()',
    '(click)': 'onClick($event)',
    '(keydown)': 'onKey($event, true)',
    '(keyup)': 'onKey($event, false)',
    '(contextmenu)': '$event.preventDefault()',
  },
})
export class PointerActionDirective implements OnDestroy {
  readonly activateOnRelease = input(false);
  readonly longPress = input(false);
  readonly longPressed = output<void>();
  readonly activated = output<void>();
  private pointerId: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private held = false;
  private keyboard = false;

  private startHold(): void {
    this.held = false;
    if (this.longPress()) this.timer = setTimeout(() => {
      this.held = true;
      this.longPressed.emit();
    }, 500);
  }

  onDown(event: PointerEvent): void {
    if (event.button !== 0 || this.pointerId !== null) return;
    event.preventDefault();
    this.pointerId = event.pointerId;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.startHold();
    if (!this.activateOnRelease()) this.activated.emit();
  }

  onUp(event: PointerEvent): void {
    if (event.pointerId !== this.pointerId) return;
    const held = this.held;
    this.reset();
    if (this.activateOnRelease() && !held) this.activated.emit();
  }

  cancel(event: PointerEvent): void {
    if (event.pointerId === this.pointerId) this.reset();
  }

  reset(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.pointerId = null;
    this.keyboard = false;
    this.held = false;
  }

  onKey(event: KeyboardEvent, down: boolean): void {
    if (!this.longPress() || (event.key !== ' ' && event.key !== 'Enter')) return;
    event.preventDefault();
    if (down) {
      if (event.repeat || this.keyboard) return;
      this.keyboard = true;
      this.startHold();
    } else if (this.keyboard) {
      const held = this.held;
      this.reset();
      if (!held) this.activated.emit();
    }
  }

  ngOnDestroy(): void { this.reset(); }

  onClick(event: MouseEvent): void {
    // Keep keyboard and assistive activation; ignore the follow-up pointer click.
    if (event.detail === 0) this.activated.emit();
  }
}
