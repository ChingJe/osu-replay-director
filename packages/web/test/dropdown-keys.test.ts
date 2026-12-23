/** The arrows in a menu, from an item and from a heading that was clicked. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { openContextMenu } from '../src/ui/dropdown.ts';
import { FakeElement, installFakeDom } from './fake-dom.ts';

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 800, addEventListener: () => {} });
  vi.stubGlobal('getComputedStyle', () => ({}));
});
afterEach(() => vi.unstubAllGlobals());

it.each([
  ['the heading', null, 'ArrowUp', 'c'],
  ['the heading', null, 'ArrowDown', 'a'],
  ['the first item', 'a', 'ArrowUp', 'c'],
  ['the last item', 'c', 'ArrowDown', 'a'],
  ['an item', 'b', 'ArrowUp', 'a'],
])('from %s (%s) %s goes to %s', (_, from, key, to) => {
  const items = ['a', 'b', 'c'].map((name) => ({ name, label: name, icon: null, run: () => {} }));
  openContextMenu(items, 0, 0);
  const menu = FakeElement.body.querySelector('.menu')!;
  const start = from === null ? menu : menu.querySelector(`[data-item="${from}"]`)!;
  start.focus();
  start.dispatch('keydown', { key });
  expect(FakeElement.focused?.getAttribute('data-item')).toBe(to);
});
