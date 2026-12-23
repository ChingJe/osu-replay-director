/**
 * The text box checker, on frames made by hand with boxes worked out on paper: where a text is
 * drawn (alignment, parents' moves and scales), each rule with a case that breaks it and one that
 * only comes close, and what is left out (a text that is not drawn). Also the pessimistic measurer.
 */
import { describe, expect, it } from 'vitest';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import type {
  FrameBase,
  FrameNode,
  GroupFrame,
  RectFrame,
  TextFrame,
} from '../src/style-packs/run/frame-types.ts';
import type { TextRun } from '../src/style-packs/run/text-measure.ts';

const BASE: Omit<FrameBase, 'x' | 'y' | 'width' | 'height'> = {
  id: null,
  originX: 0,
  originY: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  opacity: 1,
  blend: 'normal',
};
const WHITE = { kind: 'colour', r: 255, g: 255, b: 255, a: 1 } as const;
const GREY = { kind: 'colour', r: 40, g: 40, b: 40, a: 1 } as const;
const PACK = { width: 400, height: 200 };

/** A text of 20 px (ascent 16, descent 4) that is `width` wide, its top left at `x`, `y`. */
function text(
  box: Pick<TextFrame, 'x' | 'y'> & Partial<TextFrame> & { width?: number },
  textWidth = 100,
): TextFrame {
  return {
    ...BASE,
    type: 'text',
    width: 0,
    height: 0,
    text: 'Some text',
    font: 'body',
    size: 20,
    weight: 400,
    letterSpacing: 0,
    colour: WHITE,
    align: 'left',
    valign: 'top',
    uppercase: false,
    tabular: false,
    wrap: false,
    lines: [],
    shadow: null,
    textWidth,
    ascent: 16,
    descent: 4,
    shrink: 1,
    tint: null,
    ...box,
  };
}

function rect(
  box: Pick<RectFrame, 'x' | 'y' | 'width' | 'height'> & Partial<RectFrame>,
): RectFrame {
  return {
    ...BASE,
    type: 'rect',
    radius: [0, 0, 0, 0],
    fill: GREY,
    stroke: null,
    shadow: null,
    ...box,
  };
}

function group(box: Pick<GroupFrame, 'x' | 'y' | 'children'> & Partial<GroupFrame>): GroupFrame {
  return { ...BASE, type: 'group', width: 0, height: 0, clip: false, radius: [0, 0, 0, 0], ...box };
}

const rules = (frame: readonly FrameNode[], pack = PACK): string[] =>
  checkTextBoxes(frame, pack).violations.map((entry) => entry.rule);

describe('where a text is drawn', () => {
  const boxOf = (node: TextFrame, parents: (child: FrameNode) => FrameNode = (child) => child) => {
    const [only] = checkTextBoxes([parents(node)], PACK).texts;
    return [only!.x0, only!.y0, only!.x1, only!.y1];
  };

  it('hangs from its alignment point: left, centre and right of its own width', () => {
    expect(boxOf(text({ x: 50, y: 10, align: 'left' }))).toEqual([50, 10, 150, 30]);
    expect(boxOf(text({ x: 50, y: 10, align: 'center' }))).toEqual([0, 10, 100, 30]);
    expect(boxOf(text({ x: 50, y: 10, align: 'right' }))).toEqual([-50, 10, 50, 30]);
    // In a box of its own, it is held by the box's edge or middle.
    expect(boxOf(text({ x: 50, y: 10, width: 300, align: 'right' }))).toEqual([250, 10, 350, 30]);
    expect(boxOf(text({ x: 50, y: 10, width: 300, align: 'center' }))).toEqual([150, 10, 250, 30]);
  });

  it('hangs from its vertical alignment: top, middle, bottom and baseline', () => {
    expect(boxOf(text({ x: 0, y: 100, valign: 'top' }))).toEqual([0, 100, 100, 120]);
    expect(boxOf(text({ x: 0, y: 100, valign: 'middle' }))).toEqual([0, 90, 100, 110]);
    expect(boxOf(text({ x: 0, y: 100, valign: 'bottom' }))).toEqual([0, 80, 100, 100]);
    expect(boxOf(text({ x: 0, y: 100, valign: 'baseline' }))).toEqual([0, 84, 100, 104]);
  });

  it('is the box of its lines when it wraps', () => {
    const wrapped = text({
      x: 10,
      y: 10,
      wrap: true,
      width: 200,
      lines: [
        { x: 0, y: 0, width: 150, height: 20 },
        { x: 20, y: 20, width: 100, height: 20 },
      ],
    });
    expect(boxOf(wrapped)).toEqual([10, 10, 160, 50]);
  });

  it('follows the moves, scales and translation of its parents', () => {
    const inner = text({ x: 10, y: 5 });
    const moved = (child: FrameNode) =>
      group({ x: 100, y: 50, scaleX: 2, scaleY: 2, translate: [4, 6], children: [child] });
    // The group's origin is at (100, 50) + (4, 6); the text is doubled about it.
    expect(boxOf(inner, moved)).toEqual([124, 66, 324, 106]);
  });
});

describe('the rules', () => {
  it('finds two texts of one row that run into each other, and not two that only touch', () => {
    const left = text({ id: 'left', x: 0, y: 10 });
    expect(rules([left, text({ id: 'right', x: 99, y: 10 })])).toEqual(['same-row']);
    expect(rules([left, text({ x: 100.4, y: 10 })])).toEqual([]);
    // The row may be a little off: the vertical ranges still overlap by more than half.
    expect(rules([left, text({ x: 50, y: 18 })])).toEqual(['same-row']);
    const [found] = checkTextBoxes([left, text({ id: 'right', x: 99, y: 10 })], PACK).violations;
    expect(found).toMatchObject({ rule: 'same-row', a: 'left', b: 'right' });
  });

  it('finds stacked texts that cover each other, and lets tight lines be', () => {
    const above = text({ x: 0, y: 10 });
    // 3 px of the 20 px high boxes (the cut at 15 % of the height leaves them apart).
    expect(rules([above, text({ x: 0, y: 27 })])).toEqual([]);
    // 8 px: the second line is on the first.
    expect(rules([above, text({ x: 0, y: 22 })])).toEqual(['stacked']);
    // Not over each other sideways.
    expect(rules([above, text({ x: 200, y: 22 })])).toEqual([]);
  });

  it('leaves out a text that is not drawn or has nothing in it', () => {
    const base = text({ x: 0, y: 10 });
    const same = text({ x: 40, y: 10 });
    expect(rules([base, { ...same, opacity: 0 }])).toEqual([]);
    expect(rules([base, group({ x: 0, y: 0, opacity: 0, children: [same] })])).toEqual([]);
    expect(rules([base, { ...same, colour: { ...WHITE, a: 0 } }])).toEqual([]);
    expect(rules([base, { ...same, text: '' }])).toEqual([]);
  });

  it('counts a text and its copy, a shadow drawn as a second text, as one', () => {
    expect(rules([text({ x: 0, y: 10 }), text({ x: 1, y: 11 })])).toEqual([]);
  });

  it('finds a text that sticks out of the pack', () => {
    expect(rules([text({ x: 350, y: 10 })])).toEqual(['outside-pack']);
    expect(rules([text({ x: -3, y: 10 })])).toEqual(['outside-pack']);
    expect(rules([text({ x: 300, y: 10 })])).toEqual([]);
    // The font's box is taller than its glyphs: a hair of it below the edge is let go.
    expect(rules([text({ x: 0, y: 181 })])).toEqual([]);
    expect(rules([text({ x: 0, y: 190 })])).toEqual(['outside-pack']);
  });

  it('says where the tails of the commas of a number end', () => {
    const tail = (node: Partial<TextFrame>): number | undefined =>
      checkTextBoxes([text({ x: 0, y: 100, font: 'inter', text: '1,234', ...node })], PACK)
        .texts[0]!.commas;
    // The baseline is 16 px down; at weight 400 a comma of 20 px reaches 0.141 of the size under it.
    expect(tail({})).toBeCloseTo(118.82, 9);
    expect(tail({ weight: 900 })).toBeCloseTo(119.44, 9);
    expect(tail({ shrink: 0.5, shrinkBoth: true, ascent: 8, descent: 2 })).toBeCloseTo(109.41, 9);
    // Squeezed in width only, a letter keeps its height.
    expect(tail({ shrink: 0.5 })).toBeCloseTo(118.82, 9);
    expect(tail({ text: '1234' })).toBeUndefined();
    expect(tail({ text: 'one, two' })).toBeUndefined();
  });

  it('finds a text cut by a group that clips, and leaves out one that is wholly cut', () => {
    const window = (child: FrameNode) =>
      group({ x: 0, y: 0, width: 150, height: 100, clip: true, children: [child] });
    expect(rules([window(text({ x: 80, y: 10 }))])).toEqual(['clipped']);
    expect(rules([window(text({ x: 30, y: 10 }))])).toEqual([]);
    expect(rules([window(text({ x: 200, y: 10 }))])).toEqual([]);
  });

  it('finds a text that sticks out of the rectangle it is drawn on', () => {
    const plate = rect({ id: 'plate', x: 0, y: 0, width: 120, height: 30 });
    expect(rules([plate, text({ x: 10, y: 5 })])).toEqual([]);
    expect(rules([plate, text({ x: 30, y: 5 })])).toEqual(['outside-backing']);
    // A rectangle drawn after the text is not under it.
    expect(rules([text({ x: 30, y: 5 }), plate])).toEqual([]);
    // Rectangles of one paint that touch are one plate.
    const two = [
      rect({ x: 0, y: 0, width: 80, height: 30 }),
      rect({ x: 80, y: 0, width: 80, height: 30 }),
    ];
    expect(rules([...two, text({ x: 30, y: 5 })])).toEqual([]);
    // A rectangle that does not show is no plate.
    expect(rules([{ ...plate, fill: null }, text({ x: 30, y: 5 })])).toEqual([]);
    expect(rules([{ ...plate, opacity: 0 }, text({ x: 30, y: 5 })])).toEqual([]);
  });

  it('finds a text twice as wide as its plate, and one on a plate that a panel is behind', () => {
    const plate = rect({ id: 'plate', x: 100, y: 5, width: 50, height: 30 });
    // 100 wide on a plate of 50: the centre is on the plate, the glyphs are not.
    expect(rules([plate, text({ x: 75, y: 10 })])).toEqual(['outside-backing']);
    // A panel of another paint behind the plate does not take the text's part: the plate does.
    const panel = rect({ x: 0, y: 0, width: 400, height: 100, fill: { ...WHITE, a: 0.5 } });
    expect(rules([panel, plate, text({ x: 75, y: 10 })])).toEqual(['outside-backing']);
    // The same, with a panel of the plate's own paint: it is the panel's, not the plate's, edge.
    const samePaint = rect({ x: 0, y: 0, width: 400, height: 100 });
    expect(rules([samePaint, plate, text({ x: 75, y: 10 })])).toEqual(['outside-backing']);
    // A text that fits the plate is fine with or without the panel.
    expect(rules([panel, plate, text({ x: 110, y: 10 }, 30)])).toEqual([]);
  });

  it('does not take a thin rule under a text for what it is drawn on', () => {
    const rule = rect({ x: 0, y: 12, width: 60, height: 2 });
    expect(rules([rule, text({ x: 0, y: 10 })])).toEqual([]);
  });

  it('holds a text to its own plate', () => {
    const plate = { x: 0, y: 0, width: 90, height: 20, radius: 0, fill: GREY, stroke: null };
    expect(rules([text({ x: 0, y: 0, plate })])).toEqual(['outside-backing']);
    expect(rules([text({ x: 0, y: 0, plate: { ...plate, width: 110 } })])).toEqual([]);
  });

  it('finds a text shrunk too far, and lists one shrunk some', () => {
    expect(rules([text({ x: 0, y: 10, shrink: 0.5 })])).toEqual(['squashed']);
    const some = checkTextBoxes([text({ id: 'name', x: 0, y: 10, shrink: 0.6 })], PACK);
    expect(some.violations).toEqual([]);
    expect(some.squeezed).toHaveLength(1);
    expect(some.squeezed[0]).toContain('name');
    expect(checkTextBoxes([text({ x: 0, y: 10, shrink: 0.8 })], PACK).squeezed).toEqual([]);
  });
});

describe('a text made smaller for its letter spacing', () => {
  // A text of 20 px that is 50 wide and 10 high as drawn: laid out 100 wide and 20 high, made half.
  const fitted = (change: Partial<TextFrame> = {}): TextFrame =>
    text({ x: 0, y: 10, fitScale: 0.5, ascent: 8, descent: 2, ...change }, 50);

  it('is checked by the box it is drawn in', () => {
    const [only] = checkTextBoxes([fitted()], PACK).texts;
    expect([only!.x0, only!.y0, only!.x1, only!.y1]).toEqual([0, 10, 50, 20]);
    // Next to a text that starts at 60, it is clear; at its laid out width it would not be.
    expect(rules([fitted(), text({ x: 60, y: 10 })])).toEqual([]);
    expect(rules([fitted(), text({ x: 40, y: 10 })])).toEqual(['same-row']);
    // In a plate as wide as it is drawn, not as wide as it was laid out.
    const plate = { x: 0, y: 0, width: 60, height: 30, radius: 0, fill: GREY, stroke: null };
    expect(rules([fitted({ plate })])).toEqual([]);
  });

  it('is not squashed: only the shrink of maxWidth is', () => {
    expect(rules([fitted({ fitScale: 0.3 })])).toEqual([]);
    expect(rules([fitted({ shrink: 0.5 })])).toEqual(['squashed']);
    expect(checkTextBoxes([fitted({ fitScale: 0.3 })], PACK).squeezed).toEqual([]);
  });

  it('is listed in the report with its scale, one line each, and a text that is not is not', () => {
    const report = checkTextBoxes(
      [
        fitted({ id: 'a-label' }),
        fitted({ id: 'b-label', y: 60, fitScale: 0.65 }),
        text({ id: 'plain', x: 200, y: 10 }),
      ],
      PACK,
    );
    expect(report.fitted).toHaveLength(2);
    expect(report.fitted[0]).toContain('a-label');
    expect(report.fitted[0]).toContain('0.50');
    expect(report.fitted[1]).toContain('b-label');
    expect(report.fitted[1]).toContain('0.65');
    expect(report.texts.map((box) => box.fitScale)).toEqual([0.5, 0.65, 1]);
    expect(checkTextBoxes([text({ x: 0, y: 10 })], PACK).fitted).toEqual([]);
  });
});

describe('the pessimistic measurer', () => {
  const run = (text: string, change: Partial<TextRun> = {}): TextRun => ({
    text,
    font: 'body',
    size: 10,
    weight: 400,
    letterSpacing: 0,
    tabular: false,
    shadowDistance: 0,
    ...change,
  });
  const measure = (text: string, change: Partial<TextRun> = {}) =>
    PESSIMISTIC_MEASURER.measure(run(text, change));

  it('gives letters 0.62 of the size, digits 0.6 and full-width characters 1', () => {
    expect(measure('abc').width).toBeCloseTo(18.6);
    expect(measure('123').width).toBeCloseTo(18);
    expect(measure('日本語').width).toBeCloseTo(30);
    expect(measure('한글').width).toBeCloseTo(20);
    expect(measure('Ａ').width).toBeCloseTo(10);
  });

  it('adds the letter spacing of each character and the distance of a shadow', () => {
    expect(measure('abc', { letterSpacing: 1, shadowDistance: 2 }).width).toBeCloseTo(23.6);
  });

  it('keeps the ascent at 0.8 of the size and the descent at 0.2', () => {
    expect(measure('a')).toMatchObject({ ascent: 8, descent: 2, lineHeight: 10 });
  });

  it('breaks lines at spaces, and inside a word that is longer than the line', () => {
    expect(measure('ab cd ef', { wrapWidth: 14 }).lines).toHaveLength(3);
    const word = measure('abcdefghij', { wrapWidth: 20 });
    expect(word.lines.length).toBeGreaterThan(3);
    expect(Math.max(...word.lines)).toBeLessThanOrEqual(20);
  });
});

describe('a text of flat letters held by its glyphs', () => {
  // A measurer whose capital is 0.7 of the size and whose box is 0.8 above the baseline and 0.2 below.
  const MEASURER = {
    measure: (run: TextRun) => ({
      width: 100,
      ascent: run.size * 0.8,
      descent: run.size * 0.2,
      capHeight: run.size * 0.7,
      leftBearing: 0,
      rightBearing: 0,
      lines: [100],
      lineHeight: run.size,
    }),
  };
  // A grade of 200 px: its box is 0 to 200, its baseline at 160, its capitals reach up to 20.
  const grade = (letters: string): TextFrame =>
    text({ id: 'grade', x: 0, y: 0, size: 200, ascent: 160, descent: 40, text: letters });
  // A caption of 20 px that starts at 170, under the baseline of the grade but inside its box.
  const caption = text({ id: 'caption', x: 0, y: 170, text: 'Under it' });
  const found = (frame: FrameNode[], measurer: typeof MEASURER | null) =>
    checkTextBoxes(frame, PACK, measurer).violations.map((entry) => `${entry.rule} ${entry.a}`);

  it('does not count the room a grade has under its baseline as overlapping the text there', () => {
    expect(found([grade('S'), caption], null)).toEqual(['same-row grade']);
    expect(found([grade('S'), caption], MEASURER)).toEqual([]);
    const [one] = checkTextBoxes([grade('S')], PACK, MEASURER).texts;
    expect(one!.glyphs!.y0).toBeCloseTo(160 - 140 - 5, 5);
    expect(one!.glyphs!.y1).toBeCloseTo(165, 5);
  });

  it('still finds the glyphs that do touch the text', () => {
    // The caption's box 150 to 170 holds the baseline of the grade: the glyphs reach it.
    const touching = text({ id: 'caption', x: 0, y: 150, text: 'Under it' });
    expect(found([grade('S'), touching], MEASURER)).toEqual(['same-row grade']);
  });

  it('keeps the box of a text that may have a descender or an accent, and of a J or a Q', () => {
    for (const letters of ['Sg', 'SÉ', 'SQ', 'SJ', 'Sy']) {
      expect(found([grade(letters), caption], MEASURER), letters).toEqual(['same-row grade']);
    }
    // Digits, capitals, a sign and a lowercase x are held by their glyphs.
    for (const letters of ['1201x', 'FC', '#1', '99.87%']) {
      expect(found([grade(letters), caption], MEASURER), letters).toEqual([]);
    }
  });

  it("keeps the box of a slash, and of a text in Newsreader (by the theme's role too)", () => {
    expect(found([grade('1/2'), caption], MEASURER)).toEqual(['same-row grade']);
    const serif = { ...grade('FC'), font: 'newsreader' };
    expect(found([serif, caption], MEASURER)).toEqual(['same-row grade']);
    const role = { ...grade('FC'), font: 'display' };
    const report = (fonts: Record<string, string>) =>
      checkTextBoxes([role, caption], PACK, MEASURER, fonts).violations.length;
    expect(report({ display: 'newsreader' })).toBe(1);
    expect(report({ display: 'inter' })).toBe(0);
  });

  it('sees capitals in a text written in capitals', () => {
    expect(found([{ ...grade('sss'), uppercase: true }, caption], MEASURER)).toEqual([]);
    expect(found([grade('sss'), caption], MEASURER)).toEqual(['same-row grade']);
  });

  it('holds the glyphs, not the box, to the edge of the pack', () => {
    const low = text({ id: 'low', x: 0, y: 30, size: 200, ascent: 160, descent: 40, text: 'FC' });
    // The box ends at 230, 10 px past the pack's 200 once its tenth is let go; the glyphs end at 195.
    expect(found([low], null)).toEqual(['outside-pack low']);
    expect(found([low], MEASURER)).toEqual([]);
  });
});
