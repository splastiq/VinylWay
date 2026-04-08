import { Component } from '@angular/core';
import { VinylComponent } from '../vinyl/vinyl';
import { PitchPanelComponent } from '../pitch-panel/pitch-panel';
import { ControlPanelComponent } from '../control-panel/control-panel';

@Component({
  selector: 'app-player',
  imports: [VinylComponent, PitchPanelComponent, ControlPanelComponent],
  template: `
    <main class="app-shell">
      <section class="player-card">
        <div class="deck-layout">
          <div class="disc-stage">
            <div class="turntable-glow" aria-hidden="true"></div>
            <div class="disc-rig">
              <button
                app-vinyl
                type="button"
                aria-label="Виниловая пластинка для скретча"
              ></button>
              <app-pitch-panel />
            </div>
          </div>
          <app-control-panel />
        </div>
      </section>
    </main>
  `,
})
export class PlayerComponent {}
