/**
 * How the leaderboards rank: a new one by pp, one stored without an order by score (what the
 * versions that stored it ranked by), a board without pp by score, and what is stored by v0.1.0
 * (a project's time line, a saved layout preset's tracks, a queued job) with the order it had.
 * The stored shapes are written out as v0.1.0 made them, with its options by their names.
 */
import { describe, expect, it } from 'vitest';
import { sampleExportJob } from '../../../test-support/export-job.ts';
import { applyLayoutPresetTracks } from '../src/edit/preset-tracks-apply.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { timelineStructure } from '../src/edit/preset-tracks.ts';
import type { LayoutPresetElementClip, LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import { newElementLook } from '../src/edit/element-look.ts';
import { resolveClipLooks } from '../src/edit/resolve-clip-looks.ts';
import { leaderboardOrderOf, resolveStoredOptions } from '../src/edit/stored-options.ts';
import { parseExportJob } from '../src/export/parse-job.ts';
import type { ExportJob } from '../src/index.ts';
import {
  BUILTIN_LAYOUT_PRESETS,
  DEFAULT_PRESET_TRACKS,
} from '../src/layout-presets/builtin-layout-presets.ts';
import { tracksChange } from '../src/layout-presets/tracks-changes.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { registryWithPacks } from '../src/styles/registry.ts';
import type { OptionSchema } from '../src/styles/option-schema.ts';
import { ok, scenario } from './edit-ops-fixtures.ts';
import { element, videoTrack } from './edit-fixtures.ts';
import { projectOf } from './project-fixtures.ts';
import { boardOptionsOf } from '../../../test-support/export-job.ts';

const STYLES = ['arc', 'block', 'hairline', 'arcade', 'classic', 'avatar', 'compact', 'card'];
const ids = STYLES.map((name) => `builtin:leaderboard.${name}`);

/** What v0.1.0 stored of each style's own options (besides `order` and the mods filter). */
const STORED_BY_010: Record<string, Record<string, unknown>> = {
  arc: { rows: 8, avatars: true, footer: true },
  block: { rows: 8, avatars: true, footer: true },
  hairline: { ink: 'text', rows: 8, footer: true },
  arcade: { rows: 8, footer: true },
  classic: { rows: 5 },
  avatar: { rows: 7, avatar: true, stats: true, footer: true },
  compact: { rows: 7, highlight: 'accent' },
  card: { rows: 6, stagger: 18, fill: '#232328' },
};

describe('what a leaderboard ranks by', () => {
  it.each(ids)('is pp for a new %s, and for the style of a built-in layout preset', (styleId) => {
    const order = BUILTIN_STYLES.get(styleId)!.options.find((spec) => spec.key === 'order')!;
    expect(order).toMatchObject({ kind: 'enum', default: 'pp' });
  });

  it('is pp for the leaderboard a new element has and for the ones the built-in presets place', () => {
    expect(newElementLook('leaderboard')!.options.order).toBe('pp');
    const boards = BUILTIN_LAYOUT_PRESETS.flatMap((preset) =>
      (preset.parts.tracks?.video ?? []).flatMap((track) =>
        'clips' in track
          ? (track.clips as LayoutPresetElementClip[]).filter((clip) => clip.type === 'leaderboard')
          : [],
      ),
    );
    // The Showcase, the four sets and the default tracks each have one.
    expect(boards.length).toBeGreaterThanOrEqual(5);
    for (const board of boards) expect(board.options.order, board.styleId).toBe('pp');
  });

  it('is score for an element stored without a usable order, and what it stored otherwise', () => {
    const of = (options: Record<string, unknown>, styleId = 'builtin:leaderboard.classic') =>
      leaderboardOrderOf(BUILTIN_STYLES, { styleId, options });
    expect(of({})).toBe('score');
    expect(of({ order: 'score' })).toBe('score');
    expect(of({ order: 'pp' })).toBe('pp');
    expect(of({ order: 'rank' })).toBe('score');
    expect(of({ order: 7 })).toBe('score');
    // A style this version does not have is drawn in the default style, with its default options.
    expect(of({ order: 'pp' }, 'pack:leaderboard.gone')).toBe('score');
  });

  it.each(ids)('is one rule for the data and for what is drawn: %s', (styleId) => {
    const style = BUILTIN_STYLES.get(styleId)!;
    for (const options of [
      {},
      { rows: 6 },
      { order: 'rank' },
      { order: 'pp' },
      { order: 'score' },
    ]) {
      expect(leaderboardOrderOf(BUILTIN_STYLES, { styleId, options })).toBe(
        resolveStoredOptions(style, options).values.order,
      );
    }
  });

  it('is what a pack declares when its leaderboard stores no usable order', () => {
    const own = (fallback: string) => ({
      id: 'pack:leaderboard.theirs',
      type: 'leaderboard' as const,
      options: [
        {
          key: 'order',
          kind: 'enum' as const,
          label: 'Order',
          default: fallback,
          choices: [
            { value: 'pp', label: 'pp' },
            { value: 'score', label: 'Score' },
          ],
        },
      ],
    });
    const base = BUILTIN_STYLES.get('builtin:leaderboard.classic')!;
    for (const fallback of ['pp', 'score'] as const) {
      const styles = registryWithPacks(BUILTIN_STYLES, [{ ...base, ...own(fallback) }]);
      for (const options of [{}, { order: 'rank' }]) {
        expect(leaderboardOrderOf(styles, { styleId: 'pack:leaderboard.theirs', options })).toBe(
          fallback,
        );
      }
      expect(
        leaderboardOrderOf(styles, {
          styleId: 'pack:leaderboard.theirs',
          options: { order: 'pp' },
        }),
      ).toBe('pp');
      expect(
        leaderboardOrderOf(styles, {
          styleId: 'pack:leaderboard.theirs',
          options: { order: 'score' },
        }),
      ).toBe('score');
    }
  });
});

describe('the options of a stored leaderboard made whole', () => {
  it.each(ids)('rank by score without an order, and as stored with one: %s', (styleId) => {
    const style = BUILTIN_STYLES.get(styleId)!;
    expect(resolveStoredOptions(style, {}).values.order).toBe('score');
    expect(resolveStoredOptions(style, { rows: 6 }).values.order).toBe('score');
    expect(resolveStoredOptions(style, { order: 'pp' }).values.order).toBe('pp');
    expect(resolveStoredOptions(style, { order: 'score' }).values.order).toBe('score');
    // Anything else it stored is kept, and what it lacks has the default.
    expect(resolveStoredOptions(style, { rows: 6 }).values.rows).toBe(6);
    expect(resolveStoredOptions(style, {}).values.listMode).toBe('follow');
    // A value that is no order is no value: the same as none (see `leaderboardOrderOf`).
    expect(resolveStoredOptions(style, { order: 'rank' }).values.order).toBe('score');
  });

  it('leaves the styles of installed packs to what they declare, and others without an order alone', () => {
    const own = (fallback: string): OptionSchema => [
      {
        key: 'order',
        kind: 'enum',
        label: 'Order',
        default: fallback,
        choices: [
          { value: 'pp', label: 'pp' },
          { value: 'score', label: 'Score' },
        ],
      },
    ];
    const pack = (options: OptionSchema) => ({
      id: 'pack:leaderboard.theirs',
      type: 'leaderboard' as const,
      options,
    });
    expect(resolveStoredOptions(pack(own('pp')), {}).values.order).toBe('pp');
    expect(resolveStoredOptions(pack(own('score')), {}).values.order).toBe('score');
    expect(resolveStoredOptions(pack([]), {}).values).toEqual({});
    // A style of another type has no order to fill.
    const text = BUILTIN_STYLES.get('builtin:text.plain')!;
    expect(resolveStoredOptions(text, {}).values).not.toHaveProperty('order');
  });
});

describe('a project stored by v0.1.0', () => {
  /** The time line of the sample with its leaderboard stored as v0.1.0 stored it. */
  function stored(name: string, order: 'pp' | 'score' | null): ExportJob['timeline'] {
    const { timeline } = sampleExportJob();
    for (const track of timeline.video) {
      for (const clip of track.clips) {
        if (clip.kind !== 'element' || clip.type !== 'leaderboard') continue;
        clip.styleId = `builtin:leaderboard.${name}`;
        clip.options = {
          ...STORED_BY_010[name],
          ...(order === null ? {} : { order }),
          modsMode: 'global',
          modsCombos: '',
          modsHd: true,
          modsSd: true,
          modsPf: true,
        } as typeof clip.options;
      }
    }
    return timeline;
  }

  it.each(STYLES)(
    'keeps the order of the %s leaderboard it stored, and ranks by score without one',
    (name) => {
      for (const [order, expected] of [
        ['pp', 'pp'],
        ['score', 'score'],
        [null, 'score'],
      ] as const) {
        const { timeline, warnings } = resolveClipLooks(stored(name, order), BUILTIN_STYLES);
        expect(boardOptionsOf(timeline).order, `${name} ${String(order)}`).toBe(expected);
        expect(warnings).toEqual([]);
      }
    },
  );
});

describe('a layout preset saved by v0.1.0', () => {
  /** The default tracks with the leaderboard of `name` as v0.1.0 saved it, with `order` or without. */
  function saved(name: string, order: 'pp' | 'score' | null): LayoutPresetTracks {
    const tracks = structuredClone(DEFAULT_PRESET_TRACKS) as LayoutPresetTracks;
    for (const track of tracks.video) {
      if (!('clips' in track)) continue;
      for (const clip of track.clips as LayoutPresetElementClip[]) {
        if (clip.type !== 'leaderboard') continue;
        clip.styleId = `builtin:leaderboard.${name}`;
        clip.options = {
          ...STORED_BY_010[name],
          ...(order === null ? {} : { order }),
          modsMode: 'global',
          modsCombos: '',
          modsHd: true,
          modsSd: true,
          modsPf: true,
        };
      }
    }
    return tracks;
  }

  it.each(STYLES)(
    'applied makes the %s leaderboard rank as it was saved, unchanged for the project',
    (name) => {
      for (const [order, expected] of [
        ['pp', 'pp'],
        ['score', 'score'],
        [null, 'score'],
      ] as const) {
        const layout = saved(name, order);
        const applied = applyLayoutPresetTracks(projectOf(DEFAULT_PRESET_TRACKS), layout, {
          appears: {},
        });
        const { timeline } = resolveClipLooks(applied.timeline, BUILTIN_STYLES);
        expect(boardOptionsOf(timeline).order, `${name} ${String(order)}`).toBe(expected);
        // The project is the layout preset as it was saved: nothing to tell the user.
        const context = { structure: timelineStructure(timeline), frameMs: 20, timeline };
        expect(
          tracksChange(layout, layoutPresetTracksOf(timeline, 20), context),
          `${name} ${String(order)}`,
        ).toBeNull();
        // Changing the order is a change.
        boardOptionsOf(timeline).order = expected === 'pp' ? 'score' : 'pp';
        expect(tracksChange(layout, layoutPresetTracksOf(timeline, 20), context)).toBe(
          '1 track changed',
        );
      }
    },
  );
});

describe('a job queued by v0.1.0', () => {
  it.each(STYLES)('keeps the order of its %s leaderboard', (name) => {
    for (const order of ['pp', 'score'] as const) {
      const job = sampleExportJob();
      for (const track of job.timeline.video) {
        for (const clip of track.clips) {
          if (clip.kind !== 'element' || clip.type !== 'leaderboard') continue;
          clip.styleId = `builtin:leaderboard.${name}`;
          clip.options = {
            ...STORED_BY_010[name],
            order,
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
      expect(boardOptionsOf((parsed as { job: ExportJob }).job.timeline).order).toBe(order);
    }
  });
});

describe('changing the style of a leaderboard stored without an order', () => {
  it('keeps ranking by score, whatever the new style does, and so does resetting its options', () => {
    const board = element('lb', 'leaderboard', 0, 5000, {
      styleId: 'builtin:leaderboard.classic',
      options: { rows: 5 },
    });
    const base = scenario();
    base.video.push(videoTrack('board', [board]));
    const style = ok(base, { op: 'setLook', clips: ['lb'], styleId: 'builtin:leaderboard.arc' });
    const arc = style.timeline.video.at(-1)!.clips[0]!;
    expect((arc as { options: Record<string, unknown> }).options.order).toBe('score');
    const reset = ok(base, { op: 'setLook', clips: ['lb'], resetOptions: true });
    expect(
      (reset.timeline.video.at(-1)!.clips[0] as { options: Record<string, unknown> }).options.order,
    ).toBe('score');
  });
});
