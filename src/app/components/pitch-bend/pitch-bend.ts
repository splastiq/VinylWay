import { ChangeDetectionStrategy, Component, OnDestroy, inject, input, signal } from '@angular/core';
import { AudioService } from '../../services/audio.service';

@Component({
  selector: 'app-pitch-bend',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:blur)': 'release()' },
  template: `
    <button type="button"
      class="flex h-11 w-11 touch-none select-none items-center justify-center border-0 bg-transparent text-2xl leading-none text-neutral-600 outline-none focus-visible:ring-2 focus-visible:ring-orange-500 disabled:opacity-40 aria-pressed:text-orange-600 dark:text-neutral-400 dark:aria-pressed:text-orange-400"
      [disabled]="!audio.buffer()" [attr.aria-pressed]="held()"
      [attr.aria-label]="direction() === -1 ? 'Hold to slow down by 8 percent' : 'Hold to speed up by 8 percent'"
      (pointerdown)="onDown($event)" (pointerup)="onUp($event)"
      (pointercancel)="onUp($event)" (lostpointercapture)="onUp($event)"
      (keydown)="onKey($event, true)" (keyup)="onKey($event, false)"
      (blur)="release()" (contextmenu)="$event.preventDefault()">
      {{ direction() === -1 ? '−' : '+' }}
    </button>
  `,
})
export class PitchBendComponent implements OnDestroy {
  readonly direction = input.required<-1 | 1>();
  protected readonly audio = inject(AudioService);
  protected readonly held = signal(false);
  private pointer: number | null = null;
  private keyboard = false;

  protected onDown(event: PointerEvent): void {
    if (event.button !== 0 || this.pointer !== null) return;
    event.preventDefault();
    this.pointer = event.pointerId;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.update();
    this.audio.unlockAudioSync();
  }

  protected onUp(event: PointerEvent): void {
    if (this.pointer !== event.pointerId) return;
    this.pointer = null;
    this.update();
  }

  protected onKey(event: KeyboardEvent, pressed: boolean): void {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    this.keyboard = pressed;
    this.update();
    if (pressed) this.audio.unlockAudioSync();
  }

  private update(): void {
    const held = this.pointer !== null || this.keyboard;
    this.held.set(held);
    this.audio.setPitchBend(this.direction(), held);
  }

  protected release(): void {
    this.pointer = null;
    this.keyboard = false;
    this.update();
  }

  ngOnDestroy(): void { this.release(); }
}
