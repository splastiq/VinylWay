import { buildPeaks, PeaksRequest, WaveformPeaks } from './waveform-peaks';

let worker: Worker | null = null;
let workerBroken = false;
let nextId = 0;
const pending = new Map<number, { resolve: (p: WaveformPeaks) => void; reject: (e: unknown) => void }>();

function getWorker(): Worker | null {
  if (workerBroken || typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./waveform-peaks.worker', import.meta.url), { type: 'module' });
  } catch {
    workerBroken = true;
    return null;
  }
  worker.onmessage = ({ data }: MessageEvent<WaveformPeaks>) => {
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
 * Computes normalized per-bin peaks off the main thread. Channel data is
 * structured-cloned (a memcpy); the AudioBuffer itself stays intact.
 */
export function computePeaks(buffer: AudioBuffer): Promise<WaveformPeaks> {
  const request: PeaksRequest = {
    id: ++nextId,
    left: buffer.getChannelData(0),
    right: buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null,
    sampleRate: buffer.sampleRate,
  };
  const target = getWorker();
  if (!target) return Promise.resolve(buildPeaks(request));
  return new Promise<WaveformPeaks>((resolve, reject) => {
    pending.set(request.id, { resolve, reject });
    target.postMessage(request);
  }).catch(() => buildPeaks(request));
}
