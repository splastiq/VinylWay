import {
  Component,
  inject,
  ElementRef,
  viewChild,
  effect,
  OnDestroy,
  afterNextRender,
  ChangeDetectionStrategy,
} from '@angular/core';
import WaveSurfer from 'wavesurfer.js';
import { AudioService } from '../../services/audio.service';
import { CueService } from '../../services/cue.service';
import { PreferencesService } from '../../services/preferences.service';

@Component({
  selector: 'app-waveform',
  changeDetection: ChangeDetectionStrategy.Eager,
  templateUrl: './waveform.html',
})
export class WaveformComponent implements OnDestroy {
  protected readonly audio = inject(AudioService);
  protected readonly cues = inject(CueService);
  private readonly preferences = inject(PreferencesService);
  private readonly waveEl = viewChild.required<ElementRef<HTMLDivElement>>('wave');
  private ws: WaveSurfer | null = null;
  private wsLoaded = false;

  private loadBuffer(buf: AudioBuffer): void {
    if (!this.ws) return;
    this.wsLoaded = false;
    this.ws.setTime(0);
    const channelData: Float32Array[] = Array.from({ length: buf.numberOfChannels }, (_, i) =>
      buf.getChannelData(i),
    );
    this.ws.load('', channelData, buf.duration);
  }

  constructor() {
    afterNextRender(() => {
      this.ws = WaveSurfer.create({
        container: this.waveEl().nativeElement,
        waveColor: this.preferences.isDark() ? 'rgba(255,255,255,0.28)' : 'rgba(15,23,42,0.35)',
        progressColor: '#ff7b3d',
        cursorColor: 'rgba(255, 153, 88, 0.85)',
        cursorWidth: 2,
        height: 64,
        barWidth: 2,
        barGap: 0,
        barRadius: 0,
        interact: false,
        normalize: true,
      });

      this.ws.on('ready', () => {
        this.wsLoaded = true;
        this.ws?.setTime(this.audio.playhead());
      });

      const buf = this.audio.buffer();
      if (buf) this.loadBuffer(buf);
    });

    effect(() => {
      const dark = this.preferences.isDark();
      this.ws?.setOptions({ waveColor: dark ? 'rgba(255,255,255,0.28)' : 'rgba(15,23,42,0.35)' });
    });

    effect(() => {
      const buf = this.audio.buffer();
      if (!buf || !this.ws) return;
      this.loadBuffer(buf);
    });

    effect(() => {
      const t = this.audio.playhead();
      if (!this.ws || !this.wsLoaded) return;
      this.ws.setTime(t);
    });
  }

  seek(event: MouseEvent): void {
    if (!this.ws || !this.wsLoaded || !this.audio.buffer()) return;
    const el = this.waveEl().nativeElement;
    const rect = el.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / rect.width;
    const time = ratio * this.audio.duration();
    this.audio.seekTo(Math.max(0, Math.min(time, this.audio.duration())));
  }

  ngOnDestroy(): void {
    this.ws?.destroy();
  }
}
