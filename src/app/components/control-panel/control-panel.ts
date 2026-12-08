import { Component, inject, ChangeDetectionStrategy, OnDestroy } from '@angular/core';
import { AudioService } from '../../services/audio.service';
import { CueService } from '../../services/cue.service';
import { PreferencesService } from '../../services/preferences.service';
import { TrackAnalysisService } from '../../services/track-analysis.service';
import { formatTime } from '../../utils/format.utils';
import { WaveformComponent } from '../waveform/waveform';
import { PointerActionDirective } from '../../directives/pointer-action.directive';

@Component({
  selector: 'app-control-panel',
  templateUrl: './control-panel.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [WaveformComponent, PointerActionDirective],
  host: { '(window:blur)': 'releaseMute(); cues.onPointerUp()' },
})
export class ControlPanelComponent implements OnDestroy {
  private mutePointer: number | null = null;

  holdMute(event: PointerEvent): void {
    if (this.mutePointer !== null || event.button !== 0) return;
    event.preventDefault();
    this.mutePointer = event.pointerId;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.audio.setMuted(true);
  }

  endMute(event: PointerEvent): void {
    if (event.pointerId === this.mutePointer) this.releaseMute();
  }

  releaseMute(): void {
    this.mutePointer = null;
    this.audio.setMuted(false);
  }

  muteKey(event: KeyboardEvent, held: boolean): void {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    this.audio.setMuted(held);
  }

  ngOnDestroy(): void {
    this.releaseMute();
  }
  protected readonly audio = inject(AudioService);
  protected readonly cues = inject(CueService);
  protected readonly preferences = inject(PreferencesService);
  protected readonly analysis = inject(TrackAnalysisService);
  protected readonly formatTime = formatTime;

  togglePlay(): void {
    try {
      this.audio.togglePlayback();
    } catch {
      // browser blocked audio — trackStatus is set inside the service
    }
  }

  activateCue(index: number): void {
    this.cues.onPointerUp();
    this.cues.press(index);
  }
}
