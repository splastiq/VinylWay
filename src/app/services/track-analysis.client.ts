import type { AnalysisSignals } from '../components/waveform/waveform-peaks';
import type { AnalysisRequest, AnalysisResponse, TrackAnalysis } from './track-analysis.core';

/** Generous: a long track on an older iPhone can take several seconds. */
const ANALYSIS_TIMEOUT_MS = 60_000;
/** WASM memory never shrinks, so the worker is dropped once it is idle. */
const IDLE_TERMINATE_MS = 20_000;

let worker: Worker | null = null;
let workerBroken = false;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let nextId = 0;
const pending = new Map<number, (result: TrackAnalysis | null) => void>();

function terminate(): void {
  worker?.terminate();
  worker = null;
  for (const resolve of pending.values()) resolve(null);
  pending.clear();
}

function scheduleIdleTerminate(): void {
  if (idleTimer !== null) clearTimeout(idleTimer);
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (pending.size === 0) terminate();
  }, IDLE_TERMINATE_MS);
}

function getWorker(): Worker | null {
  if (workerBroken || typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./track-analysis.worker', import.meta.url), { type: 'module' });
  } catch (error) {
    console.warn('[analysis] worker unavailable', error);
    workerBroken = true;
    return null;
  }
  worker.onmessage = ({ data }: MessageEvent<AnalysisResponse>) => {
    const resolve = pending.get(data.id);
    pending.delete(data.id);
    if (data.error !== undefined) console.warn(`[analysis] failed: ${data.error}`);
    resolve?.(data.result ?? null);
    scheduleIdleTerminate();
  };
  worker.onerror = (event) => {
    event.preventDefault();
    console.warn(`[analysis] worker error: ${event.message || 'failed to load'}`);
    workerBroken = true;
    terminate();
  };
  return worker;
}

/**
 * Detects key and BPM with Essentia.js in a background worker. Resolves to
 * `null` on any failure; there is no main-thread fallback on purpose, as the
 * analysis would block the UI for seconds.
 */
export function analyzeTrack(signals: AnalysisSignals): Promise<TrackAnalysis | null> {
  const target = getWorker();
  if (!target) return Promise.resolve(null);
  if (idleTimer !== null) clearTimeout(idleTimer);
  const id = ++nextId;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (!pending.delete(id)) return;
      console.warn('[analysis] timed out');
      // A stuck WASM call cannot be interrupted; start fresh next time.
      terminate();
      resolve(null);
    }, ANALYSIS_TIMEOUT_MS);
    pending.set(id, (result) => {
      clearTimeout(timer);
      resolve(result);
    });
    const request: AnalysisRequest = { id, ...signals };
    target.postMessage(request, [signals.keySignal.buffer, signals.rhythmSignal.buffer] as ArrayBuffer[]);
  });
}
