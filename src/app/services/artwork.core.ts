// Shared by the app and `artwork.worker.ts`: no DOM-only APIs here.

export interface TrackMetadata {
  artwork: Blob | null;
  /** False when the artwork still has its original size (no OffscreenCanvas). */
  artworkResized: boolean;
  displayName: string | null;
  title: string | null;
  artist: string | null;
}

/**
 * Worker → main thread payload. Artwork travels as a transferable ArrayBuffer:
 * WebKit has a history of Blobs that become unreadable after crossing threads.
 */
export interface SerializedTrackMetadata extends Omit<TrackMetadata, 'artwork'> {
  artworkBytes: ArrayBuffer | null;
  artworkType: string | null;
}

export interface ArtworkWorkerRequest {
  id: number;
  bytes: ArrayBuffer;
  mimeType: string;
}

export type ArtworkWorkerResponse =
  | { id: number; metadata: SerializedTrackMetadata; error?: undefined }
  | { id: number; error: string; metadata?: undefined };

/**
 * The label is at most ~140 CSS px (≈280 device px), so 512 px keeps it crisp
 * while a 3000×3000 cover would cost ~36 MB of decoded texture per layer.
 */
export const ARTWORK_MAX_SIZE = 512;

const SUPPORTED_FORMATS = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export const EMPTY_METADATA: TrackMetadata = {
  artwork: null,
  artworkResized: true,
  displayName: null,
  title: null,
  artist: null,
};

export function describeError(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

/** Downscales with OffscreenCanvas; returns `null` when unavailable or failed. */
export async function downscaleWithOffscreenCanvas(blob: Blob): Promise<Blob | null> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') return null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return null;
  }
  try {
    const scale = ARTWORK_MAX_SIZE / Math.min(bitmap.width, bitmap.height);
    if (!(scale < 1)) return blob; // already small enough
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, width, height);
    return await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
  } catch {
    return null;
  } finally {
    bitmap.close();
  }
}

/**
 * Parses tags and cover. Throws on failure so callers can fall back to another
 * strategy instead of silently showing the filename.
 */
export async function parseTrackMetadata(
  source: Blob | Uint8Array,
  mimeType = '',
): Promise<TrackMetadata> {
  const { parseBlob, parseBuffer, selectCover } = await import('music-metadata');
  const metadata =
    source instanceof Uint8Array
      ? await parseBuffer(
          source,
          { mimeType: mimeType || undefined, size: source.length },
          { duration: false },
        )
      : await parseBlob(source, { duration: false });
  const artist = metadata.common.artist?.trim() || null;
  const title = metadata.common.title?.trim() || null;
  const displayName = artist && title ? `${artist} - ${title}` : null;
  const picture = selectCover(metadata.common.picture);
  if (!picture || !SUPPORTED_FORMATS.includes(picture.format)) {
    return { ...EMPTY_METADATA, displayName, title, artist };
  }
  const original = new Blob([new Uint8Array(picture.data).buffer], { type: picture.format });
  const resized = await downscaleWithOffscreenCanvas(original);
  return {
    artwork: resized ?? original,
    artworkResized: resized !== null,
    displayName,
    title,
    artist,
  };
}
