/**
 * The `Other rows` option of the sets' leaderboards: how strongly the rows of the other players
 * show. A new leaderboard has its set's default (what a leaderboard stored before the option
 * existed drew is written into it by the upgrade of what it stored).
 */
import { describe, expect, it } from 'vitest';
import { resolveStoredOptions } from '../src/scenes/stored-options.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import type { GroupFrame } from '../src/style-packs/run/frame-types.ts';
import { find, setDrawing, state } from './set-pack-draw.ts';
import { CHECKED_SETS } from './set-pack-states.ts';

/** What each set dims the other rows to by default, per cent, and what stays solid when it does. */
const DEFAULTS = {
  arc: 55,
  block: 60,
  hairline: 60,
  arcade: 65,
  riso: 100,
  visor: 60,
  facet: 70,
} as const;

describe('the Other rows option', () => {
  for (const { tokens } of CHECKED_SETS) {
    const styleId = `builtin:leaderboard.${tokens.id}`;
    const style = BUILTIN_STYLES.get(styleId)!;
    const spec = style.options.find((entry) => entry.key === 'otherRows');

    it(`is ${DEFAULTS[tokens.id as keyof typeof DEFAULTS]}% for a new ${tokens.id} leaderboard`, () => {
      expect(spec).toMatchObject({ kind: 'number', unit: '%', max: 100 });
      expect(spec!.default).toBe(DEFAULTS[tokens.id as keyof typeof DEFAULTS]);
      expect(resolveStoredOptions(style, {}).values).toMatchObject({ rows: 8 });
    });

    it(`dims the other rows of the ${tokens.id} set by the option and leaves the play's row whole`, () => {
      const { draw } = setDrawing(tokens);
      const rowOf = (otherRows: number | undefined, live: boolean): GroupFrame => {
        const params = otherRows === undefined ? {} : { otherRows };
        const rows = find<GroupFrame>(draw('leaderboard', state('normal', { params })), 'rows')!;
        // The play's row is the 4th of the standard board.
        return (rows.children as GroupFrame[])[live ? 3 : 0]!;
      };
      const share = DEFAULTS[tokens.id as keyof typeof DEFAULTS] / 100;
      const others = (row: GroupFrame): number => find<GroupFrame>(row.children, 'others')!.opacity;
      expect(others(rowOf(undefined, false))).toBeCloseTo(share);
      expect(others(rowOf(undefined, true))).toBe(1);
      expect(others(rowOf(100, false))).toBe(1);
      expect(others(rowOf(30, false))).toBeCloseTo(0.3);
    });
  }

  it('leaves the plates of the Block and Arcade rows solid, and dims the whole Arc row', () => {
    const solid = (id: string, plate: string): void => {
      const tokens = CHECKED_SETS.find((entry) => entry.tokens.id === id)!.tokens;
      const { draw } = setDrawing(tokens);
      const rows = find<GroupFrame>(draw('leaderboard'), 'rows')!.children as GroupFrame[];
      const dimmed = find<GroupFrame>(rows[0]!.children, 'others')!;
      expect(find(dimmed.children, plate), `${id} ${plate} is not dimmed`).toBeUndefined();
      expect(find(rows[0]!.children, plate), `${id} ${plate} is drawn`).toBeDefined();
    };
    solid('block', 'rank-block');
    solid('block', 'body-block');
    solid('arcade', 'slab');
  });

  it('shows the rank of a Hairline row at half, as faint as the rest allows', () => {
    const tokens = CHECKED_SETS.find((entry) => entry.tokens.id === 'hairline')!.tokens;
    const at = (otherRows: number): { row: number; rank: number } => {
      const rows = find<GroupFrame>(
        setDrawing(tokens).draw('leaderboard', state('normal', { params: { otherRows } })),
        'rows',
      )!.children as GroupFrame[];
      const dimmed = find<GroupFrame>(rows[0]!.children, 'others')!;
      return { row: dimmed.opacity, rank: find(dimmed.children, 'rank')!.opacity };
    };
    // The rank's own share is what the row's leaves of the half: the whole at the default 60%
    // makes it a half of the way to nothing, not a third of a third.
    const effective = (otherRows: number): number => {
      const { row, rank } = at(otherRows);
      return row * rank;
    };
    expect(effective(60)).toBeCloseTo(0.5);
    expect(effective(100)).toBeCloseTo(0.5);
    // Rows dimmed below half dim the rank with them, and no further.
    expect(effective(30)).toBeCloseTo(0.3);
  });
});
