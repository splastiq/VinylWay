import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { AudioService } from './audio.service';
import { PreferencesService } from './preferences.service';

export const CUE_COUNT = 8;
export type CueTimes = (number | null)[];

const EMPTY_CUES: CueTimes = Array(CUE_COUNT).fill(null);
const DB_NAME = 'vinyl-player';
const STORE_NAME = 'cues';
const HOLD_MS = 550;

@Injectable({ providedIn: 'root' })
export class CueService {
  private readonly audio = inject(AudioService);
  private readonly preferences = inject(PreferencesService);
  private dbPromise: Promise<IDBDatabase> | null = null;
  private holdTimer: ReturnType<typeof setTimeout> | null = null;
  private suppressClick = false;

  private readonly _times = signal<CueTimes>(EMPTY_CUES);
  readonly times = this._times.asReadonly();
  readonly indices = computed(() =>
    Array.from({ length: this.preferences.cueCount() }, (_, i) => i),
  );
  readonly colors = [
    '#ff7b68',
    '#59caff',
    '#ffd166',
    '#65dda4',
    '#c49bff',
    '#f48fc5',
    '#ffad56',
    '#8bb5ab',
  ] as const;

  constructor() {
    effect(() => {
      const trackId = this.audio.trackId();
      untracked(() => {
        this._resetHold();
        this._times.set(EMPTY_CUES);
      });
      if (!trackId) return;
      void this._load(trackId);
    });
  }

  press(index: number): void {
    if (this.suppressClick) {
      this.suppressClick = false;
      return;
    }
    if (!this.audio.buffer()) return;

    const existing = this._times()[index];
    if (existing == null) {
      // The playhead signal is throttled; CUEs need the exact position.
      this._writeSlot(index, this.audio.currentPlayhead());
      return;
    }
    this.audio.seekTo(existing);
  }

  onPointerDown(index: number): void {
    this._resetHold();
    this.suppressClick = false;
    if (this._times()[index] == null) return;
    this.holdTimer = setTimeout(() => {
      this.holdTimer = null;
      this._writeSlot(index, null);
      this.suppressClick = true;
    }, HOLD_MS);
  }

  onPointerUp(): void {
    this._clearHoldTimer();
  }

  onContextMenu(event: Event, index: number): void {
    event.preventDefault();
    if (this._times()[index] == null) return;
    this._resetHold();
    this.suppressClick = true;
    this._writeSlot(index, null);
  }

  private _writeSlot(index: number, time: number | null): void {
    const next = [...this._times()] as CueTimes;
    next[index] = time;
    this._times.set(next);
    void this._save(this.audio.trackId(), next);
  }

  private async _load(trackId: string): Promise<void> {
    try {
      const db = await this._openDb();
      const stored = await new Promise<CueTimes | undefined>((resolve, reject) => {
        const req = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(trackId);
        req.onsuccess = () => resolve((req.result as { times?: CueTimes } | undefined)?.times);
        req.onerror = () => reject(req.error);
      });
      if (this.audio.trackId() !== trackId) return;
      this._times.set(this._normalize(stored));
    } catch {
      if (this.audio.trackId() === trackId) this._times.set(EMPTY_CUES);
    }
  }

  private async _save(trackId: string | null, times: CueTimes): Promise<void> {
    if (!trackId) return;
    try {
      const db = await this._openDb();
      await new Promise<void>((resolve, reject) => {
        const req = db
          .transaction(STORE_NAME, 'readwrite')
          .objectStore(STORE_NAME)
          .put({ trackId, times });
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch {
      // In-memory cues still work if IndexedDB is unavailable.
    }
  }

  private _openDb(): Promise<IDBDatabase> {
    this.dbPromise ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'trackId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        this.dbPromise = null;
        reject(req.error);
      };
    });
    return this.dbPromise;
  }

  private _normalize(times: CueTimes | undefined): CueTimes {
    const next = [...EMPTY_CUES] as CueTimes;
    if (!times) return next;
    for (let i = 0; i < CUE_COUNT; i++) {
      const value = times[i];
      next[i] = typeof value === 'number' && Number.isFinite(value) ? value : null;
    }
    return next;
  }

  private _resetHold(): void {
    this._clearHoldTimer();
    this.suppressClick = false;
  }

  private _clearHoldTimer(): void {
    if (this.holdTimer == null) return;
    clearTimeout(this.holdTimer);
    this.holdTimer = null;
  }
}
