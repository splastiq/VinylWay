/// <reference lib="webworker" />
import { readTrackMetadata } from './artwork.core';

interface ArtworkRequest {
  id: number;
  file: Blob;
}

addEventListener('message', async ({ data }: MessageEvent<ArtworkRequest>) => {
  const metadata = await readTrackMetadata(data.file);
  postMessage({ id: data.id, metadata });
});
