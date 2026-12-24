/**
 * The mods of the standalone leaderboards (Classic, Compact, Cards) and of the info bar (Broadcast)
 * under their `Show mods` option: with it off a row (or the bar) is drawn exactly as one with no
 * mods; a row with no mods leaves no gap where the mods would be; and with long names, ten-digit
 * values, many mods, a speed of its own and the icons of a skin, the mods run into nothing and
 * stay inside the row (the bar: inside its box, and clear of the global rank).
 */
import { describe, expect, it } from 'vitest';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import type { TextBox } from '../../../test-support/frame-text-boxes.ts';
import { boxesOfIds } from '../../../test-support/frame-node-boxes.ts';
import type { NodeBox } from '../../../test-support/frame-node-boxes.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import type { ElementClip } from '../src/edit/edit-timeline.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { modIconRef } from '../src/style-packs/run/mod-icon-items.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { DIRECTOR_THEME } from '../src/theme/theme.ts';
import { clipOf, ok } from './edit-ops-fixtures.ts';
import { element, timeline, videoTrack } from './edit-fixtures.ts';
import { PACK_STATES, frameIn, stateInputs } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

const manifestOf = (id: string): StylePackManifest =>
  BUILTIN_PACKS.find((entry) => entry.manifest.id === id)!.manifest;

const BOARDS = ['classic', 'compact', 'card'].map((look) =>
  manifestOf(`builtin:leaderboard.${look}`),
);
const BAR = manifestOf('builtin:mapInfo.broadcast');

const MEASURERS: readonly (readonly [string, TextMeasurer])[] = [
  ['pessimistic', PESSIMISTIC_MEASURER],
  ['real fonts', fontMeasurer(DIRECTOR_THEME.fonts)],
];

/** The ids of a row's texts and of the group of its icons, in the first rows and in the window that follows the play. */
const ROW_IDS = new Set(['row', 'card', 'row-follow', 'card-follow']);
const ICON_ROW_IDS = new Set(['mod-icons-row', 'mod-icons-row-follow']);
const MOD_TEXT_IDS = new Set(['mods', 'detail', 'mods-follow', 'detail-follow']);
const NEIGHBOUR_IDS = new Set([
  'name',
  'value',
  'unit',
  'detail-line',
  'name-follow',
  'value-follow',
  'unit-follow',
  'detail-line-follow',
]);

/** A skin's mod: its picture and the shape after trimming. */
function icon(acronym: string): Item {
  return { acronym, icon: modIconRef('skin:a', acronym), 'icon.aspect': 22 / 17 };
}

/** The sample board of the checked states. */
function sampleRows(manifest: StylePackManifest, state = 'normal'): Item[] {
  const found = PACK_STATES.find((entry) => entry.name === state)!;
  return stateInputs(manifest, found).values['leaderboard.rows'] as Item[];
}

/** `rows` with the mods of each row given by `mods` (one list per row, cycled), and the list of all of them. */
function withMods(
  rows: readonly Item[],
  mods: readonly (readonly Item[])[],
): { 'leaderboard.rows': Item[]; 'leaderboard.rowMods': Item[] } {
  const flat: Item[] = [];
  const out = rows.map((row, at): Item => {
    const own = mods[at % mods.length]!;
    const start = flat.length;
    flat.push(...own);
    return {
      ...row,
      mods: own.map((mod) => mod.acronym).join(''),
      modStart: start,
      modEnd: flat.length,
      ...(own.some((mod) => mod.icon !== undefined) ? { hasModIcons: true } : {}),
    };
  });
  return { 'leaderboard.rows': out, 'leaderboard.rowMods': flat };
}

/** The frame of `manifest` with `values` over the middle of a play and `showMods` set. */
function drawn(
  manifest: StylePackManifest,
  values: Record<string, Value>,
  showMods: boolean,
  more: Partial<PackState> = {},
): FrameNode[] {
  return frameIn(
    manifest,
    { name: 'show-mods', values, ...more, params: { ...more.params, showMods } },
    DIRECTOR_THEME,
  );
}

/** `frames` without the list items the nodes were made for: what is drawn, not the data it was drawn from. */
const drawnOnly = (frames: readonly FrameNode[]): unknown =>
  JSON.parse(JSON.stringify(frames, (key, value: unknown) => (key === 'item' ? undefined : value)));

/** Every node under `nodes` whose id is in `ids`, depth first. */
function find(nodes: readonly FrameNode[], ids: ReadonlySet<string>): FrameNode[] {
  return nodes.flatMap((node) => [
    ...(node.id !== null && ids.has(node.id) ? [node] : []),
    ...(node.type === 'group' ? find(node.children, ids) : []),
  ]);
}

const PLAIN = ['HD', 'HDHR', '', 'HDDTHR', 'DT', '', 'EZHTNFSO', 'HR'].map((mods) =>
  (mods.match(/../g) ?? []).map((acronym) => ({ acronym })),
);

describe('the standalone leaderboards with Show mods', () => {
  for (const manifest of BOARDS) {
    describe(manifest.id, () => {
      for (const listMode of ['top', 'follow'] as const) {
        it(`${listMode}: draw every row, with Show mods off, as a row with no mods`, () => {
          const rows = sampleRows(manifest);
          const off = drawn(manifest, withMods(rows, PLAIN), false, { params: { listMode } });
          const none = drawn(manifest, withMods(rows, [[]]), true, { params: { listMode } });
          expect(drawnOnly(off)).toEqual(drawnOnly(none));
          // And with the icons of a skin.
          const icons = withMods(rows, [[icon('HD'), icon('DT')], [icon('HR')]]);
          expect(drawnOnly(drawn(manifest, icons, false, { params: { listMode } }))).toEqual(
            drawnOnly(none),
          );
        });
      }

      it('leave no gap in a row with no mods: it is drawn as with Show mods off', () => {
        const values = withMods(sampleRows(manifest), PLAIN);
        const on = drawnOnly(find(drawn(manifest, values, true), ROW_IDS)) as unknown[];
        const off = drawnOnly(find(drawn(manifest, values, false), ROW_IDS)) as unknown[];
        expect(on.length).toBeGreaterThan(4);
        let plain = 0;
        let differs = 0;
        on.forEach((row, at) => {
          const mods = values['leaderboard.rows'][at]!.mods;
          if (mods === '') {
            plain++;
            expect(row, `row ${at}`).toEqual(off[at]);
          } else if (JSON.stringify(row) !== JSON.stringify(off[at])) differs++;
        });
        expect(plain).toBeGreaterThan(0);
        // The rows with mods show them.
        expect(differs).toBe(on.length - plain);
      });
    });
  }
});

/** Rows of the widest letters, ten-digit scores and many mods, every other row with the icons of a skin. */
function crowded(manifest: StylePackManifest, nameLength: number): Record<string, Value> {
  const rows = sampleRows(manifest, 'crowded').map((row, at): Item => ({
    ...row,
    name: at % 2 === 0 ? 'W'.repeat(nameLength) : row.name!,
    score: 2_147_483_647 - at,
    'score.total': 2_147_483_647 - at,
    pp: 9999.9 - at,
  }));
  const many = 'HDHRDTFLNFSOEZHT'.match(/../g)!;
  return withMods(rows, [
    many.map((acronym) => ({ acronym })),
    [...many.map(icon), { acronym: 'CL' }],
    [],
    [icon('HD'), { acronym: 'TD' }],
  ]);
}

/** The text and icon boxes of `frame` that are about the mods or beside them, with what the checker finds wrong with them. */
function mods(frame: FrameNode[], box: { width: number; height: number }) {
  const report = checkTextBoxes(frame, box);
  const ofMods = (id: string | null) => id !== null && MOD_TEXT_IDS.has(id.replace(/^.*:/, ''));
  return {
    report,
    texts: report.texts,
    icons: boxesOfIds(frame, ICON_ROW_IDS),
    problems: report.violations.filter((found) => ofMods(found.a) || ofMods(found.b)),
  };
}

/**
 * Whether a box and a text overlap by more than `slack` px each way. The text stands where its
 * glyphs are when the checker knows it, and otherwise in its font box less 15 % of its height at
 * the top and the bottom (as the checker compares stacked texts): a font's box is taller than its
 * letters.
 */
function overlaps(a: NodeBox, b: TextBox, slack = 0.5): boolean {
  const inset = (b.y1 - b.y0) * 0.15;
  const [y0, y1] = b.glyphs ? [b.glyphs.y0, b.glyphs.y1] : [b.y0 + inset, b.y1 - inset];
  return a[0] < b.x1 - slack && b.x0 < a[2] - slack && a[1] < y1 - slack && y0 < a[3] - slack;
}

describe('the standalone leaderboards with crowded rows', () => {
  for (const manifest of BOARDS) {
    for (const [measuring, measurer] of MEASURERS) {
      for (const order of ['pp', 'score'] as const) {
        it(`${manifest.id} (${measuring}, by ${order}): the mods run into nothing and stay in the row`, () => {
          for (const listMode of ['top', 'follow'] as const) {
            const values = { ...crowded(manifest, 16), 'leaderboard.order': order };
            const frame = drawn(manifest, values, true, {
              params: { listMode, order },
              measurer,
            });
            const found = mods(frame, manifest.box);
            const where = `${listMode}: ${JSON.stringify(found.problems)}`;
            expect(found.problems, where).toEqual([]);
            const names = found.texts.filter((text) => text.id?.startsWith('name'));
            expect(names.length, where).toBeGreaterThan(4);
            // The widest name of 16 letters is shrunk, never cut.
            for (const name of names) expect(name.text, where).not.toContain('…');
            // The icons cover no text beside them, and stay inside the row and the pack.
            expect(found.icons.length, where).toBeGreaterThan(0);
            const rows = boxesOfIds(frame, ROW_IDS);
            for (const box of found.icons) {
              for (const text of found.texts) {
                if (text.id !== null && NEIGHBOUR_IDS.has(text.id)) {
                  expect(overlaps(box, text), `${where} ${text.id} "${text.text}"`).toBe(false);
                }
              }
              const row = rows.find((r) => box[1] >= r[1] - 0.5 && box[3] <= r[3] + 0.5);
              expect(row, `${where} icons ${box.join(', ')}`).toBeDefined();
              expect(box[0]).toBeGreaterThanOrEqual(row![0] - 0.5);
              expect(box[2]).toBeLessThanOrEqual(row![2] + 0.5);
              expect(box[2]).toBeLessThanOrEqual(manifest.box.width + 0.5);
            }
          }
        });
      }
    }
  }

  it('builtin:leaderboard.classic: a name of 17 letters too wide for the row is cut, one of 16 shrunk', () => {
    const manifest = BOARDS[0]!;
    for (const [length, cut] of [
      [16, false],
      [17, true],
    ] as const) {
      const frame = drawn(manifest, crowded(manifest, length), true, {
        measurer: PESSIMISTIC_MEASURER,
      });
      const first = checkTextBoxes(frame, manifest.box).texts.find((text) => text.id === 'name')!;
      expect(first.text.endsWith('…'), `${length}: ${first.text}`).toBe(cut);
      // And never past the value beside it.
      const value = checkTextBoxes(frame, manifest.box).texts.find((text) => text.id === 'value')!;
      expect(first.x1).toBeLessThanOrEqual(value.x0 + 0.5);
    }
  });
});

/** The longest global rank the bar writes, a speed of its own and many mods. */
function barValues(list: readonly Item[]): Record<string, Value> {
  return {
    'play.modList': [...list],
    'play.mods': list.map((mod) => mod.acronym).join(''),
    ...(list.some((mod) => mod.icon !== undefined) ? { 'play.hasModIcons': true } : {}),
    rate: 1.3,
    'rate.normal': 1.5,
    'player.globalRank': 1_234_567,
  };
}

const MANY = 'HDHRDTFLNFSOEZHT'.match(/../g)!;

describe('the Broadcast bar with Show mods', () => {
  it('draws, with Show mods off, as a play with no mods, and no column for a play with none', () => {
    for (const rate of [1, 1.3]) {
      const none = drawn(BAR, { ...barValues([]), rate, 'rate.normal': 1.5 }, true);
      expect(find(none, new Set(['mods']))).toEqual([]);
      for (const list of [
        MANY.map((acronym) => ({ acronym })),
        [...MANY.map(icon), { acronym: 'CL' }],
      ]) {
        const off = drawn(BAR, { ...barValues(list), rate, 'rate.normal': 1.5 }, false);
        expect(drawnOnly(off), `${rate}`).toEqual(drawnOnly(none));
        const on = drawn(BAR, { ...barValues(list), rate, 'rate.normal': 1.5 }, true);
        expect(find(on, new Set(['mods']))).toHaveLength(1);
      }
    }
  });

  for (const [measuring, measurer] of MEASURERS) {
    for (const [kind, list] of [
      ['two mods', [{ acronym: 'HD' }, { acronym: 'DT' }]],
      ['many mods', MANY.map((acronym) => ({ acronym }))],
      ['icons', [...MANY.map(icon), { acronym: 'CL' }]],
    ] as const) {
      it(`${measuring}, ${kind} and a speed of its own: inside the box, clear of the global rank`, () => {
        const frame = drawn(BAR, barValues(list), true, { measurer });
        const report = checkTextBoxes(frame, BAR.box);
        const ofMods = (id: string | null) =>
          id !== null && /^(mods|mod-|speed|global)/.test(id.replace(/^.*:/, ''));
        const problems = report.violations.filter((found) => ofMods(found.a) || ofMods(found.b));
        expect(problems, JSON.stringify(problems)).toEqual([]);
        const [column] = boxesOfIds(frame, new Set(['mods']));
        expect(column).toBeDefined();
        const drawnParts = [
          ...report.texts
            .filter((text) => text.id !== null && /^(mod-acronym|mods-speed)/.test(text.id))
            .map((text) => [text.x0, text.y0, text.x1, text.y1] as const),
          ...boxesOfIds(frame, new Set(['mod-icons-row-bar', 'mod-icons-row-bar-two'])),
        ];
        expect(drawnParts.length).toBeGreaterThan(0);
        const right = Math.max(...drawnParts.map((part) => part[2]));
        const global = report.texts.find((text) => text.text.includes('1,234,567'));
        expect(global, report.texts.map((text) => text.text).join(' | ')).toBeDefined();
        const label = report.texts
          .filter(
            (text) => Math.abs(text.y0 - global!.y0) > 4 && Math.abs(text.x0 - global!.x0) < 2,
          )
          .map((text) => text.x0);
        const start = Math.min(global!.x0, ...label);
        expect(
          right,
          `mods end at ${right}, the global rank starts at ${start}`,
        ).toBeLessThanOrEqual(start - 16 + 0.5);
        expect(right).toBeLessThanOrEqual(BAR.box.width + 0.5);
        // Beside so long a rank the speed is on its own line, under the mods and from their start.
        const speed = report.texts.find((text) => text.text === '1.30×');
        expect(speed, report.texts.map((text) => text.text).join(' | ')).toBeDefined();
        const marks =
          kind === 'icons'
            ? boxesOfIds(frame, new Set(['mod-bar', 'mod-bar-two']))
            : report.texts
                .filter((text) => text.id === 'mod-acronym')
                .map((text) => [text.x0, text.y0, text.x1, text.y1] as const);
        expect(marks).toHaveLength(list.length);
        const middle = (top: number, bottom: number): number => (top + bottom) / 2;
        for (const mark of marks) {
          expect(middle(speed!.y0, speed!.y1)).toBeGreaterThan(middle(mark[1], mark[3]) + 15);
        }
        expect(speed!.x0).toBeLessThan(marks[0]![2]);
      });
    }
  }

  // Two mods beside a short rank fit the room the two share in the real fonts: both are drawn at
  // their size; with the room too small for both, both are drawn smaller, the rank still readable.
  for (const [globalRank, speed, full] of [
    [1_234, false, true],
    [1_234_567, false, false],
    [1_234_567, true, false],
  ] as const) {
    it(`two mods${speed ? ', a speed of its own' : ''} and #${globalRank}: ${full ? 'both at full size' : 'both smaller'}`, () => {
      const mods = [{ acronym: 'HD' }, { acronym: 'DT' }];
      const values = { ...barValues(mods), 'player.globalRank': globalRank };
      const frame = drawn(BAR, speed ? values : { ...values, rate: 1.5 }, true, {
        measurer: MEASURERS[1]![1],
      });
      const [run] = find(frame, new Set(['mods-text']));
      const global = checkTextBoxes(frame, BAR.box).texts.find((text) => text.id === 'global');
      expect(run).toBeDefined();
      expect(global).toBeDefined();
      if (full) {
        expect(run!.scaleX).toBe(1);
        expect(global!.shrink).toBe(1);
      } else {
        expect(run!.scaleX).toBeLessThan(1);
        expect(global!.shrink).toBeLessThan(1);
        expect(global!.shrink).toBeGreaterThanOrEqual(0.7);
      }
    });
  }
});

describe('two clips of a style that shows mods', () => {
  for (const [type, styleId, manifest] of [
    ['leaderboard', 'builtin:leaderboard.classic', BOARDS[0]!],
    ['leaderboard', 'builtin:leaderboard.compact', BOARDS[1]!],
    ['leaderboard', 'builtin:leaderboard.card', BOARDS[2]!],
    ['mapInfo', 'builtin:mapInfo.broadcast', BAR],
  ] as const) {
    it(`${styleId}: Show mods off on one leaves the other, and its frames, as they were`, () => {
      const both = timeline({
        video: [
          videoTrack('first', [element('a', type, 0, 1000, { styleId })]),
          videoTrack('second', [element('b', type, 0, 1000, { styleId })]),
        ],
      });
      const values = {
        ...withMods(sampleRows(manifest), PLAIN),
        ...barValues([{ acronym: 'HD' }, { acronym: 'DT' }]),
      };
      const frames = (clip: ElementClip): unknown =>
        drawnOnly(
          frameIn(
            manifest,
            { name: 'two', values, params: clip.options as Record<string, Value> },
            DIRECTOR_THEME,
          ),
        );
      const before = frames(clipOf(both, 'b') as ElementClip);
      const edited = ok(both, {
        op: 'setLook',
        clips: ['a'],
        option: { key: 'showMods', value: false },
      }).timeline;
      const a = clipOf(edited, 'a') as ElementClip;
      const b = clipOf(edited, 'b') as ElementClip;
      expect(a.options).toMatchObject({ showMods: false });
      expect(b).toEqual(clipOf(both, 'b'));
      expect(frames(b)).toEqual(before);
      expect(frames(a)).not.toEqual(before);
    });
  }
});
