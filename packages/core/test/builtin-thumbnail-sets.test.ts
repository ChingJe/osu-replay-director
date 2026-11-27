/**
 * The four thumbnail styles of the sets of styles (Arc, Block, Hairline, Arcade): what they are,
 * the frame tree each draws for each result of a play (a full combo, misses, misses with slider
 * breaks, slider breaks only) and each kind of data (a replay with the website's data, a replay
 * without it, a beatmap alone), and the odd cases (a failed play, Auto, no place, no picture, no
 * mods, a very long title and name). The trees are in snapshot files: a change to what a style
 * draws shows up as a change to its file, to be read and then accepted (`vitest -u`).
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import {
  THUMBNAIL_ARC,
  THUMBNAIL_ARCADE,
  THUMBNAIL_BLOCK,
  THUMBNAIL_HAIRLINE,
} from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import type { TextFrame } from '../src/style-packs/run/frame-types.ts';
import { find, textOf, thumbnailFrame } from './thumbnail-pack-fixtures.ts';
import type { Facts } from './thumbnail-pack-fixtures.ts';
import { outline } from './set-pack-outline.ts';

const SETS: readonly StylePackManifest[] = [
  THUMBNAIL_ARC,
  THUMBNAIL_BLOCK,
  THUMBNAIL_HAIRLINE,
  THUMBNAIL_ARCADE,
];

const WEBSITE_VALUES = {
  player: 'Sample Player',
  artist: 'Lumen Drift',
  title: 'Velvet Horizon',
  diff: 'Crimson Insane',
  stars: '7.21',
  mods: 'HDDT',
  acc: '98.71',
  pp: '584',
  fcpp: '617',
  combo: '1201',
  maxcombo: '1284',
  bpm: '270',
  country: 'FI',
  rank: '3',
  grade: 'S',
};
const BEATMAP_VALUES = {
  artist: 'Lumen Drift',
  title: 'Velvet Horizon',
  diff: 'Crimson Insane',
  stars: '7.21',
};

/** The facts of a play with `misses` and `sliderBreaks`, as the project's own play gives them. */
const played = (
  misses: number,
  sliderBreaks: number,
  values: Record<string, string> = WEBSITE_VALUES,
  status: Partial<Facts['status']> = {},
): Facts => ({
  values: { ...values, misses: String(misses), sliderbreaks: String(sliderBreaks) },
  status: { rank: 3, topPlay: false, misses, sliderBreaks, ...status },
});

const RESULTS: readonly [string, number, number][] = [
  ['fc', 0, 0],
  ['3-misses', 3, 0],
  ['3-misses-2-slider-breaks', 3, 2],
  ['1-slider-break', 0, 1],
];

const NO_WEBSITE = {
  ...WEBSITE_VALUES,
  rank: '',
  country: '',
};

const LONG = {
  ...WEBSITE_VALUES,
  title: 'An Extraordinarily Long Title That Goes On And On And On Past Every Reasonable Limit',
  player: 'A Player With An Unreasonably Long Name Indeed',
};

/** Every state a set is drawn in, in the order of its snapshot file. */
function states(): {
  name: string;
  facts: Facts;
  images?: { avatar?: boolean; background?: boolean };
}[] {
  const pictures = { avatar: true, background: true };
  const list: ReturnType<typeof states> = [];
  for (const [name, misses, breaks] of RESULTS) {
    list.push({ name: `project, ${name}`, facts: played(misses, breaks), images: pictures });
    list.push({
      name: `replay without the website, ${name}`,
      facts: played(misses, breaks, NO_WEBSITE, { rank: null, topPlay: null }),
      images: { background: true },
    });
  }
  list.push({
    name: 'beatmap only',
    facts: {
      values: BEATMAP_VALUES,
      status: { rank: null, topPlay: null, misses: null, sliderBreaks: null },
    },
    images: { background: true },
  });
  list.push({
    name: 'failed play',
    facts: played(8, 0, { ...WEBSITE_VALUES, grade: 'F', pp: '', fcpp: '' }),
    images: pictures,
  });
  list.push({
    name: 'Auto',
    facts: played(0, 0, { ...WEBSITE_VALUES, player: 'Auto', mods: 'NM', rank: '', country: '' }),
    images: pictures,
  });
  list.push({
    name: 'no picture of the player',
    facts: played(0, 0),
    images: { background: true },
  });
  list.push({ name: 'no mods', facts: played(0, 0, { ...WEBSITE_VALUES, mods: 'NM' }) });
  list.push({ name: 'a very long title and name', facts: played(3, 1, LONG), images: pictures });
  return list;
}

describe('the thumbnail styles of the sets', () => {
  it('are built-in thumbnail styles, Arc, Block, Hairline and Arcade, with only the accent to choose', () => {
    expect(SETS.map((set) => [set.id, set.name])).toEqual([
      ['builtin:thumbnail.arc', 'Arc'],
      ['builtin:thumbnail.block', 'Block'],
      ['builtin:thumbnail.hairline', 'Hairline'],
      ['builtin:thumbnail.arcade', 'Arcade'],
    ]);
    for (const set of SETS) {
      expect(set).toMatchObject({ type: 'thumbnail', box: { width: 1280, height: 720 } });
      expect(BUILTIN_STYLES.get(set.id)!.options.map((option) => option.key)).toEqual(['accent']);
    }
  });

  for (const set of SETS) {
    it(`${set.id} in its states`, async () => {
      const sections = states().map(
        (state) =>
          `## ${state.name}\n${outline(thumbnailFrame(set, {}, state.facts, state.images ?? {}))}`,
      );
      await expect(sections.join('\n')).toMatchFileSnapshot(
        `__snapshots__/thumbnails/${set.id.replace('builtin:thumbnail.', '')}.txt`,
      );
    });
  }
});

describe('the title of the sets', () => {
  /** The top of the player row, the picture, read from the frame. */
  const rowTop = (frame: ReturnType<typeof thumbnailFrame>): number => find(frame, 'avatar')!.y;
  /** Where the last line of the title ends, from the top of the thumbnail. */
  const titleBottom = (frame: ReturnType<typeof thumbnailFrame>): number => {
    const title = find(frame, 'title') as TextFrame;
    const last = title.lines[title.lines.length - 1]!;
    return title.y + last.y + last.height;
  };
  const TWO_LINES =
    'Harbour Of Lanterns (Radio Edit) (Extended Mix) And Then Some More Words To Fill It';
  const UNBREAKABLE =
    'An Extraordinarily Long Title That Goes On And On And On Past Every Reasonable Limit Of The Room It Has';

  for (const set of SETS) {
    it(`${set.id}: a title of two lines ends above the player row, shrunk to fit`, () => {
      const frame = thumbnailFrame(set, {}, played(0, 0, { ...WEBSITE_VALUES, title: TWO_LINES }));
      const title = find(frame, 'title') as TextFrame;
      expect(title.lines.length).toBeGreaterThanOrEqual(2);
      expect(titleBottom(frame)).toBeLessThanOrEqual(rowTop(frame) - 5);
      expect(title.text.toLowerCase()).toBe(TWO_LINES.toLowerCase());
      expect(title.shrink).toBeLessThan(1);
    });

    it(`${set.id}: a title too long for the least size ends with an ellipsis above the row`, () => {
      const frame = thumbnailFrame(
        set,
        {},
        played(0, 0, { ...WEBSITE_VALUES, title: UNBREAKABLE.repeat(15) }),
      );
      const title = find(frame, 'title') as TextFrame;
      expect(title.text.endsWith('…')).toBe(true);
      expect(title.text.length).toBeLessThan(UNBREAKABLE.length * 15);
      expect(titleBottom(frame)).toBeLessThanOrEqual(rowTop(frame) - 5);
    });

    it(`${set.id}: the title is centred on the thumbnail, whatever it is`, () => {
      const WORD = 'Supercalifragilisticexpialidocious'.repeat(3);
      for (const text of ['Velvet Horizon', TWO_LINES, WORD]) {
        const frame = thumbnailFrame(set, {}, played(0, 0, { ...WEBSITE_VALUES, title: text }));
        const title = find(frame, 'title') as TextFrame;
        expect(title.x + title.width / 2, text).toBeCloseTo(640, 0);
        for (const line of title.lines) {
          expect(title.x + line.x + line.width / 2, text).toBeCloseTo(640, 0);
        }
        expect(titleBottom(frame), text).toBeLessThanOrEqual(rowTop(frame) - 5);
        expect(title.x + title.width).toBeLessThanOrEqual(1280);
      }
    });

    it(`${set.id}: a short title is drawn at full size, as before`, () => {
      const frame = thumbnailFrame(set, {}, played(0, 0));
      const title = find(frame, 'title') as TextFrame;
      expect(title.text.toLowerCase()).toBe('velvet horizon');
      expect(title.shrink).toBe(1);
      expect(title.lines).toHaveLength(1);
    });
  }
});

describe('the big grade of the sets', () => {
  /** The left and right edge of a text as drawn, from the left of the thumbnail. */
  const span = (frame: ReturnType<typeof thumbnailFrame>, id: string): [number, number] => {
    const text = find(frame, id) as TextFrame;
    const widest = Math.max(
      ...(text.lines.length === 0 ? [text.textWidth] : text.lines.map((line) => line.width)),
    );
    const width = text.lines.length === 0 ? text.textWidth : widest;
    const left = text.align === 'right' ? text.x + text.width - width : text.x;
    return [left, left + width];
  };

  for (const set of [THUMBNAIL_ARC, THUMBNAIL_HAIRLINE, THUMBNAIL_ARCADE]) {
    it(`${set.id}: no grade runs into the accuracy, and a single letter is drawn as before`, () => {
      for (const grade of ['SS', 'S', 'A', 'B', 'C', 'D', 'F']) {
        // 100.00 is the widest accuracy there is.
        for (const acc of ['98.71', '100.00']) {
          const frame = thumbnailFrame(set, {}, played(0, 0, { ...WEBSITE_VALUES, grade, acc }));
          const [, gradeRight] = span(frame, 'grade');
          const [accuracyLeft] = span(frame, 'acc');
          expect(gradeRight, `${grade} at ${acc}`).toBeLessThanOrEqual(accuracyLeft);
          const text = find(frame, 'grade') as TextFrame;
          if (grade.length === 1) expect(text.shrink, grade).toBe(1);
          else expect(text.shrink, grade).toBeLessThan(1);
        }
      }
    });
  }

  it('Block: every grade stays inside its plate', () => {
    for (const grade of ['SS', 'S', 'A', 'B', 'C', 'D', 'F']) {
      const frame = thumbnailFrame(
        THUMBNAIL_BLOCK,
        {},
        played(0, 0, { ...WEBSITE_VALUES, grade, acc: '100.00' }),
      );
      const plate = find(frame, 'grade-plate')!;
      const text = find(frame, 'grade') as TextFrame;
      const left = text.x - text.textWidth / 2;
      expect(left, grade).toBeGreaterThanOrEqual(plate.x);
      expect(left + text.textWidth, grade).toBeLessThanOrEqual(plate.x + plate.width);
      const [accuracyLeft] = span(frame, 'acc');
      expect(plate.x + plate.width, grade).toBeLessThanOrEqual(accuracyLeft);
    }
  });
});

describe('the country code of the sets', () => {
  it('is under the picture in Hairline, which has no plate, and on its foot in the others', () => {
    for (const set of SETS) {
      const frame = thumbnailFrame(set, {}, played(0, 0), { avatar: true });
      const picture = find(frame, 'avatar')!;
      const country = find(frame, 'country') ?? find(frame, 'country-lean');
      expect(country).toBeDefined();
      const top = (country as { y: number }).y;
      if (set === THUMBNAIL_HAIRLINE) expect(top).toBeGreaterThanOrEqual(picture.y + 150);
      else expect(top).toBeLessThan(picture.y + 150);
    }
  });
});

describe('what each set writes of how the play went', () => {
  for (const set of SETS) {
    it(`${set.id}: the result, the combo, the caption and the pp of a full combo`, () => {
      const draw = (misses: number, breaks: number) =>
        thumbnailFrame(set, {}, played(misses, breaks));
      const fc = draw(0, 0);
      expect(textOf(fc, 'result-text')).toBe('FC');
      expect(find(fc, 'result-sub')).toBeUndefined();
      // Block and Hairline write labels in capitals.
      expect(textOf(fc, 'combo-text')!.toLowerCase()).toBe('1,201x');
      // A full combo has no pp of a full combo under its pp.
      expect(find(fc, 'pp-fc')).toBeUndefined();
      const miss = draw(3, 2);
      expect(textOf(miss, 'result-text')).toBe('3x');
      expect(textOf(miss, 'result-sub')).toBe('2xSB');
      expect(textOf(miss, 'combo-text')!.toLowerCase()).toBe('1.2k / 1.3k');
      expect(textOf(miss, 'pp-fc')).toMatch(/617/);
      const breaks = draw(0, 1);
      expect(textOf(breaks, 'result-text')).toBe('1xSB');
      expect(find(breaks, 'result-sub')).toBeUndefined();
      // No result: nothing in the corner and no combo label from it.
      const none = thumbnailFrame(
        set,
        {},
        {
          values: BEATMAP_VALUES,
          status: { rank: null, topPlay: null, misses: null, sliderBreaks: null },
        },
      );
      expect(find(none, 'result')).toBeUndefined();
      expect(find(none, 'combo')).toBeUndefined();
    });
  }

  it('lays the caption out in runs, the accent ones apart, hidden when empty', () => {
    for (const set of SETS) {
      const caption = (typed: string) =>
        thumbnailFrame(set, {}, played(0, 0), {}, { caption: { kind: 'manual', value: typed } });
      const runs = (typed: string) =>
        ['caption-plain', 'caption-accent'].flatMap((id) => {
          const nodes: string[] = [];
          const walk = (list: readonly unknown[]): void => {
            for (const node of list as { id?: string; text?: string; children?: unknown[] }[]) {
              if (node.id === id && node.text !== undefined)
                nodes.push(`${id}:${node.text.toLowerCase()}`);
              if (node.children !== undefined) walk(node.children);
            }
          };
          walk(caption(typed));
          return nodes;
        });
      // Typed text replaces the generated one; `{…}` runs are the accent's (some sets write capitals).
      expect(runs('2nd {FL} FC')).toEqual([
        'caption-plain:2nd',
        'caption-plain:fc',
        'caption-accent:fl',
      ]);
      expect(runs('')).toEqual([]);
      // A brace without a partner is shown as typed.
      expect(runs('a { b')).toEqual(['caption-plain:a { b']);
    }
  });

  it('shrinks a caption that is measured wider than 1200 to 1200, and leaves a short one alone', () => {
    for (const set of SETS) {
      const widest = (typed: string) => {
        const row = find(
          thumbnailFrame(set, {}, played(0, 0), {}, { caption: { kind: 'manual', value: typed } }),
          'caption',
        ) as { width: number; scaleX: number };
        return row.width * row.scaleX;
      };
      expect(widest('2nd {FL} FC'), set.id).toBeLessThan(1200);
      expect(widest('a {very} long sentence '.repeat(4)), set.id).toBeCloseTo(1200, 3);
    }
  });
});
