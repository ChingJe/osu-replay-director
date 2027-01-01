import { expect, it } from 'vitest';
import { boardsVersionOf } from '../src/playback/boards-version.ts';

const played = (boardsVersion: number) => ({ widgetFeed: { boardsVersion } });

it('changes when a board of either play arrives', () => {
  const before = boardsVersionOf(played(1), [{ session: played(1) }]);
  expect(boardsVersionOf(played(2), [{ session: played(1) }])).not.toBe(before);
  expect(boardsVersionOf(played(1), [{ session: played(2) }])).not.toBe(before);
});

it('is there before the plays are', () => {
  expect(boardsVersionOf(null, [{ session: null }, { session: { widgetFeed: null } }])).toBe(0);
});
