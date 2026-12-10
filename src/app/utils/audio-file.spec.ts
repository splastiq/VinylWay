import { describe, expect, it } from 'vitest';
import { isAudioFile } from './audio-file';

describe('audio drop validation', () => {
  it('accepts audio MIME types and files without an extension', () => {
    expect(isAudioFile({ name: 'track', type: 'audio/mpeg' })).toBe(true);
  });
  it.each(['track.MP3', 'track.wav', 'track.flac', 'track.m4a', 'track.ogg'])('accepts %s without MIME metadata', name => {
    expect(isAudioFile({ name, type: '' })).toBe(true);
  });
  it.each(['cover.png', 'document.pdf', 'folder', 'track.mp3.exe'])('rejects %s', name => {
    expect(isAudioFile({ name, type: '' })).toBe(false);
  });
});
