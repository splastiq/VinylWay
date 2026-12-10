// @vitest-environment jsdom
import '@angular/compiler';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BrowserTestingModule, platformBrowserTesting } from '@angular/platform-browser/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PreferencesService } from './preferences.service';
import { ScreenAwakeService } from './screen-awake.service';

TestBed.initTestEnvironment(BrowserTestingModule, platformBrowserTesting());
let service: ScreenAwakeService;
let enabled = signal(true);
let hidden = false;
let lock: EventTarget & { released: boolean; release: ReturnType<typeof vi.fn> };
let request: ReturnType<typeof vi.fn>;
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

beforeEach(() => {
  enabled = signal(true); hidden = false;
  lock = Object.assign(new EventTarget(), { released: false, release: vi.fn(async () => {
    lock.released = true; lock.dispatchEvent(new Event('release'));
  }) });
  request = vi.fn(async () => lock);
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', { wakeLock: { request } });
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  TestBed.configureTestingModule({ providers: [ScreenAwakeService,
    { provide: PreferencesService, useValue: { keepScreenOn: enabled } }] });
  service = TestBed.inject(ScreenAwakeService);
});
afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('requests a screen wake lock on interaction while enabled', async () => {
  document.dispatchEvent(new Event('pointerdown')); await settle();
  expect(request).toHaveBeenCalledWith('screen'); expect(service.active()).toBe(true);
});
it('releases on hiding and reacquires on return', async () => {
  document.dispatchEvent(new Event('pointerdown')); await settle();
  hidden = true; document.dispatchEvent(new Event('visibilitychange')); await settle();
  expect(lock.release).toHaveBeenCalledOnce(); expect(service.active()).toBe(false);
  hidden = false; document.dispatchEvent(new Event('visibilitychange')); await settle();
  expect(request).toHaveBeenCalledTimes(2);
});
it('does not retain an asynchronously granted lock after the user disables the setting', async () => {
  let resolve!: (value: typeof lock) => void;
  request.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  document.dispatchEvent(new Event('pointerdown'));
  enabled.set(false); resolve(lock); await settle();
  expect(lock.release).toHaveBeenCalledOnce(); expect(service.active()).toBe(false);
});
it('handles denied requests without claiming the screen is kept awake', async () => {
  request.mockRejectedValueOnce(new Error('NotAllowedError'));
  document.dispatchEvent(new Event('pointerdown')); await settle();
  expect(service.active()).toBe(false); expect(service.notice()).toContain('did not allow');
});
it('reports unsupported or insecure environments without requesting a lock', async () => {
  vi.stubGlobal('isSecureContext', false);
  document.dispatchEvent(new Event('pointerdown')); await settle();
  expect(request).not.toHaveBeenCalled(); expect(service.notice()).toContain('HTTPS');
});
