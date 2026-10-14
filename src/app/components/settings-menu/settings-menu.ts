import { ChangeDetectionStrategy, Component, inject, output } from '@angular/core';
import { AudioService } from '../../services/audio.service';
import { PreferencesService } from '../../services/preferences.service';
import { PointerActionDirective } from '../../directives/pointer-action.directive';
import { Router } from '@angular/router';
import { APP_VERSION } from '../../app.version';

@Component({
  selector: 'app-settings-menu',
  templateUrl: './settings-menu.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [PointerActionDirective],
  host: { class: 'contents', '(document:keydown.escape)': 'closed.emit()' },
})
export class SettingsMenuComponent {
  protected readonly version = APP_VERSION;
  private readonly router = inject(Router);

  protected openWhatsNew(): void {
    this.closed.emit();
    void this.router.navigateByUrl('/whats-new');
  }
  readonly closed = output<void>();
  protected readonly audio = inject(AudioService);
  protected readonly preferences = inject(PreferencesService);
  protected readonly themes = [
    { value: 'light', label: 'Light' },
    { value: 'dark', label: 'Dark' },
    { value: 'system', label: 'System' },
  ] as const;

  protected async onFileChange(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.audio.unlockAudioSync();
    this.closed.emit();
    await this.audio.loadTrack(file);
    input.value = '';
  }

  protected async loadDemo(): Promise<void> {
    this.audio.unlockAudioSync();
    this.closed.emit();
    await this.audio.loadDemoTrack();
  }
}
