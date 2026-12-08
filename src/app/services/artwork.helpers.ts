import {
  ARTWORK_MAX_SIZE,
  ArtworkWorkerRequest,
  ArtworkWorkerResponse,
  EMPTY_METADATA,
  TrackMetadata,
  describeError,
  downscaleWithOffscreenCanvas,
  parseTrackMetadata,
} from './artwork.core';

export type { TrackMetadata } from './artwork.core';

/** A stuck worker must never leave the UI with only the filename. */
const WORKER_TIMEOUT_MS = 10_000;

let worker: Worker | null = null;
let workerBroken = false;
let nextId = 0;
const pending = new Map<number, (metadata: TrackMetadata | null) => void>();

function disableWorker(reason: string): void {
  console.warn(`[metadata] worker disabled, using main thread: ${reason}`);
  workerBroken = true;
  worker?.terminate();
  worker = null;
  for (const resolve of pending.values()) resolve(null);
  pending.clear();
}

function getWorker(): Worker | null {
  if (workerBroken || typeof Worker === 'undefined') return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./artwork.worker', import.meta.url), { type: 'module' });
  } catch (error) {
    disableWorker(describeError(error));
    return null;
  }
  worker.onmessage = ({ data }: MessageEvent<ArtworkWorkerResponse>) => {
    const resolve = pending.get(data.id);
    pending.delete(data.id);
    if (!resolve) return;
    if (data.error !== undefined) {
      console.warn(`[metadata] worker failed: ${data.error}`);
      resolve(null);
      return;
    }
    const { artworkBytes, artworkType, ...rest } = data.metadata;
    resolve({
      ...rest,
      artwork: artworkBytes ? new Blob([artworkBytes], { type: artworkType ?? '' }) : null,
    });
  };
  worker.onerror = (event) => {
    event.preventDefault();
    disableWorker(event.message || 'failed to load');
  };
  worker.onmessageerror = () => disableWorker('message could not be deserialized');
  return worker;
}

async function readInWorker(file: Blob): Promise<TrackMetadata | null> {
  if (!getWorker()) return null;
  // Bytes are read here and transferred: a File from IndexedDB or <input> is
  // not reliably readable after crossing into a worker on WebKit.
  let bytes: ArrayBuffer;
  try {
    bytes = await file.arrayBuffer();
  } catch {
    return null;
  }
  const target = getWorker();
  if (!target) return null;
  const id = ++nextId;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (!pending.delete(id)) return;
      console.warn('[metadata] worker timed out');
      resolve(null);
    }, WORKER_TIMEOUT_MS);
    pending.set(id, (metadata) => {
      clearTimeout(timer);
      resolve(metadata);
    });
    const request: ArtworkWorkerRequest = { id, bytes, mimeType: file.type };
    target.postMessage(request, [bytes]);
  });
}

async function readOnMainThread(file: Blob): Promise<TrackMetadata> {
  try {
    return await parseTrackMetadata(file);
  } catch (error) {
    // Missing or malformed metadata must not prevent audio playback.
    console.warn(`[metadata] could not read tags: ${describeError(error)}`);
    return EMPTY_METADATA;
  }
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
 * parsing nor decoding a multi-megapixel JPEG touches the UI thread. Any worker
 * failure (load error, parse error, timeout) falls back to the main thread.
 */
export async function extractTrackMetadata(file: Blob): Promise<TrackMetadata> {
  const metadata = (await readInWorker(file)) ?? (await readOnMainThread(file));
  if (metadata.artwork && !metadata.artworkResized) {
    return {
      ...metadata,
      artwork: await downscaleOnMainThread(metadata.artwork),
      artworkResized: true,
    };
  }
  return metadata;
}
