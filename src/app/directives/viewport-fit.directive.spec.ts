import '@angular/compiler';
import { expect, it } from 'vitest';
import { visibleHeight } from './viewport-fit.directive';

it('uses the drawable viewport rather than the physical screen height', () => {
  expect(visibleHeight(793, 0, 0)).toBe(793);
});
it('does not count the visual viewport offset twice', () => {
  expect(visibleHeight(793, 59, 0)).toBe(793);
});
it('subtracts any container offset within the visible area', () => {
  expect(visibleHeight(793, 0, 20)).toBe(773);
});
it('does not produce negative heights when the viewport is temporarily collapsed', () => {
  expect(visibleHeight(0, 0, 20)).toBe(0);
});
