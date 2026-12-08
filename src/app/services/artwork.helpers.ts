import {
  ARTWORK_MAX_SIZE,
  TrackMetadata,
  downscaleWithOffscreenCanvas,
  readTrackMetadata,
} from './artwork.core';

export type { TrackMetadata } from './artwork.core';

let worker: Worker | null = null;
let workerBroken = false;
let nextId = 0;
const pending = new Map<number, (metadata: TrackMetadata | null) => void>();

function getWorker(): Worker | null {
  if (workerBroken || typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./artwork.worker', import.meta.url), { type: 'module' });
  } catch {
    workerBroken = true;
    return null;
  }
  worker.onmessage = ({ data }: MessageEvent<{ id: number; metadata: TrackMetadata }>) => {
    pending.get(data.id)?.(data.metadata);
    pending.delete(data.id);
  };
  worker.onerror = (event) => {
    event.preventDefault();
    workerBroken = true;
    worker?.terminate();
    worker = null;
    for (const resolve of pending.values()) resolve(null);
    pending.clear();
  };
  return worker;
}

function readInWorker(file: Blob): Promise<TrackMetadata | null> {
  const target = getWorker();
  if (!target) return Promise.resolve(null);
  const id = ++nextId;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    target.postMessage({ id, file });
  });
}

/** Main-thread fallback for engines without OffscreenCanvas. */
async function downscaleOnMainThread(blob: Blob): Promise<Blob> {
  const offscreen = await downscaleWithOffscreenCanvas(blob);
  if (offscreen) return offscreen;
  try {
    const bitmap = await createImageBitmap(blob);
    try {
      const scale = ARTWORK_MAX_SIZE / Math.min(bitmap.width, bitmap.height);
      if (!(scale < 1)) return blob;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return blob;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const result = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.85),
      );
      // Release the canvas backing store right away (iOS caps total canvas memory).
      canvas.width = canvas.height = 0;
      return result ?? blob;
    } finally {
      bitmap.close();
    }
  } catch {
    return blob;
  }
}

/**
 * Parses tags and downsizes the cover (≤512 px) in a Web Worker so neither
 * parsing nor decoding a multi-megapixel JPEG touches the UI thread.
 */
export async function extractTrackMetadata(file: Blob): Promise<TrackMetadata> {
  const metadata = (await readInWorker(file)) ?? (await readTrackMetadata(file));
  if (metadata.artwork && !metadata.artworkResized) {
    return {
      ...metadata,
      artwork: await downscaleOnMainThread(metadata.artwork),
      artworkResized: true,
    };
  }
  return metadata;
}
