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

const AUDIO_NOTICE_KEY = 'vibeskrtch-audio-notice';
const LEGACY_AUDIO_NOTICE_KEY = 'vibeskratcher-audio-notice';

@Component({
  selector: 'app-player',
  templateUrl: './player.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [VinylComponent, PitchPanelComponent, ControlPanelComponent, SettingsMenuComponent, TrackMenuComponent, AudioNoticeComponent, PitchBendComponent, PointerActionDirective],
})
export class PlayerComponent implements OnDestroy {
  protected readonly audio = inject(AudioService);

  private readonly preventMobileZoom = (event: Event): void => {
    if (!window.matchMedia('(max-width: 920px)').matches) return;
    if (event.type === 'touchstart' && (event as TouchEvent).touches.length < 2) return;
    if (event.cancelable) event.preventDefault();
  };

  constructor() {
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
