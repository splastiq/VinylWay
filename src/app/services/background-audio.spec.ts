// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { BackgroundAudio } from './background-audio';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });
it('routes real audio to a media element and requests playback audio-session mode', async () => {
  const session = { type: 'auto' };
  vi.stubGlobal('navigator', { audioSession: session });
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  const gain = { connect: vi.fn(), disconnect: vi.fn() };
  const output = { stream: {}, disconnect: vi.fn() };
  const context = { createMediaStreamDestination: () => output, destination: {} };
  const background = new BackgroundAudio({ play: vi.fn(), pause: vi.fn(), seek: vi.fn() });
  background.attach(context as unknown as AudioContext, gain as unknown as GainNode);
  background.unlock(); await Promise.resolve();
  expect(session.type).toBe('playback'); expect(play).toHaveBeenCalled();
  expect(gain.connect).toHaveBeenCalledWith(output);
  expect(gain.disconnect).toHaveBeenCalledWith(context.destination);
  expect(document.querySelector('audio')?.srcObject).toBe(output.stream);
  background.destroy(); expect(document.querySelector('audio')).toBeNull();
});
it('registers lock-screen commands and removes them on disposal', () => {
  const handlers = new Map<string, ((data?: unknown) => void) | null>();
  const mediaSession = { setActionHandler: (action: string, handler: ((data?: unknown) => void) | null) => handlers.set(action, handler) };
  vi.stubGlobal('navigator', { mediaSession });
  const actions = { play: vi.fn(), pause: vi.fn(), seek: vi.fn() };
  const background = new BackgroundAudio(actions);
  handlers.get('play')?.(); handlers.get('pause')?.(); handlers.get('seekto')?.({ seekTime: 12 });
  expect(actions.play).toHaveBeenCalledOnce(); expect(actions.pause).toHaveBeenCalledOnce(); expect(actions.seek).toHaveBeenCalledWith(12);
  background.destroy(); expect(handlers.get('play')).toBeNull();
});
