import { Component, ChangeDetectionStrategy } from '@angular/core';
import { PlayerComponent } from './components/player/player';

@Component({
  selector: 'app-root',
  imports: [PlayerComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `<app-player />`,
})
export class App {}
