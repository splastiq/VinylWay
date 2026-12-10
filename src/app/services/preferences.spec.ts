// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PreferencesService } from './preferences.service';

let preferences: PreferencesService;
beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
  preferences = new PreferencesService();
});
afterEach(() => { preferences.ngOnDestroy(); vi.unstubAllGlobals(); });
it('cycles beat sizes 4, 8, 16, 32 and persists the selection', () => {
  preferences.setLoopBeats(4);
  for (const size of [8, 16, 32, 4]) { preferences.cycleLoopBeats(); expect(preferences.loopBeats()).toBe(size); }
  expect(localStorage.getItem('vinyl-way-loop-beats')).toBe('4');
});
it('updates shared accent variables and persists the color', () => {
  preferences.setAccent('blue');
  expect(preferences.accentColor()).toBe('#409cff');
  expect(document.documentElement.style.getPropertyValue('--accent')).toBe('#409cff');
  expect(localStorage.getItem('vinyl-way-accent')).toBe('blue');
});
it('remembers mute and reverse button visibility independently', () => {
  preferences.toggleMuteButton(); preferences.toggleReverseButton();
  expect(preferences.showMute()).toBe(false); expect(preferences.showReverse()).toBe(false);
  expect(localStorage.getItem('vinyl-way-mute')).toBe('hidden');
});
