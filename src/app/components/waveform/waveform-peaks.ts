// Shared by the app and `waveform-peaks.worker.ts`: no DOM or worker-only APIs.

/** ≈5.8 ms per bin at 44.1 kHz: ~1 bin per device pixel in the 5 s scratch view. */
export const PEAK_BIN_SAMPLES = 256;

export interface PeaksRequest {
  id: number;
  left: Float32Array;
  /** `null` for mono tracks. */
  right: Float32Array | null;
  sampleRate: number;
}

export interface WaveformPeaks {
  id: number;
  /** Normalized (0..1) absolute peak per bin; drawn above the centre line. */
  left: Float32Array;
  /** Drawn below the centre line (copy of `left` for mono). */
  right: Float32Array;
  binsPerSecond: number;
}

function binPeaks(samples: Float32Array, bins: number): { peaks: Float32Array; max: number } {
  const peaks = new Float32Array(bins);
  let max = 0;
  for (let b = 0; b < bins; b++) {
    const end = Math.min(samples.length, (b + 1) * PEAK_BIN_SAMPLES);
    let peak = 0;
    for (let i = b * PEAK_BIN_SAMPLES; i < end; i++) {
      const v = samples[i];
      if (v > peak) peak = v;
      else if (-v > peak) peak = -v;
    }
    peaks[b] = peak;
    if (peak > max) max = peak;
  }
  return { peaks, max };
}

export function buildPeaks(request: PeaksRequest): WaveformPeaks {
  const bins = Math.ceil(request.left.length / PEAK_BIN_SAMPLES);
  const left = binPeaks(request.left, bins);
  const right = request.right ? binPeaks(request.right, bins) : { peaks: left.peaks.slice(), max: left.max };
  // Same behaviour as wavesurfer's `normalize: true`.
  const max = Math.max(left.max, right.max);
  if (max > 0) {
    const scale = 1 / max;
    for (let i = 0; i < bins; i++) {
      left.peaks[i] *= scale;
      right.peaks[i] *= scale;
    }
  }
  return {
    id: request.id,
    left: left.peaks,
    right: right.peaks,
    binsPerSecond: request.sampleRate / PEAK_BIN_SAMPLES,
  };
}
