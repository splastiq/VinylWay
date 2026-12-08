const PITCH_CLASS: Record<string, number> = {
  C: 0, 'B#': 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, Fb: 4, F: 5, 'E#': 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11, Cb: 11,
};

// Camelot wheel numbers indexed by pitch class (C = 0).
const CAMELOT_MAJOR = [8, 3, 10, 5, 12, 7, 2, 9, 4, 11, 6, 1];
const CAMELOT_MINOR = [5, 12, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10];

/** "A" + minor → "8A"; "C" + major → "8B". */
export function camelotKey(key: string, scale: 'major' | 'minor'): string | null {
  const pc = PITCH_CLASS[key];
  if (pc === undefined) return null;
  return scale === 'minor' ? `${CAMELOT_MINOR[pc]}A` : `${CAMELOT_MAJOR[pc]}B`;
}

/** "A" + minor → "Am"; "F#" + major → "F#". */
export function musicalKey(key: string, scale: 'major' | 'minor'): string {
  return scale === 'minor' ? `${key}m` : key;
}

/**
 * Whole BPM when within 0.15 of an integer (produced tracks almost always have
 * integer tempos; estimates jitter by ~0.1), else one decimal.
 */
export function formatBpm(bpm: number): string {
  const rounded = Math.round(bpm);
  return Math.abs(bpm - rounded) < 0.15 ? String(rounded) : bpm.toFixed(1);
}
