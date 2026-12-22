/** The Media row of a file that has just arrived. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { el } from '../src/dom.ts';
import { ArrivedRow } from '../src/studio/media/arrived-row.ts';
import { installFakeDom } from './fake-dom.ts';

let now: number;
let scrolled: HTMLElement[];

beforeEach(() => {
  installFakeDom();
  now = 5000;
  scrolled = [];
  vi.stubGlobal('performance', { now: () => now });
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => run());
});
afterEach(() => vi.unstubAllGlobals());

function rowOf(arrived: ArrivedRow, sha256: string): HTMLElement {
  const row = el('div');
  row.scrollIntoView = () => scrolled.push(row);
  arrived.show(row, sha256);
  return row;
}
const isNew = (row: HTMLElement): boolean => row.classList.contains('is-new');

it('stands out from when it is first drawn, goes on when drawn again, and ends', () => {
  const arrived = new ArrivedRow();
  expect(isNew(rowOf(arrived, 'a'))).toBe(false);
  arrived.mark('a');
  now += 60_000;
  expect(isNew(rowOf(arrived, 'b'))).toBe(false);
  const first = rowOf(arrived, 'a');
  expect(isNew(first)).toBe(true);
  expect(scrolled).toEqual([first]);
  now += 600;
  const again = rowOf(arrived, 'a');
  expect(isNew(again)).toBe(true);
  expect(again.style.animationDelay).toBe('-600ms');
  expect(scrolled).toEqual([first]);
  now += 1000;
  expect(isNew(rowOf(arrived, 'a'))).toBe(false);
  now -= 1000;
  expect(isNew(rowOf(arrived, 'a'))).toBe(false);
});
