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
  beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('OfflineAudioContext', class { async decodeAudioData() { return buffer(); } });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:cover');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    vi.mocked(extractTrackMetadata).mockResolvedValue(EMPTY_METADATA);
    TestBed.configureTestingModule({ providers: [
      AudioService,
      { provide: TrackStorageService, useValue: { read: () => new Promise(() => {}), save: vi.fn() } },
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
