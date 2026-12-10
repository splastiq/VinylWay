export interface LoopRegion { start: number; end: number }

export function createLoopRegion(start: number, duration: number, bpm: number, beats: number): LoopRegion | null {
  if (![start, duration, bpm, beats].every(Number.isFinite) || start < 0 || bpm <= 0 ||
      ![4, 8, 16, 32].includes(beats)) return null;
  const end = start + beats * 60 / bpm;
  return end <= duration ? { start, end } : null;
}

export function wrapLoopPosition(position: number, region: LoopRegion, direction: number): number {
  const length = region.end - region.start;
  const wrapped = region.start + ((position - region.start) % length + length) % length;
  return direction < 0 && wrapped === region.start ? region.end : wrapped;
}
