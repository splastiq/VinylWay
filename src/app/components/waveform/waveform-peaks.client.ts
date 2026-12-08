import { buildPeaks, PeaksRequest, PeaksResponse } from './waveform-peaks';

let worker: Worker | null = null;
let workerBroken = false;
let nextId = 0;
const pending = new Map<number, { resolve: (r: PeaksResponse) => void; reject: (e: unknown) => void }>();

function getWorker(): Worker | null {
  if (workerBroken || typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./waveform-peaks.worker', import.meta.url), { type: 'module' });
  } catch {
    workerBroken = true;
    return null;
  }
  worker.onmessage = ({ data }: MessageEvent<PeaksResponse>) => {
    pending.get(data.id)?.resolve(data);
    pending.delete(data.id);
  };
  worker.onerror = (event) => {
    event.preventDefault();
    workerBroken = true;
    worker?.terminate();
    worker = null;
    for (const entry of pending.values()) entry.reject(event);
    pending.clear();
  };
  return worker;
}

/**
 * One pass over the track off the main thread: waveform peaks, 3-band colours
 * and (optionally) downsampled key/BPM signals. Channel data is
 * structured-cloned (a memcpy); the AudioBuffer itself stays intact.
 */
export function computePeaks(buffer: AudioBuffer, withAnalysisSignals: boolean): Promise<PeaksResponse> {
  const request: PeaksRequest = {
    id: ++nextId,
    left: buffer.getChannelData(0),
    right: buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null,
    sampleRate: buffer.sampleRate,
    withAnalysisSignals,
  };
  const target = getWorker();
  if (!target) return Promise.resolve(buildPeaks(request));
  return new Promise<PeaksResponse>((resolve, reject) => {
    pending.set(request.id, { resolve, reject });
    target.postMessage(request);
  }).catch(() => buildPeaks(request));
}
