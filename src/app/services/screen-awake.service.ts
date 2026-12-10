import { Injectable, OnDestroy, effect, inject, signal } from '@angular/core';
import { PreferencesService } from './preferences.service';

@Injectable({ providedIn: 'root' })
export class ScreenAwakeService implements OnDestroy {
  private readonly preferences = inject(PreferencesService);
  private lock: WakeLockSentinel | null = null;
  private pending = false;
  private destroyed = false;
  readonly active = signal(false);
  readonly notice = signal('');
  private readonly refresh = () => {
    if (this.preferences.keepScreenOn() && !document.hidden) void this.request();
    else this.release();
  };

  constructor() {
    effect(this.refresh);
    document.addEventListener('visibilitychange', this.refresh);
    document.addEventListener('pointerdown', this.refresh, { passive: true });
  }

  private async request(): Promise<void> {
    if (this.lock || this.pending || this.destroyed) return;
    if (!window.isSecureContext || !navigator.wakeLock) {
      this.notice.set('Screen Wake Lock is unavailable. Use HTTPS and a supported browser.');
      return;
    }
    this.pending = true;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (this.destroyed || document.hidden || !this.preferences.keepScreenOn()) {
        await lock.release();
        return;
      }
      if (lock.released) {
        this.notice.set('The system released the screen lock. Tap the player to retry.');
        return;
      }
      this.lock = lock;
      this.active.set(true);
      this.notice.set('');
      lock.addEventListener('release', () => {
        if (this.lock !== lock) return;
        this.lock = null;
        this.active.set(false);
        if (!document.hidden && this.preferences.keepScreenOn()) {
          this.notice.set('The system released the screen lock. Tap the player to retry.');
        }
      }, { once: true });
    } catch {
      this.notice.set('The system did not allow keeping the screen awake. Check power-saving settings.');
    } finally { this.pending = false; }
  }

  private release(): void {
    const lock = this.lock;
    this.lock = null;
    this.active.set(false);
    this.notice.set('');
    if (lock) void lock.release().catch(() => {});
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    document.removeEventListener('visibilitychange', this.refresh);
    document.removeEventListener('pointerdown', this.refresh);
    this.release();
  }
}
