import { Component, OnDestroy, signal, ChangeDetectionStrategy } from '@angular/core';
import { VinylComponent } from '../vinyl/vinyl';
import { PitchPanelComponent } from '../pitch-panel/pitch-panel';
import { ControlPanelComponent } from '../control-panel/control-panel';

@Component({
  selector: 'app-player',
  templateUrl: './player.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  imports: [VinylComponent, PitchPanelComponent, ControlPanelComponent],
})
export class PlayerComponent implements OnDestroy {
  private readonly _mq = window.matchMedia('(orientation: landscape)');
  private readonly _mqHandler = (e: MediaQueryListEvent) =>
    this.pitchLayout.set(e.matches ? 'side' : 'bottom');

  readonly pitchLayout = signal<'side' | 'bottom'>(this._mq.matches ? 'side' : 'bottom');

  constructor() {
    this._mq.addEventListener('change', this._mqHandler);
  }

  ngOnDestroy(): void {
    this._mq.removeEventListener('change', this._mqHandler);
  }
}
