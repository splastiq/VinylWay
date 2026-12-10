interface PlaybackSessionNavigator extends Navigator {
  audioSession?: { type: string };
}

/** Media Session integration only; audio always goes directly to AudioContext.destination. */
export class BackgroundAudio {

  constructor(private readonly actions: {
    play: () => void; pause: () => void; seek: (time: number) => void;
  }) {
    const session = navigator.mediaSession;
    if (session) {
      for (const [action, handler] of [
        ['play', actions.play], ['pause', actions.pause], ['stop', actions.pause],
        ['seekto', (details: MediaSessionActionDetails) => {
          if (details.seekTime !== undefined) actions.seek(details.seekTime);
        }],
      ] as const) {
        try { session.setActionHandler(action, handler); } catch { /* Optional action. */ }
      }
    }
  }

  unlock(): void {
    try {
      const audioSession = (navigator as PlaybackSessionNavigator).audioSession;
      if (audioSession) audioSession.type = 'playback';
    } catch { /* Feature is optional. */ }
  }

  metadata(title: string, artist: string | null, artwork: string | null): void {
    if (!navigator.mediaSession || typeof MediaMetadata === 'undefined') return;
    navigator.mediaSession.metadata = new MediaMetadata({ title, artist: artist ?? '',
      artwork: artwork ? [{ src: artwork }] : [] });
  }

  playing(playing: boolean): void {
    if (navigator.mediaSession) navigator.mediaSession.playbackState = playing ? 'playing' : 'paused';
  }

  position(duration: number, position: number, speed: number): void {
    if (!(duration > 0) || !navigator.mediaSession?.setPositionState) return;
    try { navigator.mediaSession.setPositionState({ duration, position: Math.max(0, Math.min(position, duration)),
      playbackRate: Math.max(0.01, Math.abs(speed)) }); } catch { /* Unsupported device state. */ }
  }

  destroy(): void {
    if (navigator.mediaSession) {
      for (const action of ['play', 'pause', 'stop', 'seekto'] as const) {
        try { navigator.mediaSession.setActionHandler(action, null); } catch {}
      }
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = 'none';
    }
  }
}
