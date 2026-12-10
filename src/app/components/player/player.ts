import { Component, inject, signal, ChangeDetectionStrategy, OnDestroy } from '@angular/core';
import { VinylComponent } from '../vinyl/vinyl';
import { PitchPanelComponent } from '../pitch-panel/pitch-panel';
import { ControlPanelComponent } from '../control-panel/control-panel';
import { PreferencesService } from '../../services/preferences.service';
import { AudioService } from '../../services/audio.service';
import { SettingsMenuComponent } from '../settings-menu/settings-menu';
import { PointerActionDirective } from '../../directives/pointer-action.directive';
import { TrackMenuComponent } from '../track-menu/track-menu';
import { AudioNoticeComponent } from '../audio-notice/audio-notice';
import { PitchBendComponent } from '../pitch-bend/pitch-bend';
import { isAudioFile } from '../../utils/audio-file';
import { ViewportFitDirective } from '../../directives/viewport-fit.directive';
import { ScreenAwakeService } from '../../services/screen-awake.service';

const AUDIO_NOTICE_KEY = 'vibeskrtch-audio-notice';
const LEGACY_AUDIO_NOTICE_KEY = 'vibeskratcher-audio-notice';

@Component({
  selector: 'app-player',
  templateUrl: './player.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [VinylComponent, PitchPanelComponent, ControlPanelComponent, SettingsMenuComponent, TrackMenuComponent, AudioNoticeComponent, PitchBendComponent, PointerActionDirective, ViewportFitDirective],
})
export class PlayerComponent implements OnDestroy {
  private readonly screenAwake = inject(ScreenAwakeService);
  protected readonly audio = inject(AudioService);
  protected readonly dragOver = signal(false);
  protected readonly dropError = signal('');
  private dragDepth = 0;
  private readonly cancelDrop = () => { this.dragDepth = 0; this.dragOver.set(false); };

  protected onDragEnter(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    this.dragDepth++;
    this.dragOver.set(true);
    this.dropError.set('');
  }

  protected onDragOver(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
  }

  protected onDragLeave(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.stopPropagation();
    this.dragDepth = Math.max(0, this.dragDepth - 1);
    if (!this.dragDepth) this.dragOver.set(false);
  }

  protected async onDrop(event: DragEvent): Promise<void> {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.stopPropagation();
    this.cancelDrop();
    const files = event.dataTransfer.files;
    if (files.length !== 1 || !isAudioFile(files[0])) {
      this.dropError.set('Drop one audio file (MP3, WAV, FLAC, M4A, OGG or another supported audio format).');
      return;
    }
    this.dropError.set('');
    this.menuOpen.set(false);
    this.trackMenuOpen.set(false);
    this.audio.unlockAudioSync();
    await this.audio.loadTrack(files[0]);
  }

  protected rejectDrop(event: DragEvent): void {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'none';
    if (event.type === 'drop') this.cancelDrop();
  }

  private readonly preventMobileZoom = (event: Event): void => {
    if (!window.matchMedia('(max-width: 920px)').matches) return;
    if (event.type === 'touchstart' && (event as TouchEvent).touches.length < 2) return;
    if (event.cancelable) event.preventDefault();
  };

  constructor() {
    window.addEventListener('blur', this.cancelDrop);
    window.addEventListener('dragend', this.cancelDrop);
    try {
      // Migrate the pre-1.7.1 key so returning users don't see the notice again.
      if (localStorage.getItem(LEGACY_AUDIO_NOTICE_KEY) === 'seen') {
        localStorage.setItem(AUDIO_NOTICE_KEY, 'seen');
        localStorage.removeItem(LEGACY_AUDIO_NOTICE_KEY);
      }
      this.showAudioNotice.set(localStorage.getItem(AUDIO_NOTICE_KEY) !== 'seen');
    } catch {
      this.showAudioNotice.set(true);
    }
    document.addEventListener('gesturestart', this.preventMobileZoom, { passive: false });
    document.addEventListener('gesturechange', this.preventMobileZoom, { passive: false });
    document.addEventListener('dblclick', this.preventMobileZoom, { passive: false });
  }

  ngOnDestroy(): void {
    window.removeEventListener('blur', this.cancelDrop);
    window.removeEventListener('dragend', this.cancelDrop);
    document.removeEventListener('gesturestart', this.preventMobileZoom);
    document.removeEventListener('gesturechange', this.preventMobileZoom);
    document.removeEventListener('dblclick', this.preventMobileZoom);
  }

  protected toggleMenu(): void {
    this.trackMenuOpen.set(false);
    this.menuOpen.update((value) => !value);
  }
  protected toggleTrackMenu(): void {
    this.menuOpen.set(false);
    this.trackMenuOpen.update((value) => !value);
  }

  protected dismissAudioNotice(): void {
    this.showAudioNotice.set(false);
    try { localStorage.setItem(AUDIO_NOTICE_KEY, 'seen'); } catch {}
  }
  protected readonly preferences = inject(PreferencesService);
  protected readonly menuOpen = signal(false);
  protected readonly trackMenuOpen = signal(false);
  protected readonly showAudioNotice = signal(false);
}
