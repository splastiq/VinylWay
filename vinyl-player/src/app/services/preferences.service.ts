import { Injectable, OnDestroy, signal } from '@angular/core';

export type ThemeMode = 'light' | 'dark' | 'system';

@Injectable({ providedIn: 'root' })
export class PreferencesService implements OnDestroy {
  readonly theme = signal<ThemeMode>('system');
  readonly showPitch = signal(true);
  readonly isDark = signal(false);
  private readonly media = window.matchMedia('(prefers-color-scheme: dark)');
  private readonly onSystemChange = () => this.applyTheme();

  constructor() {
    try {
      const theme = localStorage.getItem('vinyl-way-theme');
      if (theme === 'light' || theme === 'dark' || theme === 'system') this.theme.set(theme);
      this.showPitch.set(localStorage.getItem('vinyl-way-pitch') !== 'hidden');
    } catch {
      /* Preferences also work without storage. */
    }
    this.media.addEventListener('change', this.onSystemChange);
    this.applyTheme();
  }

  setTheme(theme: ThemeMode): void {
    this.theme.set(theme);
    this.applyTheme();
    try {
      localStorage.setItem('vinyl-way-theme', theme);
    } catch {}
  }

  togglePitch(): void {
    this.showPitch.update((value) => !value);
    try {
      localStorage.setItem('vinyl-way-pitch', this.showPitch() ? 'visible' : 'hidden');
    } catch {}
  }

  private applyTheme(): void {
    const dark = this.theme() === 'dark' || (this.theme() === 'system' && this.media.matches);
    this.isDark.set(dark);
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', dark ? '#282828' : '#f5f1e9');
  }

  ngOnDestroy(): void {
    this.media.removeEventListener('change', this.onSystemChange);
  }
}
