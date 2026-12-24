/**
 * The mods of the Broadcast bar at a speed of their own: on a second line when one line would draw
 * them smaller than two mods are, both lines on the band and clear of the global rank.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { modIconRef } from '../src/style-packs/run/mod-icon-items.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { BUILTIN_THEMES, DIRECTOR_THEME, FONT_IDS } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { compose, IDENTITY, own } from '../../../test-support/frame-affine.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { frameIn } from './set-pack-states.ts';

const { manifest } = BUILTIN_PACKS.find(
  (pack) => pack.manifest.id === 'builtin:mapInfo.broadcast',
)!;
const THEMES: readonly [string, ComponentTheme][] = [
  ['director', DIRECTOR_THEME],
  ...Object.entries(BUILTIN_THEMES),
];
/** The height of the bar's band. */
const BAND = 66;
/** The share of a text's box that round digits reach past the baseline and the capital height. */
const OVERSHOOT = 0.025;

/** Where the capitals and digits of `node` are drawn, in its own coordinates. */
function glyphsOf(node: TextFrame, measurer: ReturnType<typeof fontMeasurer>): [number, number] {
  const metrics = measurer.measure({
    text: node.text,
    font: node.font,
    size: node.size,
    weight: node.weight,
    letterSpacing: node.letterSpacing,
    tabular: node.tabular,
    shadowDistance: 0,
  });
  const height = node.ascent + node.descent;
  const baseline = (node.height - height) / 2 + (node.capEdge?.shiftY ?? 0) + node.ascent;
  const cap = (metrics.capHeight * node.ascent) / metrics.ascent;
  return [baseline - cap - height * OVERSHOOT, baseline + height * OVERSHOOT];
}

interface Drawn {
  /** The id of the text or picture. */
  readonly id: string;
  /** Its drawn letter or picture size. */
  readonly size: number;
  readonly top: number;
  readonly bottom: number;
}

interface Play {
  readonly mods: number;
  readonly speed: boolean;
  readonly rank: number | null;
  /** Whether a skin draws the mods, or how wide its icons are against their height. */
  readonly icons?: boolean | number;
}

function draw(theme: ComponentTheme, play: Play): { marks: Drawn[]; problems: unknown[] } {
  const acronyms = ['HD', 'DT', 'HR', 'FL'];
  const aspect = play.icons === true ? 1.3 : play.icons || undefined;
  const list = (play.mods === 1 ? ['DT'] : acronyms.slice(0, play.mods)).map((acronym) =>
    aspect === undefined
      ? { acronym }
      : { acronym, icon: modIconRef('skin:a', acronym), 'icon.aspect': aspect },
  );
  const measurer = fontMeasurer(theme.fonts);
  const values = {
    'play.modList': list,
    'play.hasModIcons': aspect !== undefined,
    'player.globalRank': play.rank,
    rate: play.speed ? 1.15 : 1.5,
    'rate.normal': 1.5,
  };
  const frame = frameIn(manifest, { name: 'speed', values, measurer }, theme);
  const marks: Drawn[] = [];
  const walk = (nodes: readonly FrameNode[], outer: typeof IDENTITY): void => {
    for (const node of nodes) {
      const map = compose(outer, own(node));
      if (node.type === 'group') walk(node.children, map);
      else if (node.type === 'text' && node.text !== '' && node.id !== null) {
        const size = node.size * node.shrink * map.d;
        const [top, bottom] = glyphsOf(node, measurer);
        marks.push({ id: node.id, size, top: map.f + top * map.d, bottom: map.f + bottom * map.d });
      } else if (node.type === 'image' && node.id !== null && node.id.includes('-icon')) {
        const size = node.height * map.d;
        marks.push({ id: node.id, size, top: map.f, bottom: map.f + size });
      }
    }
  };
  walk(frame, IDENTITY);
  return { marks, problems: [...checkTextBoxes(frame, manifest.box, measurer).violations] };
}

const modsOf = (marks: readonly Drawn[]): Drawn[] =>
  marks.filter((mark) => /^(mod|own)-(acronym|text|icon)/u.test(mark.id));
const speedOf = (marks: readonly Drawn[]): Drawn => marks.find((mark) => /speed/u.test(mark.id))!;

describe.each(THEMES)('the mods of the Broadcast bar at a speed, %s', (_name, theme) => {
  const CASES = [false, true].flatMap((icons) =>
    [
      { mods: 2, rank: 1234 },
      { mods: 2, rank: 123_456 },
      { mods: 2, rank: 1_234_567 },
      { mods: 1, rank: 1_234_567 },
    ].map((play) => ({ ...play, icons })),
  );

  it.each(CASES)('puts the speed under $mods mods, rank $rank, icons $icons', (play) => {
    const two = draw(theme, { ...play, mods: 2, speed: false });
    const { marks, problems } = draw(theme, { ...play, speed: true });
    const mods = modsOf(marks);
    const speed = speedOf(marks);
    expect(mods).toHaveLength(play.mods);
    for (const mod of mods) {
      // Icons are a little lower on two lines.
      const least = play.icons
        ? Math.min(20, modsOf(two.marks)[0]!.size)
        : modsOf(two.marks)[0]!.size;
      expect(mod.size).toBeGreaterThanOrEqual(least - 0.01);
      expect(speed.top).toBeGreaterThanOrEqual(mod.bottom);
    }
    expect(speed.size).toBeGreaterThanOrEqual(14);
    expect(speed.size).toBeLessThanOrEqual(15);
    expect(problems).toEqual([]);
  });

  it.each(FONT_IDS.flatMap((font) => [false, true].map((icons) => ({ font, icons }))))(
    'leaves room round both lines in $font, icons $icons',
    ({ font, icons }) => {
      const fonts = { ...theme.fonts, numbers: font };
      const { marks } = draw({ ...theme, fonts }, { mods: 2, rank: 123_456, speed: true, icons });
      const speed = speedOf(marks);
      const above = modsOf(marks);
      const label = marks.find((mark) => mark.id === 'label-mods')!;
      expect(BAND - speed.bottom).toBeGreaterThanOrEqual(5);
      for (const mod of above) {
        expect(speed.top - mod.bottom).toBeGreaterThanOrEqual(2);
        expect(mod.top - label.bottom).toBeGreaterThanOrEqual(2);
        if (icons) expect(mod.size).toBeGreaterThanOrEqual(19);
      }
    },
  );

  // Two or three square icons and a speed have their room beside these ranks.
  const FULL =
    theme.fonts.numbers === 'jetbrains-mono'
      ? [{ mods: 2, rank: 1 }]
      : [
          { mods: 2, rank: 12 },
          { mods: 3, rank: null },
        ];

  it.each(FULL)('keeps $mods square icons at full size on one line, rank $rank', (play) => {
    const { marks } = draw(theme, { ...play, icons: 1, speed: true });
    const mods = modsOf(marks);
    for (const mod of mods) expect(mod.size).toBeCloseTo(22);
    expect(speedOf(marks).size).toBeCloseTo(20);
    expect(speedOf(marks).top).toBeLessThan(mods[0]!.bottom);
  });

  it('keeps one mod and its speed on one line beside a short rank', () => {
    const { marks } = draw(theme, { mods: 1, rank: 7, speed: true });
    const [mod] = modsOf(marks);
    expect(speedOf(marks).top).toBeLessThan(mod!.bottom);
  });
});
