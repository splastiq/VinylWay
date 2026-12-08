/// <reference lib="webworker" />
import { buildPeaks, PeaksRequest, transferablesOf } from './waveform-peaks';

addEventListener('message', ({ data }: MessageEvent<PeaksRequest>) => {
  const response = buildPeaks(data);
  postMessage(response, transferablesOf(response));
});
