import { describe, expect, it } from 'vitest';
import { createLoopRegion, wrapLoopPosition } from './loop.helpers';

describe('bar loops in source-track time', () => {
  it.each([4, 8, 16, 32])('creates %s bars at the exact requested position', bars => {
    expect(createLoopRegion(1.25, 300, 120, bars)).toEqual({ start: 1.25, end: 1.25 + bars * 2 });
  });
  it('does not silently shorten loops at the end of a track', () => {
    expect(createLoopRegion(95, 100, 120, 8)).toBeNull();
    expect(createLoopRegion(84, 100, 120, 8)).toEqual({ start: 84, end: 100 });
  });
  it.each([0, -120, NaN, Infinity])('rejects invalid BPM %s', bpm => {
    expect(createLoopRegion(0, 100, bpm, 8)).toBeNull();
  });
  it('wraps forward overshoot and reverse undershoot without losing time', () => {
    const region = { start: 10, end: 26 };
    expect(wrapLoopPosition(26.25, region, 1)).toBeCloseTo(10.25);
    expect(wrapLoopPosition(9.75, region, -1)).toBeCloseTo(25.75);
    expect(wrapLoopPosition(26, region, 1)).toBe(10);
    expect(wrapLoopPosition(10, region, -1)).toBe(26);
  });
});
