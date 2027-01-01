/**
 * The text boxes of the cards and the HUD styles with every shipped font, each on all three roles
 * and the numbers alone, measured with the real widths (`test-support/font-measurer.ts`), at usual,
 * extreme and rare values (`rare-states.ts`). What does not fit is listed in `font-matrix-known.ts`;
 * a line that is not found any more fails too. The thumbnails have `thumbnail-font-matrix.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { FONT_IDS } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { KNOWN } from './font-matrix-known.ts';
import { lookCases } from './look-cases.ts';
import type { LookStates } from './look-cases.ts';
import { statesOf } from './card-pack-states.ts';
import { RARE_CARDS, RARE_HUD } from './rare-states.ts';
import { PACK_STATES } from './set-pack-states.ts';

const HUD_NAMES = [
  'normal',
  'long-mods',
  'follow-scrolled',
  'follow-last',
  'extreme-big-numbers',
  'extreme-heavy-mods',
  'extreme-board-wide-rows',
];

const STATES: LookStates = {
  card: (manifest) => [
    ...statesOf(manifest).filter((state) => state.extreme === true),
    ...RARE_CARDS,
  ],
  hud: [...PACK_STATES.filter((state) => HUD_NAMES.includes(state.name)), ...RARE_HUD],
  thumbnail: () => [],
};

/** A name is made smaller to fit and never cut, however small that is. */
const NAMES = new Set([
  'name',
  'off-name',
  'creator',
  'mapper',
  'player-name',
  'left-name',
  'right-name',
]);

/** `pack | rule | text | other text` of every problem in the fonts `adapt` gives, without repeats. */
function problems(adapt: (theme: ComponentTheme) => ComponentTheme): Set<string> {
  const lines = new Set<string>();
  for (const found of lookCases(adapt, undefined, STATES)) {
    const { fonts } = found.request.theme;
    const measuring = fontMeasurer(fonts);
    const frame = found.frame(measuring, found.moments[0]!);
    for (const { rule, a, b } of checkTextBoxes(frame, found.box, measuring, fonts).violations) {
      if (rule === 'squashed' && NAMES.has(a)) continue;
      // The second ink of a letter printed twice.
      if (a === 'grade-letter-ink' && b === 'grade-letter') continue;
      lines.add(`${found.pack.replace('builtin:', '')} | ${rule} | ${a} | ${b ?? ''}`);
    }
  }
  return lines;
}

describe('the cards and the HUD styles with each font', () => {
  const found = new Map<string, string[]>();
  for (const font of FONT_IDS) {
    for (const [name, roles] of [
      [`numbers=${font}`, { numbers: font }],
      [`all=${font}`, { display: font, body: font, numbers: font }],
    ] as const) {
      for (const line of problems((theme) => ({
        ...theme,
        fonts: { ...theme.fonts, ...roles },
      })))
        found.set(line, [...(found.get(line) ?? []), name]);
    }
  }

  it('have no overlap, overflow or squeeze that is not on the list of known ones', () => {
    expect(
      [...found]
        .filter(([line]) => !KNOWN.includes(line))
        .map(([line, fonts]) => `${line} @ ${fonts.join(',')}`),
    ).toEqual([]);
  });

  it('have every known one still', () => {
    expect(KNOWN.filter((line) => !found.has(line))).toEqual([]);
  });

  it('have none in the fonts of their own look', () => {
    expect([...problems((theme) => theme)]).toEqual([]);
  });

  it('end the commas of their numbers inside their box, in the fonts of their own look', () => {
    const outside = new Set<string>();
    let looked = 0;
    for (const { pack, box, request, frame, moments } of lookCases(undefined, undefined, STATES)) {
      const { fonts } = request.theme;
      const measuring = fontMeasurer(fonts);
      for (const text of checkTextBoxes(frame(measuring, moments[0]!), box, measuring, fonts)
        .texts) {
        if (text.commas === undefined) continue;
        looked += 1;
        if (text.commas > box.height + 0.5) outside.add(`${pack} ${text.id}`);
      }
    }
    expect(looked).toBeGreaterThan(500);
    // 1.5 px under a box that cuts nothing; a higher number would move it in every layout.
    expect([...outside]).toEqual(['builtin:score.hairline value']);
  });
});
