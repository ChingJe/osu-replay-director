/**
 * The mods of the Broadcast bar at a speed of their own: on a second line when one line would draw
 * them smaller than two mods are, both lines on the band and clear of the global rank.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { modIconRef } from '../src/style-packs/run/mod-icon-items.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { BUILTIN_THEMES, DIRECTOR_THEME } from '../src/theme/theme.ts';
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
  readonly rank: number;
  readonly icons?: boolean;
}

function draw(theme: ComponentTheme, play: Play): { marks: Drawn[]; problems: unknown[] } {
  const acronyms = ['HD', 'DT', 'HR', 'FL'];
  const list = (play.mods === 1 ? ['DT'] : acronyms.slice(0, play.mods)).map((acronym) =>
    play.icons === true
      ? { acronym, icon: modIconRef('skin:a', acronym), 'icon.aspect': 1.3 }
      : { acronym },
  );
  const measurer = fontMeasurer(theme.fonts);
  const values = {
    'play.modList': list,
    'play.hasModIcons': play.icons === true,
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
        const middle = map.f;
        marks.push({ id: node.id, size, top: middle - size * 0.36, bottom: middle + size * 0.36 });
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
      expect(mod.size).toBeGreaterThanOrEqual(modsOf(two.marks)[0]!.size - 0.01);
      expect(speed.top).toBeGreaterThanOrEqual(mod.bottom);
    }
    // The widest number font writes the speed smaller beside a rank of seven digits.
    expect(speed.size).toBeGreaterThanOrEqual(play.rank < 1_000_000 ? 17 : 14.5);
    expect(speed.bottom).toBeLessThanOrEqual(BAND);
    expect(problems).toEqual([]);
  });

  it('keeps one mod and its speed on one line beside a short rank', () => {
    const { marks } = draw(theme, { mods: 1, rank: 7, speed: true });
    const [mod] = modsOf(marks);
    expect(speedOf(marks).top).toBeLessThan(mod!.bottom);
  });
});
