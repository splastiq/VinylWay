// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { BackgroundAudio } from './background-audio';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); });
it('requests playback audio-session mode without creating a media output or playing HTML audio', () => {
  const session = { type: 'auto' };
  vi.stubGlobal('navigator', { audioSession: session });
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  const background = new BackgroundAudio({ play: vi.fn(), pause: vi.fn(), seek: vi.fn() });
  background.unlock();
  expect(session.type).toBe('playback'); expect(play).not.toHaveBeenCalled();
  expect(document.querySelector('audio')).toBeNull();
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
