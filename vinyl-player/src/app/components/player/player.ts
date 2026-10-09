import { Component, inject, signal, ChangeDetectionStrategy, OnDestroy } from '@angular/core';
import { VinylComponent } from '../vinyl/vinyl';
import { PitchPanelComponent } from '../pitch-panel/pitch-panel';
import { ControlPanelComponent } from '../control-panel/control-panel';
import { PreferencesService } from '../../services/preferences.service';
import { AudioService } from '../../services/audio.service';

@Component({
  selector: 'app-player',
  templateUrl: './player.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [VinylComponent, PitchPanelComponent, ControlPanelComponent],
  host: { '(document:keydown.escape)': 'menuOpen.set(false)' },
})
export class PlayerComponent implements OnDestroy {
  protected readonly audio = inject(AudioService);

  protected async onFileChange(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    this.audio.unlockAudioSync();
    this.menuOpen.set(false);
    await this.audio.loadTrack(file);
    input.value = '';
  }

  protected async loadDemo(): Promise<void> {
    this.audio.unlockAudioSync();
    this.menuOpen.set(false);
    await this.audio.loadDemoTrack();
  }
  private readonly preventMobileZoom = (event: Event): void => {
    if (!window.matchMedia('(max-width: 920px)').matches) return;
    if (event.type === 'touchstart' && (event as TouchEvent).touches.length < 2) return;
    if (event.cancelable) event.preventDefault();
  };

  constructor() {
    document.addEventListener('touchstart', this.preventMobileZoom, { passive: false });
    document.addEventListener('gesturestart', this.preventMobileZoom, { passive: false });
    document.addEventListener('gesturechange', this.preventMobileZoom, { passive: false });
    document.addEventListener('dblclick', this.preventMobileZoom, { passive: false });
  }

  ngOnDestroy(): void {
    document.removeEventListener('touchstart', this.preventMobileZoom);
    document.removeEventListener('gesturestart', this.preventMobileZoom);
    document.removeEventListener('gesturechange', this.preventMobileZoom);
    document.removeEventListener('dblclick', this.preventMobileZoom);
  }

  protected toggleMenu(): void {
    this.menuOpen.update((value) => !value);
  }
  protected readonly preferences = inject(PreferencesService);
  protected readonly menuOpen = signal(false);
  protected readonly themes = [
    { value: 'light', label: 'Светлая' },
    { value: 'dark', label: 'Тёмная' },
    { value: 'system', label: 'Системная' },
  ] as const;
}
