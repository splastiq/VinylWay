// Shared by the app and `waveform-peaks.worker.ts`: no DOM or worker-only APIs.

/** ≈5.8 ms per bin at 44.1 kHz: ~1 bin per device pixel in the 5 s scratch view. */
export const PEAK_BIN_SAMPLES = 256;

/** Crossovers of the 3-band (RGB) colour analysis. */
const LOW_CROSSOVER_HZ = 200;
const HIGH_CROSSOVER_HZ = 2500;
/**
 * Fixed perceptual weights compensating the typical spectral tilt of music
 * (tuned on synthetic kick / vocal / hat material: kick → red, vocal → green,
 * hats → blue, kick + vocal → orange).
 */
const BAND_WEIGHTS = [1, 3, 8] as const;
/** Key detection only needs ≤3.5 kHz, so ~11 kHz keeps memory low. */
const KEY_TARGET_RATE = 11025;
/** BPM is estimated on one excerpt at the source rate (RhythmExtractor2013 needs 44.1 kHz). */
const RHYTHM_EXCERPT_SECONDS = 60;

export interface PeaksRequest {
  id: number;
  left: Float32Array;
  /** `null` for mono tracks. */
  right: Float32Array | null;
  sampleRate: number;
  /** Also produce the downsampled signals for key/BPM analysis. */
  withAnalysisSignals: boolean;
}

export interface WaveformPeaks {
  /** Normalized (0..1) absolute peak per bin; drawn above the centre line. */
  left: Float32Array;
  /** Drawn below the centre line (copy of `left` for mono). */
  right: Float32Array;
  /** Interleaved low/mid/high energy per bin, each normalized to 0..255. */
  bands: Uint8Array;
  binsPerSecond: number;
}

export interface AnalysisSignals {
  keySignal: Float32Array;
  keyRate: number;
  rhythmSignal: Float32Array;
  rhythmRate: number;
}

export interface PeaksResponse {
  id: number;
  peaks: WaveformPeaks;
  signals: AnalysisSignals | null;
}

/** RBJ cookbook biquad (transposed direct form II), Butterworth Q. */
class Biquad {
  private readonly b0: number;
  private readonly b1: number;
  private readonly b2: number;
  private readonly a1: number;
  private readonly a2: number;
  private z1 = 0;
  private z2 = 0;

  constructor(type: 'lowpass' | 'highpass', frequency: number, sampleRate: number) {
    const w = (2 * Math.PI * Math.min(frequency, sampleRate * 0.49)) / sampleRate;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * Math.SQRT1_2);
    const a0 = 1 + alpha;
    // LPF: b = [(1-cos)/2, 1-cos, (1-cos)/2]; HPF: b = [(1+cos)/2, -(1+cos), (1+cos)/2]
    const edge = type === 'lowpass' ? (1 - cos) / 2 : (1 + cos) / 2;
    this.b0 = edge / a0;
    this.b1 = (type === 'lowpass' ? 2 * edge : -2 * edge) / a0;
    this.b2 = edge / a0;
    this.a1 = (-2 * cos) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

/** Value at the given percentile (0..1) of the non-silent entries. */
function percentile(values: Float32Array, p: number): number {
  const sorted = values.filter((v) => v > 1e-6).sort();
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
}

/**
 * Single pass over the track: amplitude peaks, 3-band energies for the
 * coloured waveform and (optionally) the downsampled key/BPM signals.
 */
export function buildPeaks(request: PeaksRequest): PeaksResponse {
  const { left: inL, sampleRate, withAnalysisSignals } = request;
  const inR = request.right ?? inL;
  const length = inL.length;
  const bins = Math.ceil(length / PEAK_BIN_SAMPLES);

  const left = new Float32Array(bins);
  const right = new Float32Array(bins);
  const low = new Float32Array(bins);
  const mid = new Float32Array(bins);
  const high = new Float32Array(bins);
  // 4th-order (two cascaded Butterworth) filters per band. Mid is a real
  // band-pass: "signal − low − high" leaks bass into mid because IIR filters
  // shift phase.
  const low1 = new Biquad('lowpass', LOW_CROSSOVER_HZ, sampleRate);
  const low2 = new Biquad('lowpass', LOW_CROSSOVER_HZ, sampleRate);
  const midHp1 = new Biquad('highpass', LOW_CROSSOVER_HZ, sampleRate);
  const midHp2 = new Biquad('highpass', LOW_CROSSOVER_HZ, sampleRate);
  const midLp1 = new Biquad('lowpass', HIGH_CROSSOVER_HZ, sampleRate);
  const midLp2 = new Biquad('lowpass', HIGH_CROSSOVER_HZ, sampleRate);
  const high1 = new Biquad('highpass', HIGH_CROSSOVER_HZ, sampleRate);
  const high2 = new Biquad('highpass', HIGH_CROSSOVER_HZ, sampleRate);

  // Key signal: 4th-order anti-alias low-pass, then decimation.
  const keyFactor = Math.max(1, Math.round(sampleRate / KEY_TARGET_RATE));
  const keyRate = sampleRate / keyFactor;
  const keyAa1 = new Biquad('lowpass', keyRate * 0.45, sampleRate);
  const keyAa2 = new Biquad('lowpass', keyRate * 0.45, sampleRate);
  const keySignal = withAnalysisSignals ? new Float32Array(Math.floor(length / keyFactor)) : null;

  // Rhythm excerpt: centred, or the whole track when shorter.
  const excerpt = Math.min(length, Math.round(RHYTHM_EXCERPT_SECONDS * sampleRate));
  const excerptStart = Math.floor((length - excerpt) / 2);
  const rhythmSignal = withAnalysisSignals ? new Float32Array(excerpt) : null;

  let maxPeak = 0;
  for (let b = 0; b < bins; b++) {
    const start = b * PEAK_BIN_SAMPLES;
    const end = Math.min(length, start + PEAK_BIN_SAMPLES);
    let peakL = 0;
    let peakR = 0;
    let sumLow = 0;
    let sumMid = 0;
    let sumHigh = 0;
    for (let i = start; i < end; i++) {
      const l = inL[i];
      const r = inR[i];
      const al = l < 0 ? -l : l;
      const ar = r < 0 ? -r : r;
      if (al > peakL) peakL = al;
      if (ar > peakR) peakR = ar;
      const m = (l + r) * 0.5;
      const lo = low2.process(low1.process(m));
      const mi = midLp2.process(midLp1.process(midHp2.process(midHp1.process(m))));
      const hi = high2.process(high1.process(m));
      sumLow += lo * lo;
      sumMid += mi * mi;
      sumHigh += hi * hi;
      if (keySignal) {
        const k = keyAa2.process(keyAa1.process(m));
        if (i % keyFactor === 0) {
          const index = i / keyFactor;
          if (index < keySignal.length) keySignal[index] = k;
        }
      }
      if (rhythmSignal && i >= excerptStart && i < excerptStart + excerpt) {
        rhythmSignal[i - excerptStart] = m;
      }
    }
    const count = end - start;
    left[b] = peakL;
    right[b] = peakR;
    low[b] = Math.sqrt(sumLow / count);
    mid[b] = Math.sqrt(sumMid / count);
    high[b] = Math.sqrt(sumHigh / count);
    if (peakL > maxPeak) maxPeak = peakL;
    if (peakR > maxPeak) maxPeak = peakR;
  }

  // Same behaviour as wavesurfer's `normalize: true`.
  if (maxPeak > 0) {
    const scale = 1 / maxPeak;
    for (let b = 0; b < bins; b++) {
      left[b] *= scale;
      right[b] *= scale;
    }
  }

  // Colour comes from the ratio of the weighted bands; one global scale (99th
  // percentile of the loudest band → 255) only serves the silence threshold.
  const series = [low, mid, high];
  const loudest = new Float32Array(bins);
  for (let b = 0; b < bins; b++) {
    loudest[b] = Math.max(
      low[b] * BAND_WEIGHTS[0], mid[b] * BAND_WEIGHTS[1], high[b] * BAND_WEIGHTS[2],
    );
  }
  const reference = percentile(loudest, 0.99);
  const bands = new Uint8Array(bins * 3);
  for (let band = 0; band < 3; band++) {
    const values = series[band];
    const scale = reference > 0 ? (255 * BAND_WEIGHTS[band]) / reference : 0;
    for (let b = 0; b < bins; b++) {
      bands[b * 3 + band] = Math.min(255, Math.round(values[b] * scale));
    }
  }

  return {
    id: request.id,
    peaks: { left, right, bands, binsPerSecond: sampleRate / PEAK_BIN_SAMPLES },
    signals:
      keySignal && rhythmSignal
        ? { keySignal, keyRate, rhythmSignal, rhythmRate: sampleRate }
        : null,
  };
}

export function transferablesOf(response: PeaksResponse): ArrayBuffer[] {
  const { peaks, signals } = response;
  const list = [peaks.left.buffer, peaks.right.buffer, peaks.bands.buffer];
  if (signals) list.push(signals.keySignal.buffer, signals.rhythmSignal.buffer);
  return list as ArrayBuffer[];
}
