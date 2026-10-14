export interface TrackMetadata {
  artwork: Blob | null;
  displayName: string | null;
}

export async function extractTrackMetadata(file: Blob): Promise<TrackMetadata> {
  try {
    const { parseBlob, selectCover } = await import('music-metadata');
    const metadata = await parseBlob(file, { duration: false });
    const artist = metadata.common.artist?.trim();
    const title = metadata.common.title?.trim();
    const displayName = artist && title ? `${artist} - ${title}` : null;
    const picture = selectCover(metadata.common.picture);
    if (
      !picture ||
      !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(picture.format)
    ) {
      return { artwork: null, displayName };
    }
    return { artwork: new Blob([new Uint8Array(picture.data).buffer], { type: picture.format }), displayName };
  } catch {
    // Missing or malformed metadata must not prevent audio playback.
    return { artwork: null, displayName: null };
  }
}
