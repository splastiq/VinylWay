import { Component } from '@angular/core';
import { PlayerComponent } from './components/player/player';

@Component({
  selector: 'app-root',
  imports: [PlayerComponent],
  template: `<app-player />`,
})
export class App {}
