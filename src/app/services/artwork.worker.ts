/// <reference lib="webworker" />
import {
  ArtworkWorkerRequest,
  ArtworkWorkerResponse,
  describeError,
  parseTrackMetadata,
} from './artwork.core';

addEventListener('message', async ({ data }: MessageEvent<ArtworkWorkerRequest>) => {
  let response: ArtworkWorkerResponse;
  const transfer: Transferable[] = [];
  try {
    const { artwork, ...rest } = await parseTrackMetadata(new Uint8Array(data.bytes), data.mimeType);
    const artworkBytes = artwork ? await artwork.arrayBuffer() : null;
    if (artworkBytes) transfer.push(artworkBytes);
    response = {
      id: data.id,
      metadata: { ...rest, artworkBytes, artworkType: artwork?.type || null },
    };
  } catch (error) {
    // Report instead of answering "no tags", so the app can retry on the main thread.
    response = { id: data.id, error: describeError(error) };
  }
  postMessage(response, transfer);
});
