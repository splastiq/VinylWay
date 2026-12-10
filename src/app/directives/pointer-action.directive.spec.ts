// @vitest-environment jsdom
import '@angular/compiler';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PointerActionDirective } from './pointer-action.directive';

TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
let counts: { taps: number; holds: number };
let directive: PointerActionDirective;
let event: PointerEvent;
beforeEach(() => {
  vi.useFakeTimers();
  directive = TestBed.runInInjectionContext(() => new PointerActionDirective());
  Object.defineProperties(directive, { activateOnRelease: { value: () => true }, longPress: { value: () => true } });
  counts = { taps: 0, holds: 0 };
  directive.activated.subscribe(() => counts.taps++);
  directive.longPressed.subscribe(() => counts.holds++);
  const button = document.createElement('button');
  button.setPointerCapture = vi.fn();
  event = { pointerId: 1, button: 0, currentTarget: button, preventDefault: vi.fn() } as unknown as PointerEvent;
});
afterEach(() => { directive.ngOnDestroy(); TestBed.resetTestingModule(); vi.useRealTimers(); });
it('activates a tap once on release', () => {
  directive.onDown(event); vi.advanceTimersByTime(200); directive.onUp(event);
  expect(counts.taps).toBe(1); expect(counts.holds).toBe(0);
});
it('cycles on a hold without toggling the loop when released', () => {
  directive.onDown(event); vi.advanceTimersByTime(700); directive.onUp(event);
  expect(counts.taps).toBe(0); expect(counts.holds).toBe(1);
});
it('cancels the timer on pointer cancellation or blur', () => {
  directive.onDown(event); directive.cancel(event); vi.advanceTimersByTime(700);
  expect(counts.holds).toBe(0); expect(counts.taps).toBe(0);
});
it('supports holding Space from the keyboard', () => {
  const key = new KeyboardEvent('keydown', { key: ' ' });
  directive.onKey(key, true); vi.advanceTimersByTime(600); directive.onKey(key, false);
  expect(counts.holds).toBe(1); expect(counts.taps).toBe(0);
});
