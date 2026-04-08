import { Component, inject, signal } from '@angular/core';
import { AudioService } from '../../services/audio.service';

@Component({
  selector: 'app-control-panel',
  template: `
    <div class="control-panel">
      <div class="source-row">
        <label class="file-picker" title="Загрузить трек">
          <i class="bi bi-folder2-open"></i>
          <input type="file" accept="audio/*" (change)="onFileChange($event)" />
        </label>
        <button class="ghost-btn" type="button" title="Демо-трек" (click)="loadDemo()">
          <i class="bi bi-music-note-beamed"></i>
        </button>
      </div>

      <div class="buttons-row">
        <button
          class="primary-btn"
          type="button"
          title="Play"
          [disabled]="!audio.buffer()"
          (click)="togglePlay()"
        >
          <i [class]="audio.isPlaying() ? 'bi bi-pause-fill' : 'bi bi-play-fill'"></i>
        </button>
        <button
          class="ghost-btn"
          type="button"
          title="К началу"
          [disabled]="!audio.buffer()"
          (click)="audio.rewindToStart()"
        >
          <i class="bi bi-skip-start-fill"></i>
        </button>
      </div>

      <div class="track-meta">
        <p class="track-name">{{ audio.trackName() }}</p>
        <p class="track-state">{{ audio.trackStatus() }}</p>
      </div>

      <div class="progress-block">
        <div class="time-row">
          <span>{{ audio.currentTimeText() }}</span>
          <span>{{ audio.durationText() }}</span>
        </div>
        <div class="progress-rail" aria-hidden="true">
          <div class="progress-fill" [style.width.%]="audio.progress()"></div>
        </div>
      </div>

      <!-- DEBUG PANEL — удали после диагностики -->
      <div style="margin-top:1rem">
        <button class="ghost-btn" type="button" style="font-size:0.75rem;padding:0.4rem 0.8rem" (click)="showDebug()">
          🔍 Debug
        </button>
        @if (debugInfo()) {
          <pre style="margin-top:0.5rem;font-size:0.7rem;color:var(--text-soft);white-space:pre-wrap;line-height:1.6">{{ debugInfo() }}</pre>
        }
      </div>
    </div>
  `,
})
export class ControlPanelComponent {
  protected readonly audio = inject(AudioService);
  protected readonly debugInfo = signal('');

  async onFileChange(event: Event): Promise<void> {
    const [file] = (event.target as HTMLInputElement).files ?? [];
    if (!file) return;
    await this.audio.loadTrack(file);
  }

  async loadDemo(): Promise<void> {
    this.audio.unlockAudioSync(); // sync unlock before any await
    await this.audio.loadDemoTrack();
  }

  showDebug(): void {
    this.debugInfo.set(this.audio.getDebugInfo());
  }

  async togglePlay(): Promise<void> {
    this.audio.unlockAudioSync(); // sync unlock before any await
    try {
      await this.audio.togglePlayback();
    } catch {
      // browser blocked audio — trackStatus is set inside the service
    }
  }
}
