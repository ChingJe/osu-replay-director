/**
 * The text boxes of the thumbnails of the sets with every font of the theme in each of its three roles,
 * measured with the real widths of the shipped fonts (`test-support/font-measurer.ts`): for each
 * set, each role (`display`, `body`, `numbers`) in each of the shipped fonts with the other roles as
 * the set's own theme has them, and the three roles in one font. The thumbnails read the fonts of
 * their theme, so a person can put any font on any text; where a text then overlaps another,
 * leaves its backing or is cut, the problem is listed in `thumbnail-font-matrix-known.ts` (one
 * row for each), and every row must still be found, or it is stale and the check fails.
 */
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { describe, expect, it } from 'vitest';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { BUILTIN_THEMES, FONT_IDS, FONT_ROLES } from '../src/theme/theme.ts';
import type { FontId, FontRole } from '../src/theme/theme.ts';
import { lookCases } from './look-cases.ts';
import type { LookStates } from './look-cases.ts';
import { RARE_THUMBNAILS } from './rare-states.ts';
import { thumbnailStates } from './thumbnail-states.ts';
import { KNOWN, OWN_KNOWN } from './thumbnail-font-matrix-known.ts';
import { STARS_X } from '../src/style-packs/builtin/thumbnails/thumbnail-stars.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';

type Fonts = Record<FontRole, FontId>;

const STATES: LookStates = {
  card: () => [],
  hud: [],
  thumbnail: () => [...thumbnailStates(), ...RARE_THUMBNAILS],
};

/** The fonts of each set's own theme. */
const SETS = LOOK_IDS;
const OWN = new Map<string, Fonts>(
  SETS.map((set) => [set, { ...BUILTIN_THEMES[themeIdOfLook(set)].fonts }]),
);

/** Every combination of fonts looked at, named. */
function combinations(own: Fonts): [string, Fonts][] {
  const found: [string, Fonts][] = [];
  for (const role of FONT_ROLES) {
    for (const font of FONT_IDS) found.push([`${role}=${font}`, { ...own, [role]: font }]);
  }
  for (const font of FONT_IDS) {
    found.push([`all=${font}`, { display: font, body: font, numbers: font }]);
  }
  return found;
}

/** The problems of one set in one combination of fonts: `tier | rule | text | other text`, without repeats. */
function problemsOf(look: string, fonts: Fonts): Set<string> {
  const lines = new Set<string>();
  const cases = lookCases((theme) => ({ ...theme, fonts }), undefined, STATES).filter(
    (found) => found.surface === 'thumbnail' && found.look === look,
  );
  for (const found of cases) {
    const measuring = fontMeasurer(fonts);
    const report = checkTextBoxes(
      found.frame(measuring, found.moments[0]!),
      found.box,
      measuring,
      fonts,
    );
    for (const violation of report.violations) {
      lines.add(`${found.tier} | ${violation.rule} | ${violation.a} | ${violation.b ?? ''}`);
    }
  }
  return lines;
}

/** The classes of problem each set has in some combination of fonts: `set | tier | rule | text | other text`. */
function classes(): Map<string, string[]> {
  const found = new Map<string, string[]>();
  for (const [look, own] of OWN) {
    for (const [name, fonts] of combinations(own)) {
      for (const line of problemsOf(look, fonts)) {
        const key = `${look} | ${line}`;
        found.set(key, [...(found.get(key) ?? []), name]);
      }
    }
  }
  return found;
}

const nodesOf = (node: FrameNode): FrameNode[] =>
  node.type === 'group' ? [node, ...node.children.flatMap(nodesOf)] : [node];

describe('the thumbnails with each font in each role', () => {
  const found = classes();

  it('has no overlap, overflow or cut text of a class that is not on the list of known ones', () => {
    expect(
      [...found]
        .filter(([key]) => !KNOWN.includes(key))
        .map(([key, names]) => `${key} @ ${names.join(',')}`),
    ).toEqual([]);
  });

  it('has every known class still found', () => {
    expect(KNOWN.filter((key) => !found.has(key))).toEqual([]);
  });

  it('draws each set in the fonts of its own theme with only the problems of the list of those', () => {
    const problems = [...OWN].flatMap(([look, own]) =>
      [...problemsOf(look, own)].map((line) => `${look} | ${line}`),
    );
    expect(problems.filter((line) => !OWN_KNOWN.includes(line))).toEqual([]);
    expect(OWN_KNOWN.filter((line) => !problems.includes(line))).toEqual([]);
  });

  it('ends a result of four digits before the mark of the star rating', () => {
    let looked = 0;
    for (const numbers of FONT_IDS) {
      const cases = lookCases(
        (theme) => ({ ...theme, fonts: { ...theme.fonts, numbers } }),
        undefined,
        STATES,
      ).filter(({ where }) => where === 'rare, misses');
      for (const { frame, moments, box, request, pack } of cases) {
        const { fonts } = request.theme;
        const measuring = fontMeasurer(fonts);
        const { texts } = checkTextBoxes(frame(measuring, moments[0]!), box, measuring, fonts);
        const result = texts.find(({ id }) => id === 'result-text')!;
        expect(result.text).toContain('1234');
        expect(result.x1, `${pack} ${numbers}`).toBeLessThan(STARS_X - 10);
        looked += 1;
      }
    }
    expect(looked).toBe(SETS.length * FONT_IDS.length);
  });

  it('makes a long result smaller as a whole, not narrower', () => {
    let smaller = 0;
    for (const { frame, moments, request, pack } of lookCases(undefined, undefined, STATES)) {
      for (const node of frame(fontMeasurer(request.theme.fonts), moments[0]!).flatMap(nodesOf)) {
        if (node.type !== 'text' || node.id !== 'result-text' || node.shrink === 1) continue;
        expect(node.shrinkBoth, pack).toBe(true);
        smaller += 1;
      }
    }
    expect(smaller).toBeGreaterThan(0);
  });

  it('looks at every set, role and font', () => {
    expect([...OWN.keys()].sort()).toEqual([...SETS].sort());
    expect(combinations(OWN.get('arc')!)).toHaveLength(3 * FONT_IDS.length + FONT_IDS.length);
  });
});
