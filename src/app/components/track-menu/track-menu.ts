import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { AudioService } from '../../services/audio.service';
import { PointerActionDirective } from '../../directives/pointer-action.directive';

@Component({
  selector: 'app-track-menu',
  templateUrl: './track-menu.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PointerActionDirective],
  host: { class: 'contents', '(document:keydown.escape)': 'closed.emit()' },
})
export class TrackMenuComponent {
  readonly closed = output<void>();
  private readonly audio = inject(AudioService);

  protected async onFileChange(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.audio.unlockAudioSync();
    this.closed.emit();
    await this.audio.loadTrack(file);
  }

  protected async loadDemo(): Promise<void> {
    this.audio.unlockAudioSync();
    this.closed.emit();
    await this.audio.loadDemoTrack();
  }
}
