// Minimal typings for the parts of essentia.js (AGPL-3.0) used by the analysis worker.

declare module 'essentia.js/dist/essentia-wasm.es.js' {
  export const EssentiaWASM: unknown;
}

declare module 'essentia.js/dist/essentia.js-core.es.js' {
  export interface EssentiaVector {
    size(): number;
    delete(): void;
  }

  export interface KeyExtractorResult {
    key: string;
    scale: string;
    strength: number;
  }

  export interface RhythmExtractorResult {
    bpm: number;
    confidence: number;
    ticks?: EssentiaVector;
    estimates?: EssentiaVector;
    bpmIntervals?: EssentiaVector;
  }

  export default class Essentia {
    constructor(wasm: unknown, isDebug?: boolean);
    readonly version: string;
    arrayToVector(input: Float32Array): EssentiaVector;
    KeyExtractor(
      audio: EssentiaVector,
      averageDetuningCorrection?: boolean,
      frameSize?: number,
      hopSize?: number,
      hpcpSize?: number,
      maxFrequency?: number,
      maximumSpectralPeaks?: number,
      minFrequency?: number,
      pcpThreshold?: number,
      profileType?: string,
      sampleRate?: number,
    ): KeyExtractorResult;
    RhythmExtractor2013(
      signal: EssentiaVector,
      maxTempo?: number,
      method?: string,
      minTempo?: number,
    ): RhythmExtractorResult;
    PercivalBpmEstimator(
      signal: EssentiaVector,
      frameSize?: number,
      frameSizeOSS?: number,
      hopSize?: number,
      hopSizeOSS?: number,
      maxBPM?: number,
      minBPM?: number,
      sampleRate?: number,
    ): { bpm: number };
  }
}
