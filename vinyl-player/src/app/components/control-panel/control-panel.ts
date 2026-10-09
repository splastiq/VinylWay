import { Component, inject, ChangeDetectionStrategy } from '@angular/core';
import { AudioService } from '../../services/audio.service';
import { CueService } from '../../services/cue.service';
import { formatTime } from '../../utils/format.utils';
import { WaveformComponent } from '../waveform/waveform';

@Component({
  selector: 'app-control-panel',
  templateUrl: './control-panel.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [WaveformComponent],
})
export class ControlPanelComponent {
  protected readonly audio = inject(AudioService);
  protected readonly cues = inject(CueService);
  protected readonly formatTime = formatTime;

  async onFileChange(event: Event): Promise<void> {
    const [file] = (event.target as HTMLInputElement).files ?? [];
    if (!file) return;
    await this.audio.loadTrack(file);
  }

  async loadDemo(): Promise<void> {
    this.audio.unlockAudioSync();
    await this.audio.loadDemoTrack();
  }

  async togglePlay(): Promise<void> {
    this.audio.unlockAudioSync();
    try {
      await this.audio.togglePlayback();
    } catch {
      // browser blocked audio — trackStatus is set inside the service
    }
  }
}
