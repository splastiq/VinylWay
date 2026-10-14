import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: '', title: 'VIBESKRATCHER', loadComponent: () => import('./components/player/player').then(m => m.PlayerComponent) },
  { path: 'whats-new', title: 'What\'s New | VIBESKRATCHER', loadComponent: () => import('./components/whats-new/whats-new').then(m => m.WhatsNewComponent) },
  { path: '**', redirectTo: '' },
];
