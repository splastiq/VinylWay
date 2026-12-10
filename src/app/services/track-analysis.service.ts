import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { AudioService } from './audio.service';
import { computePeaks } from '../components/waveform/waveform-peaks.client';
import type { WaveformPeaks } from '../components/waveform/waveform-peaks';
import { ANALYSIS_VERSION, TrackAnalysis } from './track-analysis.core';
import { analyzeTrack } from './track-analysis.client';
import { camelotKey, formatBpm, musicalKey } from '../utils/key-notation';

const DB_NAME = 'vinyl-way-analysis';
const STORE_NAME = 'tracks';

interface CachedAnalysis {
  trackId: string;
  version: number;
  analysis: TrackAnalysis;
}

/**
 * Per-track background analysis, independent of which views are visible:
 * waveform peaks + 3-band colours (always) and key/BPM via Essentia.js (once
 * per track, cached in IndexedDB). Nothing here runs during playback.
 */
@Injectable({ providedIn: 'root' })
export class TrackAnalysisService {
  private readonly audio = inject(AudioService);
  private dbPromise: Promise<IDBDatabase> | null = null;
  private runVersion = 0;

  private readonly _peaks = signal<WaveformPeaks | null>(null);
  private readonly _analysis = signal<TrackAnalysis | null>(null);
  private readonly _analyzing = signal(false);

  readonly peaks = this._peaks.asReadonly();
  readonly analysis = this._analysis.asReadonly();
  readonly analyzing = this._analyzing.asReadonly();

  /** BPM at the current pitch-fader speed, like DJ software shows it. */
  readonly bpmText = computed(() => {
    const bpm = this._analysis()?.bpm;
    if (!bpm) return null;
    return formatBpm(bpm * (1 + this.audio.pitchPercent() / 100));
  });

  /** "8A · Am" */
  readonly keyText = computed(() => {
    const analysis = this._analysis();
    if (!analysis?.key || !analysis.scale) return null;
    const camelot = camelotKey(analysis.key, analysis.scale);
    const musical = musicalKey(analysis.key, analysis.scale);
    return camelot ? `${camelot} · ${musical}` : musical;
  });

  constructor() {
    effect(() => {
      const buffer = this.audio.buffer();
      const trackId = this.audio.trackId();
      untracked(() => void this.run(buffer, trackId));
    });
  }

  private async run(buffer: AudioBuffer | null, trackId: string | null): Promise<void> {
    const version = ++this.runVersion;
    this._peaks.set(null);
    this._analysis.set(null);
    this._analyzing.set(false);
    if (!buffer) return;

    const cached = trackId ? await this.readCache(trackId) : null;
    if (version !== this.runVersion) return;
    if (cached) this._analysis.set(cached);

    let response;
    try {
      response = await computePeaks(buffer, !cached);
    } catch (error) {
      console.warn('[analysis] peaks failed', error);
      this.audio.finishWaveformPreparation(buffer);
      return;
    }
    if (version !== this.runVersion) return;
    this._peaks.set(response.peaks);
    this.audio.finishWaveformPreparation(buffer);
    if (cached || !response.signals) return;

    this._analyzing.set(true);
    const result = await analyzeTrack(response.signals);
    if (version !== this.runVersion) return;
    this._analyzing.set(false);
    if (!result) return;
    this._analysis.set(result);
    if (trackId) void this.writeCache(trackId, result);
  }

  // ── IndexedDB cache ──────────────────────────────────────────────────────
  private openDb(): Promise<IDBDatabase> {
    this.dbPromise ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME)) {
          request.result.createObjectStore(STORE_NAME, { keyPath: 'trackId' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        this.dbPromise = null;
        reject(request.error);
      };
    });
    return this.dbPromise;
  }

  private async readCache(trackId: string): Promise<TrackAnalysis | null> {
    try {
      const db = await this.openDb();
      const record = await new Promise<CachedAnalysis | undefined>((resolve, reject) => {
        const request = db.transaction(STORE_NAME).objectStore(STORE_NAME).get(trackId);
        request.onsuccess = () => resolve(request.result as CachedAnalysis | undefined);
        request.onerror = () => reject(request.error);
      });
      return record?.version === ANALYSIS_VERSION ? record.analysis : null;
    } catch {
      return null;
    }
  }

  private async writeCache(trackId: string, analysis: TrackAnalysis): Promise<void> {
    try {
      const db = await this.openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put({ trackId, version: ANALYSIS_VERSION, analysis } satisfies CachedAnalysis);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch {
      /* The analysis simply reruns next time. */
    }
  }
}
