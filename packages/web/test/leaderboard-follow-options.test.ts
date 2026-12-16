/**
 * The inspector's rows for how a leaderboard of the built-in styles (the five sets, and Classic,
 * Avatar + grade, Compact rows and Showcase cards) follows the play: the list is always there, the position and the scroll time are greyed while the list
 * stays at the top, and an element stored by v0.1.0, which has none of them, follows.
 */
import { BUILTIN_STYLES } from '@ord/core';
import { describe, expect, it } from 'vitest';
import { rowEnabled } from '../src/ui/options-form.ts';
import { LOOK_IDS } from '../../core/src/theme/looks.ts';

describe.each([...LOOK_IDS, 'classic', 'avatar', 'compact', 'card'])(
  'the %s leaderboard’s options',
  (set) => {
    const schema = BUILTIN_STYLES.get(`builtin:leaderboard.${set}`)!.options;
    const row = (key: string) => schema.find((spec) => spec.key === key)!;

    it('lists the list, the position and the scroll time one after the other', () => {
      const keys = schema.map((spec) => spec.key);
      const at = keys.indexOf('listMode');
      expect(keys.slice(at, at + 3)).toEqual(['listMode', 'anchor', 'scrollTime']);
      expect(row('listMode')).toMatchObject({ label: 'List', default: 'follow' });
    });

    it('greys the position and the scroll time while the list stays at the top', () => {
      for (const key of ['anchor', 'scrollTime']) {
        expect(rowEnabled(row(key), schema, { listMode: 'follow' }), key).toBe(true);
        expect(rowEnabled(row(key), schema, { listMode: 'top' }), key).toBe(false);
      }
      expect(rowEnabled(row('listMode'), schema, { listMode: 'top' })).toBe(true);
    });

    it('has an element stored by v0.1.0, with no value for any of them, follow the play', () => {
      const stored = { rows: 8, order: 'score' };
      for (const key of ['anchor', 'scrollTime']) {
        expect(rowEnabled(row(key), schema, stored), key).toBe(true);
      }
    });
  },
);
