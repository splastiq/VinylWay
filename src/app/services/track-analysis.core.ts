// Shared by the app and `track-analysis.worker.ts`: no DOM or worker-only APIs.
import type Essentia from 'essentia.js/dist/essentia.js-core.es.js';
import type { EssentiaVector } from 'essentia.js/dist/essentia.js-core.es.js';

/** Bump when the algorithm or its parameters change to invalidate cached results. */
export const ANALYSIS_VERSION = 1;

const MIN_TEMPO = 60;
const MAX_TEMPO = 190;
/** Too little audio gives meaningless tempo/key estimates. */
const MIN_ANALYSIS_SECONDS = 6;

export interface TrackAnalysis {
  /** Beats per minute at the original speed, or null when undetermined. */
  bpm: number | null;
  /** Tonic as reported by Essentia, e.g. "A", "F#", "Bb". */
  key: string | null;
  scale: 'major' | 'minor' | null;
  /** 0..1 confidence of the key estimate. */
  keyStrength: number;
}

export interface AnalysisRequest {
  id: number;
  keySignal: Float32Array;
  keyRate: number;
  rhythmSignal: Float32Array;
  rhythmRate: number;
}

export type AnalysisResponse =
  | { id: number; result: TrackAnalysis; error?: undefined }
  | { id: number; error: string; result?: undefined };

function release(vector: EssentiaVector | undefined): void {
  try {
    vector?.delete();
  } catch {
    /* already released */
  }
}

/** Runs Essentia's KeyExtractor and RhythmExtractor2013 (degara). */
export function analyzeWithEssentia(essentia: Essentia, request: AnalysisRequest): TrackAnalysis {
  const result: TrackAnalysis = { bpm: null, key: null, scale: null, keyStrength: 0 };

  if (request.keySignal.length >= request.keyRate * MIN_ANALYSIS_SECONDS) {
    const vector = essentia.arrayToVector(request.keySignal);
    try {
      // 'edma' profiles are tuned for electronic/dance music (DJ material).
      const key = essentia.KeyExtractor(
        vector, true, 4096, 4096, 12, 3500, 60, 25, 0.2, 'edma', request.keyRate,
      );
      if (key.key) {
        result.key = key.key;
        result.scale = key.scale === 'minor' ? 'minor' : 'major';
        result.keyStrength = key.strength;
      }
    } finally {
      release(vector);
    }
  }

  if (request.rhythmSignal.length >= request.rhythmRate * MIN_ANALYSIS_SECONDS) {
    const vector = essentia.arrayToVector(request.rhythmSignal);
    try {
      let bpm: number;
      if (request.rhythmRate === 44100) {
        // RhythmExtractor2013 only supports 44.1 kHz; 'degara' is ~6x faster
        // than 'multifeature' with the same tempo on DJ material.
        const rhythm = essentia.RhythmExtractor2013(vector, MAX_TEMPO, 'degara', MIN_TEMPO);
        bpm = rhythm.bpm;
        release(rhythm.ticks);
        release(rhythm.estimates);
        release(rhythm.bpmIntervals);
      } else {
        bpm = essentia.PercivalBpmEstimator(
          vector, 1024, 2048, 128, 128, MAX_TEMPO, MIN_TEMPO, request.rhythmRate,
        ).bpm;
      }
      if (Number.isFinite(bpm) && bpm > 0) result.bpm = bpm;
    } finally {
      release(vector);
    }
  }

  return result;
}
