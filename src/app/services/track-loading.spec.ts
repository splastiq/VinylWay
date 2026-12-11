// @vitest-environment jsdom
import '@angular/compiler';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { AudioService } from './audio.service';
import { TrackStorageService } from './track-storage.service';
import { PreferencesService } from './preferences.service';
import { extractTrackMetadata } from './artwork.helpers';
import { EMPTY_METADATA, TrackMetadata } from './artwork.core';

vi.mock('./artwork.helpers', () => ({ extractTrackMetadata: vi.fn() }));
TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());

function file(name: string): File {
  return { name, size: 20, lastModified: 1, arrayBuffer: async () => new ArrayBuffer(8) } as File;
}
function buffer(): AudioBuffer {
  return { duration: 10, sampleRate: 44100, length: 441000, numberOfChannels: 1,
    getChannelData: () => new Float32Array(10) } as unknown as AudioBuffer;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
async function settle() { for (let i = 0; i < 10; i++) await Promise.resolve(); }

describe('track preparation readiness', () => {
  let audio: AudioService;
  let storedTrack: ReturnType<typeof deferred<File | null>>;
  beforeEach(() => {
    storedTrack = deferred<File | null>();
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('OfflineAudioContext', class { async decodeAudioData() { return buffer(); } });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:cover');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.mocked(extractTrackMetadata).mockResolvedValue(EMPTY_METADATA);
    TestBed.configureTestingModule({ providers: [
      AudioService,
      { provide: TrackStorageService, useValue: { read: () => storedTrack.promise, save: vi.fn() } },
      { provide: PreferencesService, useValue: { pitchRange: signal(8), realisticMotor: signal(false) } },
    ] });
    audio = TestBed.inject(AudioService);
  });
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks(); vi.unstubAllGlobals();
  });

  it('does not enable playback until decoding, metadata and waveform are ready', async () => {
    const metadata = deferred<TrackMetadata>();
    vi.mocked(extractTrackMetadata).mockReturnValueOnce(metadata.promise);
    const loading = audio.loadTrack(file('one.mp3'));
    await settle();
    expect(audio.buffer()).not.toBeNull();
    expect(audio.trackReady()).toBe(false);
    audio.finishWaveformPreparation(audio.buffer()!);
    expect(audio.trackReady()).toBe(false);
    metadata.resolve(EMPTY_METADATA);
    await loading;
    expect(audio.trackReady()).toBe(true);
  });

  it('restores tags from a byte snapshot without rereading the stored file after decoding', async () => {
    const bytes = new ArrayBuffer(8);
    const read = vi.fn().mockResolvedValueOnce(bytes).mockRejectedValue(new Error('Stored file cannot be reread'));
    const restored = { ...file('last.mp3'), type: 'audio/mpeg', arrayBuffer: read } as File;
    vi.spyOn(OfflineAudioContext.prototype, 'decodeAudioData').mockImplementation(async (input) => {
      structuredClone(input, { transfer: [input] });
      return buffer();
    });
    vi.mocked(extractTrackMetadata).mockResolvedValueOnce({ ...EMPTY_METADATA,
      title: 'Saved title', artist: 'Saved artist', displayName: 'Saved artist - Saved title' });
    storedTrack.resolve(restored);
    await settle();
    expect(read).toHaveBeenCalledTimes(1);
    const snapshot = vi.mocked(extractTrackMetadata).mock.calls[0][0];
    expect(snapshot).not.toBe(restored);
    expect(snapshot.size).toBe(8);
    expect(snapshot.type).toBe('audio/mpeg');
    expect(bytes.byteLength).toBe(0);
    expect(audio.trackTitle()).toBe('Saved title');
    expect(audio.trackArtist()).toBe('Saved artist');
    expect(TestBed.inject(TrackStorageService).save).toHaveBeenCalledWith(snapshot);
  });

  it('waits for the matching artwork decode but ignores stale image events', async () => {
    vi.mocked(extractTrackMetadata).mockResolvedValueOnce({ ...EMPTY_METADATA, artwork: new Blob(['cover']) });
    await audio.loadTrack(file('cover.mp3'));
    audio.finishWaveformPreparation(audio.buffer()!);
    expect(audio.trackReady()).toBe(false);
    audio.finishArtwork('blob:previous-cover');
    expect(audio.trackReady()).toBe(false);
    audio.finishArtwork('blob:cover');
    expect(audio.trackReady()).toBe(true);
  });

  it('does not let previous track completion clear new loading states', async () => {
    const metadata = deferred<TrackMetadata>();
    vi.mocked(extractTrackMetadata).mockReturnValueOnce(metadata.promise);
    const first = audio.loadTrack(file('first.mp3'));
    await settle();
    const previous = audio.buffer()!;
    await audio.loadTrack(file('second.mp3'));
    audio.finishWaveformPreparation(previous);
    expect(audio.waveformLoading()).toBe(true);
    metadata.resolve({ ...EMPTY_METADATA, title: 'Stale title', displayName: 'Stale title' });
    await first;
    expect(audio.trackTitle()).toBe('second.mp3');
    audio.finishWaveformPreparation(audio.buffer()!);
    expect(audio.trackReady()).toBe(true);
  });
});
