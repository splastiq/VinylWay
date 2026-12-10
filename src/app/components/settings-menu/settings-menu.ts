import { ChangeDetectionStrategy, Component, inject, output, signal } from '@angular/core';
import { AudioService } from '../../services/audio.service';
import { PreferencesService } from '../../services/preferences.service';
import { PointerActionDirective } from '../../directives/pointer-action.directive';
import { Router } from '@angular/router';
import { APP_VERSION } from '../../app.version';
import { ACCENTS } from '../../utils/accent';
import { TrackAnalysisService } from '../../services/track-analysis.service';
import { layoutDiagnostics } from '../../utils/layout-diagnostics';
import { ScreenAwakeService } from '../../services/screen-awake.service';

@Component({
  selector: 'app-settings-menu',
  templateUrl: './settings-menu.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [PointerActionDirective],
  host: { class: 'contents', '(document:keydown.escape)': 'closed.emit()' },
})
export class SettingsMenuComponent {
  protected readonly version = APP_VERSION;
  protected readonly accents = ACCENTS;
  protected readonly screenAwake = inject(ScreenAwakeService);
  protected readonly layoutReport = signal('');
  protected inspectLayout(): void {
    this.layoutReport.set(this.layoutReport() ? '' : layoutDiagnostics());
  }
  private readonly analysis = inject(TrackAnalysisService);
  protected setLoopLength(beats: number): void {
    this.preferences.setLoopBeats(beats);
    this.audio.resizeRegionLoop(this.analysis.analysis()?.bpm, beats);
  }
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

}
