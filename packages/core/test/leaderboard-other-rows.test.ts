/**
 * The `Other rows` option of the sets' leaderboards: how strongly the rows of the other players
 * show. A new leaderboard has its set's default; one stored before the option existed (a project,
 * a layout preset, a queued job) has no dimming, as it drew then.
 */
import { describe, expect, it } from 'vitest';
import { boardOptionsOf, sampleExportJob } from '../../../test-support/export-job.ts';
import { resolveStoredOptions } from '../src/edit/stored-options.ts';
import { parseExportJob } from '../src/export/parse-job.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import type { FrameNode, GroupFrame } from '../src/style-packs/run/frame-types.ts';
import { ok, scenario } from './edit-ops-fixtures.ts';
import { element, videoTrack } from './edit-fixtures.ts';
import { find, setDrawing, state } from './set-pack-draw.ts';
import { CHECKED_SETS } from './set-pack-states.ts';

/** What each set dims the other rows to by default, per cent, and what stays solid when it does. */
const DEFAULTS = {
  arc: 55,
  block: 60,
  hairline: 60,
  arcade: 65,
} as const;

const OLD_OPTIONS = { rows: 8, footer: true };

/** What v0.1.0 stored of each set's leaderboard (its options besides the order and the mods filter). */
const STORED_BY_010: Record<string, Record<string, unknown>> = {
  arc: { rows: 8, avatars: true, footer: true },
  block: { rows: 8, avatars: true, footer: true },
  hairline: { ink: 'text', rows: 8, footer: true },
  arcade: { rows: 8, footer: true },
};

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

    it(`is no dimming for a ${tokens.id} leaderboard stored without it, and what was stored otherwise`, () => {
      expect(resolveStoredOptions(style, OLD_OPTIONS).values.otherRows).toBe(100);
      expect(resolveStoredOptions(style, {}).values.otherRows).toBe(100);
      expect(resolveStoredOptions(style, { otherRows: 70 }).values.otherRows).toBe(70);
      // A value that is not one of the option's is no value: the leaderboard stays as it was.
      expect(resolveStoredOptions(style, { otherRows: 250 }).values.otherRows).toBe(100);
      expect(resolveStoredOptions(style, { otherRows: 'dim' }).values.otherRows).toBe(100);
    });

    it(`is read from a job queued without it as no dimming, in the ${tokens.id} set`, () => {
      const job = sampleExportJob();
      for (const track of job.timeline.video) {
        for (const clip of track.clips) {
          if (clip.kind !== 'element' || clip.type !== 'leaderboard') continue;
          clip.styleId = styleId;
          clip.options = {
            ...STORED_BY_010[tokens.id],
            order: 'pp',
            modsMode: 'global',
            modsCombos: '',
            modsHd: true,
            modsSd: true,
            modsPf: true,
          } as typeof clip.options;
        }
      }
      const parsed = parseExportJob(job);
      expect('job' in parsed).toBe(true);
      expect(boardOptionsOf((parsed as { job: typeof job }).job.timeline).otherRows).toBe(100);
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

describe('a leaderboard stored before the option', () => {
  /** Every node under `nodes`. */
  const all = (nodes: readonly FrameNode[]): FrameNode[] =>
    nodes.flatMap((node) => [node, ...(node.type === 'group' ? all(node.children) : [])]);

  /** The rows of a set's leaderboard drawn with the options v0.1.0 stored for it (completed as a stored one is). */
  function storedRows(id: string): { first: GroupFrame; live: GroupFrame } {
    const tokens = CHECKED_SETS.find((entry) => entry.tokens.id === id)!.tokens;
    const style = BUILTIN_STYLES.get(`builtin:leaderboard.${id}`)!;
    const values = resolveStoredOptions(style, STORED_BY_010[id]).values;
    const params = Object.fromEntries(
      Object.entries(values).filter(([key]) => key === 'otherRows' || key === 'otherRowsLook'),
    );
    const rows = find<GroupFrame>(
      setDrawing(tokens).draw('leaderboard', state('normal', { params })),
      'rows',
    )!.children as GroupFrame[];
    // The play's row is the 4th of the standard board.
    return { first: rows[0]!, live: rows[3]! };
  }

  it('draws the Arc rows of other players with the name and the pp at 0.82, as it did', () => {
    const { first, live } = storedRows('arc');
    const opacity = (row: GroupFrame, id: string): number => find(row.children, id)!.opacity;
    expect(find<GroupFrame>(first.children, 'others')!.opacity).toBe(1);
    expect(opacity(first, 'name')).toBeCloseTo(0.82);
    expect(opacity(first, 'pp')).toBeCloseTo(0.82);
    for (const id of ['score', 'combo', 'accuracy', 'rank']) expect(opacity(first, id), id).toBe(1);
    expect(opacity(live, 'name')).toBe(1);
    expect(opacity(live, 'pp')).toBe(1);
  });

  it('draws no Arc name or pp dimmed on a leaderboard with the option, only the row', () => {
    const tokens = CHECKED_SETS.find((entry) => entry.tokens.id === 'arc')!.tokens;
    const rows = find<GroupFrame>(setDrawing(tokens).draw('leaderboard'), 'rows')!
      .children as GroupFrame[];
    expect(find(rows[0]!.children, 'name')!.opacity).toBe(1);
    expect(find(rows[0]!.children, 'pp')!.opacity).toBe(1);
  });

  for (const id of ['block', 'hairline', 'arcade']) {
    it(`draws the ${id} rows of other players as they were: nothing dimmed but the Hairline's rank`, () => {
      const { first, live } = storedRows(id);
      for (const node of all(first.children).concat(all(live.children))) {
        const rank = id === 'hairline' && node.id === 'rank' && node.opacity === 0.5;
        expect(node.opacity === 1 || rank, `${id} ${String(node.id)}`).toBe(true);
      }
      // Only the Hairline's rank was dimmed (to half), and only on rows that are not the play's.
      if (id === 'hairline') {
        expect(find(first.children, 'rank')!.opacity).toBe(0.5);
        expect(find(live.children, 'rank')!.opacity).toBe(1);
      }
    });
  }

  it('is read from an Arc job queued without it with the earlier dimming', () => {
    const job = sampleExportJob();
    for (const track of job.timeline.video) {
      for (const clip of track.clips) {
        if (clip.kind !== 'element' || clip.type !== 'leaderboard') continue;
        clip.styleId = 'builtin:leaderboard.arc';
        clip.options = {
          ...STORED_BY_010.arc,
          order: 'pp',
          modsMode: 'global',
          modsCombos: '',
          modsHd: true,
          modsSd: true,
          modsPf: true,
        } as typeof clip.options;
      }
    }
    const parsed = parseExportJob(job);
    expect('job' in parsed).toBe(true);
    expect(boardOptionsOf((parsed as { job: typeof job }).job.timeline)).toMatchObject({
      otherRows: 100,
      otherRowsLook: 'earlier',
    });
  });
});

describe('changing Other rows of a leaderboard stored before the option', () => {
  const optionsOf = (after: ReturnType<typeof ok>): Record<string, unknown> =>
    (after.timeline.video.at(-1)!.clips[0] as { options: Record<string, unknown> }).options;
  const board = (id: string, options: Record<string, string | number | boolean>) => {
    const base = scenario();
    base.video.push(
      videoTrack('board', [
        element(id, 'leaderboard', 0, 5000, { styleId: 'builtin:leaderboard.arc', options }),
      ]),
    );
    return base;
  };

  it('dims the rows by the option from then on, leaving the earlier dimming', () => {
    const old = board('lb', { ...STORED_BY_010.arc, otherRows: 100, otherRowsLook: 'earlier' });
    const after = ok(old, {
      op: 'setLook',
      clips: ['lb'],
      option: { key: 'otherRows', value: 70 },
    });
    expect(optionsOf(after)).toMatchObject({ otherRows: 70, otherRowsLook: 'rows' });
  });

  it('leaves the look of a leaderboard that already dims by the option, and other options alone', () => {
    const now = board('lb', { ...STORED_BY_010.arc, otherRows: 55, otherRowsLook: 'rows' });
    expect(
      optionsOf(ok(now, { op: 'setLook', clips: ['lb'], option: { key: 'otherRows', value: 40 } })),
    ).toMatchObject({ otherRows: 40, otherRowsLook: 'rows' });
    const old = board('lb', { ...STORED_BY_010.arc, otherRows: 100, otherRowsLook: 'earlier' });
    expect(
      optionsOf(ok(old, { op: 'setLook', clips: ['lb'], option: { key: 'footer', value: false } })),
    ).toMatchObject({ otherRowsLook: 'earlier' });
  });
});
