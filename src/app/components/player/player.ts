import { Component, inject, signal, ChangeDetectionStrategy, OnDestroy } from '@angular/core';
import { VinylComponent } from '../vinyl/vinyl';
import { PitchPanelComponent } from '../pitch-panel/pitch-panel';
import { ControlPanelComponent } from '../control-panel/control-panel';
import { PreferencesService } from '../../services/preferences.service';
import { AudioService } from '../../services/audio.service';
import { SettingsMenuComponent } from '../settings-menu/settings-menu';
import { PointerActionDirective } from '../../directives/pointer-action.directive';

@Component({
  selector: 'app-player',
  templateUrl: './player.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [VinylComponent, PitchPanelComponent, ControlPanelComponent, SettingsMenuComponent, PointerActionDirective],
})
export class PlayerComponent implements OnDestroy {
  protected readonly audio = inject(AudioService);

  private readonly preventMobileZoom = (event: Event): void => {
    if (!window.matchMedia('(max-width: 920px)').matches) return;
    if (event.type === 'touchstart' && (event as TouchEvent).touches.length < 2) return;
    if (event.cancelable) event.preventDefault();
  };

  constructor() {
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
    this.menuOpen.update((value) => !value);
  }
  protected readonly preferences = inject(PreferencesService);
  protected readonly menuOpen = signal(false);
}
