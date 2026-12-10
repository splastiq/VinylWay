interface PlaybackSessionNavigator extends Navigator {
  audioSession?: { type: string };
}

/** Use a real media-element output (not a silent keepalive) for iOS background playback. */
export class BackgroundAudio {
  private element: HTMLAudioElement | null = null;
  private context: AudioContext | null = null;
  private gain: GainNode | null = null;
  private stream: MediaStreamAudioDestinationNode | null = null;
  private direct = true;
  private readonly onPause = () => this.actions.pause();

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

  attach(context: AudioContext, gain: GainNode): void {
    this.context = context;
    this.gain = gain;
    try {
      this.stream = context.createMediaStreamDestination();
      gain.connect(this.stream);
      const audio = document.createElement('audio');
      audio.hidden = true;
      audio.setAttribute('playsinline', '');
      audio.setAttribute('aria-hidden', 'true');
      audio.srcObject = this.stream.stream;
      audio.addEventListener('pause', this.onPause);
      document.body.append(audio);
      this.element = audio;
    } catch (error) {
      console.warn('[audio] media output unavailable; using direct output', error);
    }
  }

  unlock(): void {
    try {
      const audioSession = (navigator as PlaybackSessionNavigator).audioSession;
      if (audioSession) audioSession.type = 'playback';
    } catch { /* Feature is optional. */ }
    const audio = this.element;
    if (!audio || !audio.paused) return;
    void audio.play().then(() => {
      if (this.direct && this.context && this.gain) {
        this.gain.disconnect(this.context.destination);
        this.direct = false;
      }
    }).catch(() => {
      // pointerup/touchend retries this within the same first tap on iOS.
    });
  }

  sleep(): void { this.element?.pause(); }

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
    this.element?.removeEventListener('pause', this.onPause);
    this.element?.pause();
    if (this.element) { this.element.srcObject = null; this.element.remove(); }
    this.gain = null;
    this.context = null;
    this.stream?.disconnect();
    if (navigator.mediaSession) {
      for (const action of ['play', 'pause', 'stop', 'seekto'] as const) {
        try { navigator.mediaSession.setActionHandler(action, null); } catch {}
      }
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = 'none';
    }
  }
}
