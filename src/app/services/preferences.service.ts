import { Injectable, OnDestroy, computed, signal } from '@angular/core';
import { ACCENTS, AccentId, rgbChannels } from '../utils/accent';

export type ThemeMode = 'light' | 'dark' | 'system';

@Injectable({ providedIn: 'root' })
export class PreferencesService implements OnDestroy {
  readonly theme = signal<ThemeMode>('system');
  readonly showPitch = signal(false);
  readonly showSticker = signal(true);
  readonly cueCount = signal<4 | 8>(4);
  readonly pitchRange = signal<8 | 16 | 50 | 100>(8);
  readonly isDark = signal(false);
  readonly realisticMotor = signal(false);
  readonly showWaveform = signal(true);
  readonly coloredWaveform = signal(true);
  readonly showPitchBend = signal(false);
  readonly showMute = signal(true);
  readonly showReverse = signal(true);
  readonly keepScreenOn = signal(true);
  readonly accent = signal<AccentId>('orange');
  readonly accentColor = computed(() => ACCENTS.find(a => a.id === this.accent())!.color);
  readonly showLoop = signal(true);
  readonly loopBeats = signal<4 | 8 | 16 | 32>(8);
  private readonly media = window.matchMedia('(prefers-color-scheme: dark)');
  private readonly onSystemChange = () => this.applyTheme();

  constructor() {
    try {
      const theme = localStorage.getItem('vinyl-way-theme');
      if (theme === 'light' || theme === 'dark' || theme === 'system') this.theme.set(theme);
      this.showPitch.set(localStorage.getItem('vinyl-way-pitch') === 'visible');
      this.realisticMotor.set(localStorage.getItem('vinyl-way-realistic-motor') === 'enabled');
      this.showSticker.set(localStorage.getItem('vinyl-way-sticker') !== 'hidden');
      this.cueCount.set(localStorage.getItem('vinyl-way-cue-count') === '8' ? 8 : 4);
      this.showWaveform.set(localStorage.getItem('vinyl-way-waveform') !== 'hidden');
      this.coloredWaveform.set(localStorage.getItem('vinyl-way-colored-waveform') !== 'disabled');
      this.showPitchBend.set(localStorage.getItem('vinyl-way-pitch-bend') === 'visible');
      this.showMute.set(localStorage.getItem('vinyl-way-mute') !== 'hidden');
      this.showReverse.set(localStorage.getItem('vinyl-way-reverse') !== 'hidden');
      this.keepScreenOn.set(localStorage.getItem('vinyl-way-keep-screen-on') !== 'disabled');
      const accent = localStorage.getItem('vinyl-way-accent');
      const option = ACCENTS.find(a => a.id === accent);
      if (option) this.accent.set(option.id);
      this.showLoop.set(localStorage.getItem('vinyl-way-show-loop') !== 'hidden');
      const beats = Number(localStorage.getItem('vinyl-way-loop-beats') ?? localStorage.getItem('vinyl-way-loop-bars'));
      if (beats === 4 || beats === 8 || beats === 16 || beats === 32) this.loopBeats.set(beats);
      const range = Number(localStorage.getItem('vinyl-way-pitch-range'));
      if (range === 8 || range === 16 || range === 50 || range === 100) this.pitchRange.set(range);
    } catch {
      /* Preferences also work without storage. */
    }
    this.media.addEventListener('change', this.onSystemChange);
    this.applyTheme();
    this.applyAccent();
  }

  setTheme(theme: ThemeMode): void {
    this.theme.set(theme);
    this.applyTheme();
    try {
      localStorage.setItem('vinyl-way-theme', theme);
    } catch {}
  }

  setAccent(accent: AccentId): void {
    if (!ACCENTS.some(a => a.id === accent)) return;
    this.accent.set(accent);
    this.applyAccent();
    try { localStorage.setItem('vinyl-way-accent', accent); } catch {}
  }

  private applyAccent(): void {
    const option = ACCENTS.find(a => a.id === this.accent())!;
    for (const [key, color] of Object.entries({ accent: option.color, 'accent-strong': option.strong,
      'accent-soft': option.soft, 'accent-tint': option.tint, 'accent-deep': option.deep })) {
      document.documentElement.style.setProperty('--' + key, color);
      document.documentElement.style.setProperty('--' + key + '-rgb', rgbChannels(color));
    }
  }

  toggleMuteButton(): void {
    this.showMute.update(value => !value);
    try { localStorage.setItem('vinyl-way-mute', this.showMute() ? 'visible' : 'hidden'); } catch {}
  }

  toggleReverseButton(): void {
    this.showReverse.update(value => !value);
    try { localStorage.setItem('vinyl-way-reverse', this.showReverse() ? 'visible' : 'hidden'); } catch {}
  }

  toggleKeepScreenOn(): void {
    this.keepScreenOn.update(value => !value);
    try { localStorage.setItem('vinyl-way-keep-screen-on', this.keepScreenOn() ? 'enabled' : 'disabled'); } catch {}
  }

  cycleLoopBeats(): void {
    const sizes = [4, 8, 16, 32];
    this.setLoopBeats(sizes[(sizes.indexOf(this.loopBeats()) + 1) % sizes.length]);
  }

  togglePitch(): void {
    this.showPitch.update((value) => !value);
    try {
      localStorage.setItem('vinyl-way-pitch', this.showPitch() ? 'visible' : 'hidden');
    } catch {}
  }

  toggleRealisticMotor(): void {
    this.realisticMotor.update(value => !value);
    try { localStorage.setItem('vinyl-way-realistic-motor', this.realisticMotor() ? 'enabled' : 'disabled'); } catch {}
  }

  toggleWaveform(): void {
    this.showWaveform.update((value) => !value);
    try {
      localStorage.setItem('vinyl-way-waveform', this.showWaveform() ? 'visible' : 'hidden');
    } catch {}
  }

  toggleColoredWaveform(): void {
    this.coloredWaveform.update((value) => !value);
    try {
      localStorage.setItem(
        'vinyl-way-colored-waveform',
        this.coloredWaveform() ? 'enabled' : 'disabled',
      );
    } catch {}
  }

  togglePitchBend(): void {
    this.showPitchBend.update((value) => !value);
    try {
      localStorage.setItem('vinyl-way-pitch-bend', this.showPitchBend() ? 'visible' : 'hidden');
    } catch {}
  }

  setCueCount(count: 4 | 8): void {
    this.cueCount.set(count);
    try {
      localStorage.setItem('vinyl-way-cue-count', String(count));
    } catch {}
  }

  toggleLoopButton(): void {
    this.showLoop.update(value => !value);
    try { localStorage.setItem('vinyl-way-show-loop', this.showLoop() ? 'visible' : 'hidden'); } catch {}
  }

  setLoopBeats(beats: number): void {
    if (beats !== 4 && beats !== 8 && beats !== 16 && beats !== 32) return;
    this.loopBeats.set(beats);
    try { localStorage.setItem('vinyl-way-loop-beats', String(beats)); } catch {}
  }

  setPitchRange(range: number): void {
    if (range !== 8 && range !== 16 && range !== 50 && range !== 100) return;
    this.pitchRange.set(range);
    try { localStorage.setItem('vinyl-way-pitch-range', String(range)); } catch {}
  }

  private applyTheme(): void {
    const dark = this.theme() === 'dark' || (this.theme() === 'system' && this.media.matches);
    const background = dark ? '#282828' : '#f5f1e9';
    this.isDark.set(dark);
    document.documentElement.classList.toggle('dark', dark);
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
    document.documentElement.style.setProperty('--app-background', background);
    document.documentElement.style.setProperty('--app-foreground', dark ? '#f4efe5' : '#0f172a');
    // Safari uses the root canvas behind the status bar and home indicator.
    // Tailwind's ancestor-based dark variant does not match the html element itself.
    document.documentElement.style.backgroundColor = background;
    document.body.style.backgroundColor = background;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', background);
    document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', dark ? 'dark' : 'light');
  }

  toggleSticker(): void {
    this.showSticker.update((value) => !value);
    try {
      localStorage.setItem('vinyl-way-sticker', this.showSticker() ? 'visible' : 'hidden');
    } catch {}
  }

  ngOnDestroy(): void {
    this.media.removeEventListener('change', this.onSystemChange);
  }
}
