/// <reference lib="webworker" />
import { buildPeaks, PeaksRequest } from './waveform-peaks';

addEventListener('message', ({ data }: MessageEvent<PeaksRequest>) => {
  const peaks = buildPeaks(data);
  postMessage(peaks, [peaks.left.buffer, peaks.right.buffer]);
});
