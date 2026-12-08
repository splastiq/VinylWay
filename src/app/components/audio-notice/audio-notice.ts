import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, ViewChild, output } from '@angular/core';
import { PointerActionDirective } from '../../directives/pointer-action.directive';

@Component({
  selector: 'app-audio-notice',
  imports: [PointerActionDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog aria-labelledby="audio-notice-title" aria-describedby="audio-notice-description"
      class="m-auto max-h-[calc(100dvh_-_env(safe-area-inset-top,0px)_-_env(safe-area-inset-bottom,0px)_-_2rem)] w-[calc(100%_-_2rem)] max-w-sm overflow-y-auto overscroll-contain rounded-2xl border border-black/10 bg-[#f5f1e9] p-6 font-display text-neutral-900 shadow-2xl backdrop:bg-black/60 dark:border-white/10 dark:bg-[#282828] dark:text-neutral-100"
      (cancel)="dismissed.emit()">
      <h2 id="audio-notice-title" class="mb-3 text-lg font-bold">Before you press Play</h2>
      <p id="audio-notice-description" class="text-sm leading-relaxed">On iPhone, turn off Silent Mode using the physical switch or Action button if it is enabled. Turn up your media volume, then press Play.</p>
      <button type="button" autofocus class="mt-5 min-h-11 w-full rounded-xl border border-black/10 bg-black/5 px-4 font-medium outline-none focus-visible:ring-2 focus-visible:ring-orange-500 dark:border-white/10 dark:bg-white/5" appPointerAction (activated)="dismissed.emit()">Got it</button>
    </dialog>
  `,
})
export class AudioNoticeComponent implements AfterViewInit {
  readonly dismissed = output<void>();
  @ViewChild('dialog', { static: true }) private dialog!: ElementRef<HTMLDialogElement>;

  ngAfterViewInit(): void {
    this.dialog.nativeElement.showModal();
  }
}
