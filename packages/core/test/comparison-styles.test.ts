/** What every comparison draws of two pp: the figures, their difference, who leads, and its shapes. */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { packIdOf, sameColour, TWO_PLAY_LOOKS } from '../../../test-support/two-play-looks.ts';
import type { TwoPlayLook } from '../../../test-support/two-play-looks.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type {
  FrameNode,
  PolygonFrame,
  RectFrame,
  TextFrame,
} from '../src/style-packs/run/frame-types.ts';
import type { ScopeSide } from '../src/style-packs/run/scope.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Colour } from '../src/style-packs/run/values.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { LEFT_PLAY_KEY } from '../src/styles/comparison-option.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import { themeIdOfLook } from '../src/theme/looks.ts';
import type { LookId } from '../src/theme/looks.ts';
import { themeValues } from './builtin-pack-fixtures.ts';
import { placed } from './card-fixtures.ts';
import { paramsOf } from './set-pack-states.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { framesOf, playData } from './style-pack-run-fixtures.ts';
import type { FrameInput } from './style-pack-run-fixtures.ts';

const themeOf = ({ look }: TwoPlayLook) => BUILTIN_THEMES[themeIdOfLook(look)];

const packOf = ({ look, shape }: TwoPlayLook) =>
  BUILTIN_PACKS.find(({ manifest }) => manifest.id === packIdOf('comparison', look, shape))!
    .manifest;

const input = (
  look: TwoPlayLook,
  left: number | null,
  right: number | null,
  more: FrameInput = {},
): FrameInput => ({
  values: { 'left.pp': left, 'right.pp': right },
  theme: themeValues(themeOf(look)),
  params: paramsOf(packOf(look), themeOf(look), { name: 'compared', values: {} }),
  measurer: fontMeasurer(themeOf(look).fonts),
  ...more,
});

function read(look: TwoPlayLook, nodes: readonly FrameNode[]) {
  const every = placed(nodes);
  const all = every.filter(({ node }) => node.opacity > 0);
  const text = (id: string): string | null => {
    const found = all.find(({ node }) => node.id === id && node.type === 'text');
    return found?.node.type === 'text' ? found.node.text : null;
  };
  const gap = text('gap') ?? text('left-gap') ?? text('right-gap');
  return {
    pp: [text('left-pp'), text('right-pp')],
    gap,
    gapAt: text('left-gap') === null ? (text('right-gap') === null ? null : 'right') : 'left',
    left: look.read(every, 'left', themeOf(look).accent),
    right: look.read(every, 'right', themeOf(look).accent),
  };
}

const drawn = (look: TwoPlayLook, left: number | null, right: number | null) =>
  read(look, framesOf(packOf(look), [input(look, left, right)])[0]!);

const whole = (text: string | null): number => Number(text!.replaceAll(/[^0-9]/gu, ''));

const CASES = TWO_PLAY_LOOKS.map(
  (look) => [packIdOf('comparison', look.look, look.shape), look] as const,
);

describe.each(CASES)('%s', (_id, look) => {
  const { sizes } = look;
  const even = sizes(0)[0];

  it('writes both pp and what the leader is ahead by', () => {
    const one = drawn(look, 346.4, 335.6);
    expect(one.pp).toEqual(['346', '336']);
    expect(one.gap).toMatch(/^\+10( pp)?$/iu);
    expect([one.left.lit, one.right.lit]).toEqual([true, false]);
    const other = drawn(look, 335.6, 346.4);
    expect(other.pp).toEqual(['336', '346']);
    expect(other.gap).toBe(one.gap);
    expect([other.left.lit, other.right.lit]).toEqual([false, true]);
    expect(other.left.size).toBeCloseTo(one.right.size, 9);
    if (look.oneGap !== true) expect([one.gapAt, other.gapAt]).toEqual(['left', 'right']);
  });

  it('takes the difference of the numbers as written', () => {
    expect(whole(drawn(look, 100.49, 98.51).gap)).toBe(1);
    expect(whole(drawn(look, 1500.4, 9).gap)).toBe(1491);
    expect(drawn(look, 1500.4, 9).pp[0]).toBe('1,500');
  });

  it('has no leader where the numbers written are the same', () => {
    for (const [left, right] of [
      [0, 0],
      [100.4, 99.6],
      [812, 812],
    ] as const) {
      const level = drawn(look, left, right);
      expect(level.gap).toBeNull();
      expect([level.left, level.right].map(({ size, lit }) => [size, lit])).toEqual([
        [even, false],
        [even, false],
      ]);
    }
  });

  it('has neither numbers nor a leader before a pp is known', () => {
    for (const [left, right] of [
      [null, null],
      [120, null],
      [null, 120],
    ] as const) {
      const unknown = drawn(look, left, right);
      expect(unknown.pp).toEqual([left, right].map((pp) => (pp === null ? '—' : String(pp))));
      expect(unknown.gap).toBeNull();
      expect([unknown.left.size, unknown.right.size]).toEqual([even, even]);
    }
  });

  it('tells the two apart by their sizes as far as a whole lead', () => {
    // A whole lead is a fifth of the higher pp, and 30 pp at least.
    for (const [left, right, lead] of [
      [500, 450, 0.5],
      [500, 400, 1],
      [500, 20, 1],
      [90, 75, 0.5],
      [5, 0, 5 / 30],
    ] as const) {
      const { left: ahead, right: behind } = drawn(look, left, right);
      const [more, less] = sizes(lead);
      expect(ahead.size, `${left} to ${right}`).toBeCloseTo(more, 6);
      expect(behind.size, `${left} to ${right}`).toBeCloseTo(less, 6);
    }
  });

  it('adds up while the pp glide, each by the history of its own play', () => {
    const pp = (at: number, from: number, to: number) =>
      playData({}, { pp: { initial: 0, times: [500, at], values: [from, to] } });
    const sides = (time: number): Record<'left' | 'right', ScopeSide> => ({
      left: { play: pp(1000, 100, 180), glideTime: time },
      right: { play: pp(850, 100, 140), glideTime: time },
    });
    const at = (time: number) =>
      // The clip's own time says nothing of either glide.
      input(look, time < 1000 ? 100 : 180, time < 850 ? 100 : 140, { time: 0, sides: sides(time) });
    const times = [840, 860, 900, 1000, 1020, 1060, 1150, 1300, 1400, 2000, 1020];
    const frames = framesOf(packOf(look), times.map(at)).map((frame) => read(look, frame));
    for (const [index, frame] of frames.entries()) {
      const [left, right] = frame.pp.map(whole) as [number, number];
      const gap = Math.abs(left - right);
      expect(frame.gap === null ? 0 : whole(frame.gap), `at ${times[index]}`).toBe(gap);
    }
    const lefts = frames.map(({ pp: [left] }) => whole(left!));
    expect(lefts.slice(0, 3)).toEqual([100, 100, 100]);
    expect(lefts[4]).toBeGreaterThan(100);
    expect(lefts[4]).toBeLessThan(180);
    expect(lefts.slice(8, 10)).toEqual([180, 180]);
    // The same moment looks the same after a jump back.
    expect(frames.at(-1)).toEqual(frames[4]);
    const rights = frames.map(({ pp: [, right] }) => whole(right!));
    expect(rights[1]).toBeLessThan(140);
    expect(rights.slice(7, 10)).toEqual([140, 140, 140]);
  });

  it('comes to the last pp of a play that has ended, and to who leads by it', () => {
    const steady = playData({}, { pp: { initial: 400, times: [], values: [] } });
    // Its last miss is what it fails by.
    const failed = playData({}, { pp: { initial: 412, times: [900], values: [371] } });
    const at = (time: number) =>
      input(look, time < 900 ? 412 : 371, 400, {
        time,
        sides: {
          left: { play: failed, glideTime: time },
          right: { play: steady, glideTime: time },
        },
      });
    const times = [899, 900, 950, 1300, 5000, 950];
    const frames = framesOf(packOf(look), times.map(at)).map((frame) => read(look, frame));
    expect(frames[0]!.pp).toEqual(['412', '400']);
    expect(frames[1]).toEqual(frames[0]);
    expect(whole(frames[2]!.pp[0]!)).toBeGreaterThan(371);
    expect(whole(frames[2]!.pp[0]!)).toBeLessThan(412);
    for (const frame of frames.slice(3, 5)) {
      expect(frame.pp).toEqual(['371', '400']);
      expect(whole(frame.gap)).toBe(29);
      expect([frame.left.lit, frame.right.lit]).toEqual([false, true]);
    }
    expect(frames[5]).toEqual(frames[2]);
  });
});

describe('the bars of Arc', () => {
  const [wide, tall] = TWO_PLAY_LOOKS.filter(({ look }) => look === 'arc') as [
    TwoPlayLook,
    TwoPlayLook,
  ];

  it('keep their middles where the plays stand one over the other', () => {
    const { left, right } = drawn(tall, 500, 400);
    expect(right.middle).toBeCloseTo(left.middle, 6);
  });

  it('are drawn from the middle of the picture outwards where they stand side by side', () => {
    const [far, near] = [drawn(wide, 400, 500), drawn(wide, 500, 400)];
    expect(far.left.middle + far.left.size / 2).toBeCloseTo(near.left.middle + 400, 6);
    expect(near.right.middle - near.right.size / 2).toBeCloseTo(far.right.middle - 400, 6);
  });
});

/** What is drawn of the two pp, by id. */
function nodesOf(look: LookId, shape: TwoPlayLook['shape'], left: number, right: number) {
  const one = TWO_PLAY_LOOKS.find((each) => each.look === look && each.shape === shape)!;
  const all = placed(framesOf(packOf(one), [input(one, left, right)])[0]!);
  return {
    theme: themeOf(one),
    node: (id: string) => all.find(({ node }) => node.id === id)!,
  };
}

const inkOf = ({ node }: { readonly node: FrameNode }): Colour => (node as TextFrame).colour;
const light = ({ r, g, b }: Colour): number => (r + g + b) / 3;

const FILLED: readonly (readonly [LookId, TwoPlayLook['shape']])[] = [
  ['block', 'horizontal'],
  ['block', 'vertical'],
  ['arcade', 'horizontal'],
  ['arcade', 'vertical'],
];

describe('a shape filled with the accent', () => {
  it.each(FILLED)('has the pp of the play ahead written dark on it, %s %s', (look, shape) => {
    const { node } = nodesOf(look, shape, 500, 400);
    expect(light(inkOf(node('left-pp')))).toBeLessThan(light(inkOf(node('right-pp'))));
    expect(light(inkOf(node('left-unit')))).toBeLessThan(light(inkOf(node('right-unit'))));
  });
});

describe('the notches of Arcade', () => {
  it('light from the slabs outwards, the same at both ends of a row', () => {
    const { theme, node } = nodesOf('arcade', 'vertical', 400, 444);
    const fill = (id: string): Colour => (node(id).node as PolygonFrame).fill as Colour;
    for (const [side, lit] of [
      ['left', 0],
      ['right', 4],
    ] as const) {
      for (const way of ['before', 'after']) {
        const shown = Array.from({ length: 8 }, (_, i) => fill(`${side}-notch-${way}-${i}`)).map(
          (colour) => sameColour(colour, theme.accent),
        );
        expect(shown, `${side} ${way}`).toEqual(Array.from({ length: 8 }, (_, i) => i < lit));
      }
    }
  });
});

/** The nodes of the player of `side` in `look`, with one mod and no picture. */
function playerNodes(look: LookId, shape: TwoPlayLook['shape'], side: 'left' | 'right') {
  const theme = BUILTIN_THEMES[themeIdOfLook(look)]!;
  const manifest = BUILTIN_PACKS.find(
    (pack) => pack.manifest.id === packIdOf('playerInfo', look, shape),
  )!.manifest;
  const frame = framesOf(manifest, [
    {
      values: { 'progress.total': 100, 'player.name': 'Vey', 'play.modList': [{ acronym: 'HD' }] },
      theme: themeValues(theme),
      params: { ...paramsOf(manifest, theme, { name: 'one', values: {} }), side },
      measurer: fontMeasurer(theme.fonts),
    },
  ])[0]!;
  return {
    theme,
    node: (id: string): FrameNode =>
      placed(frame).find(({ node }) => node.id === id || node.id === `${side}-${id}`)!.node,
  };
}

describe('the mods on filled plates', () => {
  it.each(
    (['arcade', 'riso'] as const).flatMap((look) =>
      (['horizontal', 'vertical'] as const).map((shape) => [look, shape] as const),
    ),
  )('have no edge round their letters, %s %s', (look, shape) => {
    for (const side of ['left', 'right'] as const) {
      const acronym = playerNodes(look, shape, side).node('mod-acronym') as TextFrame;
      expect(acronym.outline, side).toBeUndefined();
    }
  });
});

describe('the scales of Visor', () => {
  it.each(['horizontal', 'vertical'] as const)(
    'colour each mod and its marks by what it does to the play, %s',
    (shape) => {
      const kinds = [
        ['HD', 'FL', 'FI', 'BL'],
        ['HR', 'SD', 'PF'],
        ['DT', 'NC', 'DA'],
        ['EZ', 'NF', 'HT', 'DC'],
        ['RX', 'AP', 'AT', 'SO', 'CN'],
        ['TD'],
      ];
      const { theme } = playerNodes('visor', shape, 'left');
      const manifest = BUILTIN_PACKS.find(
        (pack) => pack.manifest.id === packIdOf('playerInfo', 'visor', shape),
      )!.manifest;
      const colourOf = (acronym: string): string => {
        const nodes = placed(
          framesOf(manifest, [
            {
              values: {
                'progress.total': 100,
                'player.name': 'Vey',
                'play.modList': [{ acronym }],
              },
              theme: themeValues(theme),
              params: paramsOf(manifest, theme, { name: 'one', values: {} }),
              measurer: fontMeasurer(theme.fonts),
            },
          ])[0]!,
        );
        const node = (id: RegExp): FrameNode =>
          nodes.find((one) => id.test(one.node.id ?? ''))!.node;
        const letters = (node(/mod-acronym$/u) as TextFrame).colour;
        expect((node(/tag-top-left-h$/u) as RectFrame).fill, acronym).toEqual(letters);
        return JSON.stringify(letters);
      };
      const coloured = kinds.map((acronyms) => new Set(acronyms.map(colourOf)));
      for (const colours of coloured) expect(colours.size).toBe(1);
      expect(new Set(coloured.flatMap((colours) => [...colours])).size).toBe(kinds.length);
    },
  );

  it.each(['horizontal', 'vertical'] as const)(
    'put the pp ahead and the pointer in the accent, and neither when level, %s',
    (shape) => {
      const inks = (left: number, right: number) => {
        const { node, theme } = nodesOf('visor', shape, left, right);
        const accented = [
          inkOf(node('left-pp')),
          inkOf(node('right-pp')),
          (node('scale-pointer').node as PolygonFrame).stroke!.colour,
        ];
        return accented.map((colour) => sameColour(colour as Colour, theme.accent));
      };
      expect(inks(500, 400)).toEqual([true, false, true]);
      expect(inks(400, 500)).toEqual([false, true, true]);
      expect(inks(400, 400)).toEqual([false, false, false]);
    },
  );

  it('writes the difference over the pointer, but never over a figure', () => {
    const one = TWO_PLAY_LOOKS.find(({ look }) => look === 'visor')!;
    const over = (left: number, right: number): number => {
      const frame = framesOf(packOf(one), [input(one, left, right)])[0]!;
      return placed(frame).find(({ node }) => node.id === 'gap')!.x;
    };
    // The box starts 24 px in: half a lead stands 270 px from the middle, a whole one 390.
    expect(over(500, 450)).toBeCloseTo(960 - 270 - 24, 0);
    expect(over(450, 500)).toBeCloseTo(960 + 270 - 24, 0);
    expect(over(500, 400)).toBeCloseTo(570 - 24, 0);
    expect(over(400, 500)).toBeCloseTo(1350 - 24, 0);
  });
});

describe('the scale of Visor in a vertical picture', () => {
  const look = TWO_PLAY_LOOKS.find((each) => each.look === 'visor' && each.shape === 'vertical')!;

  /** The rects and the pointer of the scale, from the left to the right of the frame. */
  const spans = (left: number, right: number): (readonly [string, number, number])[] =>
    placed(framesOf(packOf(look), [input(look, left, right)])[0]!)
      .filter(({ node }) => node.id?.startsWith('scale-') === true && node.opacity > 0)
      .map(({ node, x }) => {
        if (node.type === 'polygon') {
          const across = node.points.filter((_, i) => i % 2 === 0);
          const half = (node.stroke?.width ?? 0) / 2;
          return [node.id!, x + Math.min(...across) - half, x + Math.max(...across) + half];
        }
        return [node.id!, x, x + (node as RectFrame).width];
      });

  it.each([
    ['the upper play a whole lead ahead', 500, 400],
    ['the lower play a whole lead ahead', 400, 500],
    ['level', 400, 400],
  ])('stands left of the playfields, with %s', (_name, left, right) => {
    const found = spans(left, right);
    expect(found.map(([id]) => id)).toEqual(
      expect.arrayContaining(['scale-rule', 'scale-tick-20', 'scale-reach', 'scale-pointer']),
    );
    for (const [id, from, to] of found) {
      expect(from, id).toBeGreaterThanOrEqual(60);
      expect(to, id).toBeLessThanOrEqual(135);
    }
  });

  it('is the only one', () => {
    const frame = placed(framesOf(packOf(look), [input(look, 500, 400)])[0]!);
    const rules = frame.filter(({ node }) => /scale-rule$/u.test(node.id ?? ''));
    expect(rules.map(({ node }) => node.id)).toEqual(['scale-rule']);
  });
});

describe('the cut stone of Facet', () => {
  const stoneOf = (shape: TwoPlayLook['shape'], left: number | null, right: number | null) => {
    const one = TWO_PLAY_LOOKS.find((each) => each.look === 'facet' && each.shape === shape)!;
    return placed(framesOf(packOf(one), [input(one, left, right)])[0]!);
  };

  it.each([
    [
      'horizontal',
      ['left-face-upper', 'right-face-upper'],
      ['left-face-lower', 'right-face-lower'],
    ],
    ['vertical', ['left-left-end', 'left-right-end'], ['right-left-end', 'right-right-end']],
  ] as const)('lights both ends from one lamp at the upper left, %s', (shape, ...pairs) => {
    const nodes = [...stoneOf(shape, 500, 400), ...stoneOf(shape, 400, 500)];
    const brightness = (id: string): number => {
      const { fill } = nodes.find(({ node }) => node.id === id)!.node as PolygonFrame;
      const { r, g, b } = fill as Colour;
      return r + g + b;
    };
    for (const [left, right] of pairs) {
      expect(brightness(left!), left).toBeGreaterThan(brightness(right!));
    }
  });

  it('writes = on the dividing line while the two are level', () => {
    const written = (left: number | null, right: number | null) =>
      stoneOf('horizontal', left, right)
        .filter(({ node }) => node.id === 'level' || /-gap$/u.test(node.id ?? ''))
        .map(({ node }) => (node as TextFrame).text);
    expect(written(400, 400)).toEqual(['=']);
    expect(written(500, 400)).toEqual(['+100']);
    expect(written(null, 400)).toEqual([]);
    expect(written(null, null)).toEqual([]);
  });

  it('keeps a difficulty name whole over two playfields when the title is short', () => {
    const theme = BUILTIN_THEMES[themeIdOfLook('facet')]!;
    const manifest = BUILTIN_PACKS.find(
      (pack) => pack.manifest.id === packIdOf('mapInfo', 'facet', 'vertical'),
    )!.manifest;
    const nodes = placed(
      framesOf(manifest, [
        {
          values: {
            'progress.total': 100,
            'beatmap.title': 'marble',
            'beatmap.version': "Paper's Extra",
            'beatmap.stars.text': '9.36',
          },
          theme: themeValues(theme),
          params: paramsOf(manifest, theme, { name: 'one', values: {} }),
          measurer: fontMeasurer(theme.fonts),
        },
      ])[0]!,
    );
    const difficulty = nodes.find(({ node }) => node.id === 'difficulty')!.node as TextFrame;
    expect(difficulty.text).toBe("PAPER'S EXTRA");
  });

  it.each([
    ['playerInfo', 'name-plate'],
    ['accuracy', 'box'],
  ] as const)('cuts the plates of the right play from the other side, %s', (type, plate) => {
    const theme = BUILTIN_THEMES[themeIdOfLook('facet')]!;
    const manifest = BUILTIN_PACKS.find(
      (pack) => pack.manifest.id === packIdOf(type, 'facet', 'horizontal'),
    )!.manifest;
    const marks = (side: 'left' | 'right') =>
      placed(
        framesOf(manifest, [
          {
            values: { 'progress.total': 100, 'player.name': 'Vey', 'accuracy.text': '99.00' },
            theme: themeValues(theme),
            params: { ...paramsOf(manifest, theme, { name: 'one', values: {} }), side },
            measurer: fontMeasurer(theme.fonts),
          },
        ])[0]!,
      )
        .map(({ node }) => node.id ?? '')
        .filter((id) => new RegExp(`${plate}-mark(?:-end)?$`, 'u').test(id));
    expect(marks('left').map((id) => id.replace('left-', ''))).toEqual([`${plate}-mark`]);
    expect(marks('right').map((id) => id.replace('right-', ''))).toEqual([`${plate}-mark-end`]);
  });
});

describe('the two inks of Riso', () => {
  const inked = (shape: TwoPlayLook['shape'], left: number | null, right: number | null) => {
    const { theme, node } = nodesOf('riso', shape, left ?? 0, right ?? 0);
    const fill = (id: string): Colour => (node(id).node as RectFrame).fill as Colour;
    return { theme, node, fill };
  };

  it.each(['horizontal', 'vertical'] as const)(
    'give each play its own, the units in neither, %s',
    (shape) => {
      const { theme, node, fill } = inked(shape, 500, 400);
      expect(sameColour(fill('left-run'), theme.accent)).toBe(true);
      expect(sameColour(fill('right-run'), theme.accent)).toBe(false);
      expect(fill('right-ticket-ink')).toEqual(fill('right-run'));
      // Either ink on a unit would give it to that ink's play.
      const muted = colourOfHex(theme.colours.muted)!;
      for (const unit of ['left-unit', 'right-unit'])
        expect(inkOf(node(unit)), unit).toMatchObject({ r: muted.r, g: muted.g, b: muted.b });
    },
  );

  it.each(['horizontal', 'vertical'] as const)(
    'give a play without a picture its own, %s',
    (shape) => {
      const accented = (['left', 'right'] as const).map((side) => {
        const { theme, node } = playerNodes('riso', shape, side);
        return sameColour((node('stand-in') as RectFrame).fill as Colour, theme.accent);
      });
      expect(accented).toEqual([true, false]);
    },
  );

  it('are printed one over the other in the middle', () => {
    const { fill, node } = inked('horizontal', 500, 400);
    expect(fill('core-under')).toEqual(fill('left-run'));
    expect(fill('core-over')).toEqual(fill('right-run'));
    expect(node('core-over').node).toMatchObject({ blend: 'multiply' });
  });

  it('carry an equals sign where the plays are level, and nothing before both are known', () => {
    const written = (left: number | null, right: number | null): string[] => {
      const one = TWO_PLAY_LOOKS.find(({ look }) => look === 'riso')!;
      return placed(framesOf(packOf(one), [input(one, left, right)])[0]!)
        .filter(({ node }) => (node.id === 'gap' || node.id === 'level') && node.opacity > 0)
        .map(({ node }) => (node as TextFrame).text);
    };
    expect(written(400, 400)).toEqual(['=']);
    expect(written(500, 400)).toEqual(['+100 pp']);
    expect(written(null, 400)).toEqual([]);
    expect(written(null, null)).toEqual([]);
  });

  it.each(['horizontal', 'vertical'] as const)(
    'print the paper of the second play in the second, %s',
    (shape) => {
      const theme = themeOf(TWO_PLAY_LOOKS.find(({ look }) => look === 'riso')!);
      for (const [type, id] of [
        ['playerInfo', 'name-chip-ink'],
        ['accuracy', 'figured-ink'],
      ] as const) {
        const manifest = BUILTIN_PACKS.find(
          (pack) => pack.manifest.id === packIdOf(type, 'riso', shape),
        )!.manifest;
        const accented = (side: 'left' | 'right'): boolean => {
          const frame = framesOf(manifest, [
            {
              values: { 'progress.total': 100, 'player.name': 'Vey' },
              theme: themeValues(theme),
              params: { ...paramsOf(manifest, theme, { name: 'one', values: {} }), side },
              measurer: fontMeasurer(theme.fonts),
            },
          ])[0]!;
          const found = placed(frame).find(
            ({ node }) => node.id === id || node.id === `${side}-${id}`,
          )!;
          return sameColour((found.node as RectFrame).fill as Colour, theme.accent);
        };
        expect([accented('left'), accented('right')], type).toEqual([true, false]);
      }
    },
  );
});

describe('the blocks of Block', () => {
  it('carry the difference on the block of the play ahead, however high that is', () => {
    for (const [left, right] of [
      [406, 400],
      [500, 400],
    ] as const) {
      const { node } = nodesOf('block', 'horizontal', left, right);
      const [chip, block] = [node('left-ahead-block'), node('left-block')];
      const over = block.y - (chip.y + (chip.node as RectFrame).height);
      expect(over, `${left} to ${right}`).toBeCloseTo(6, 6);
      expect(chip.x).toBeCloseTo(block.x, 6);
    }
  });

  it('show the dark edge of a rule over the picture alone, none where a block meets it', () => {
    const one = TWO_PLAY_LOOKS.find(({ look, shape }) => look === 'block' && shape === 'vertical')!;
    const drawn = placed(framesOf(packOf(one), [input(one, 500, 400)])[0]!).map(
      ({ node }) => node.id,
    );
    // What is drawn later covers what is drawn before.
    for (const rule of ['rule-top', 'rule-bottom']) {
      for (const block of ['band', 'left-fill', 'right-fill']) {
        expect(drawn.indexOf(`${rule}-edge`), block).toBeLessThan(drawn.indexOf(block));
        expect(drawn.indexOf(rule), block).toBeGreaterThan(drawn.indexOf(block));
      }
    }
  });
});

describe('the difference on the rule of Hairline', () => {
  const look = TWO_PLAY_LOOKS.find((each) => each.look === 'hairline')!;
  const MIDDLE = 902;
  const drawnMarks = (left: number | null, right: number | null) => {
    const all = placed(framesOf(packOf(look), [input(look, left, right)])[0]!).filter(
      ({ node }) => node.opacity > 0,
    );
    const of = (id: string) => all.find(({ node }) => node.id === id);
    return { bar: of('bar'), end: of('bar-end'), gap: of('gap') };
  };

  it.each([
    ['half a lead', 500, 450, 185],
    ['a whole lead', 500, 400, 370],
    ['more than a whole lead', 9999, 1, 370],
    ['the smallest lead', 400, 399, 370 / 80],
  ])('reaches from the middle to the play ahead, %s', (_name, ahead, behind, long) => {
    for (const [left, right, towards] of [
      [ahead, behind, -1],
      [behind, ahead, 1],
    ] as const) {
      const { bar, end, gap } = drawnMarks(left, right);
      const tip = MIDDLE + towards * long;
      const { width } = bar!.node as RectFrame;
      expect(width).toBeCloseTo(long, 6);
      expect(bar!.x).toBeCloseTo(Math.min(MIDDLE, tip), 6);
      expect(end!.x + (end!.node as RectFrame).width / 2).toBeCloseTo(tip, 6);
      // The words stop short of the accuracy at the sides.
      expect(gap!.x).toBeCloseTo(Math.max(MIDDLE - 310, Math.min(MIDDLE + 310, tip)), 6);
      expect((gap!.node as TextFrame).text).toBe(`+${(ahead - behind).toLocaleString('en-US')}`);
    }
  });

  it.each([
    [400, 399],
    [500, 450],
    [500, 400],
    [9999, 1],
    [21_500, 9],
  ])('keeps 6 px under the figures and their units, %i to %i', (ahead, behind) => {
    for (const [left, right] of [
      [ahead, behind],
      [behind, ahead],
    ] as const) {
      const all = placed(framesOf(packOf(look), [input(look, left, right)])[0]!);
      const figures = all.filter(({ node }) => /-(?:pp|unit)$/u.test(node.id ?? ''));
      expect(figures).toHaveLength(4);
      const bottom = Math.max(
        ...figures.map(({ node, y }) => {
          const { text, size } = node as TextFrame;
          // Digits and capitals stand on the baseline; the comma of the numbers hangs under it.
          return y + (text.includes(',') ? 0.1 * size : 0);
        }),
      );
      const marks = all.filter(({ node }) => /^bar(?:-end)?$/u.test(node.id ?? ''));
      expect(marks).toHaveLength(2);
      for (const { node, y } of marks) expect(y - bottom, node.id!).toBeGreaterThanOrEqual(6);
    }
  });

  it('has the line between the plays go down through the rule in one piece', () => {
    const all = placed(framesOf(packOf(look), [input(look, 500, 400)])[0]!);
    const of = (id: string) => all.find(({ node }) => node.id === id)!;
    const [line, rule] = [of('divider'), of('rule')];
    expect(line.y + (line.node as RectFrame).height).toBeGreaterThan(rule.y + 1);
    expect(all.filter(({ node, x }) => node.type === 'rect' && x === line.x)).toHaveLength(1);
  });

  it.each([
    ['level', 400, 400],
    ['the left pp unknown', null, 400],
    ['the right pp unknown', 400, null],
  ])('is not drawn, the rule alone, with the plays %s', (_name, left, right) => {
    expect(drawnMarks(left, right)).toEqual({ bar: undefined, end: undefined, gap: undefined });
  });
});

describe('the figures of Hairline', () => {
  it('mirror the row of the player below', () => {
    const manifest = BUILTIN_PACKS.find(
      (pack) => pack.manifest.id === 'builtin:playerInfo.hairline-pair-vertical',
    )!.manifest;
    const orderOf = (side: 'left' | 'right'): string[] => {
      const theme = themeOf(TWO_PLAY_LOOKS.find(({ look }) => look === 'hairline')!);
      const frame = framesOf(manifest, [
        {
          values: { 'progress.total': 100, 'player.name': 'Vey' },
          theme: themeValues(theme),
          params: { ...paramsOf(manifest, theme, { name: 'one', values: {} }), side },
          measurer: fontMeasurer(theme.fonts),
        },
      ])[0]!;
      const all = placed(frame);
      const at = (id: string): number => all.find(({ node }) => node.id === `${side}-${id}`)!.x;
      return ['stand-in', 'name'].sort((a, b) => at(a) - at(b));
    };
    expect(orderOf('left')).toEqual(['stand-in', 'name']);
    expect(orderOf('right')).toEqual(['name', 'stand-in']);
  });

  it.each(['horizontal', 'vertical'] as const)('have a dark edge on the picture, %s', (shape) => {
    const { node } = nodesOf('hairline', shape, 500, 400);
    for (const id of ['left-pp', 'left-unit', 'right-pp', 'right-unit']) {
      const { outline } = node(id).node as TextFrame;
      expect(outline?.width, id).toBeGreaterThan(0);
      expect(light(outline!.colour), id).toBe(0);
    }
  });

  it.each(['horizontal', 'vertical'] as const)('quieten the play behind, %s', (shape) => {
    const level = nodesOf('hairline', shape, 400, 400);
    const { node } = nodesOf('hairline', shape, 500, 400);
    const ink = inkOf(level.node('right-pp'));
    expect(ink.a).toBe(1);
    expect(inkOf(node('right-pp')).a).toBeCloseTo(0.75, 6);
  });

  it('stand on one rule, however large each is', () => {
    const { node } = nodesOf('hairline', 'horizontal', 500, 400);
    const [ahead, behind] = [node('left-pp'), node('right-pp')];
    // A text set on a baseline is placed by it.
    expect(behind.y).toBeCloseTo(ahead.y, 6);
    expect(node('rule').y - ahead.y).toBeCloseTo(24, 6);
  });

  const boxesAt = (shape: TwoPlayLook['shape'], left: number, right: number) => {
    const one = TWO_PLAY_LOOKS.find((each) => each.look === 'hairline' && each.shape === shape)!;
    const frame = framesOf(packOf(one), [input(one, left, right)])[0]!;
    const { texts } = checkTextBoxes(frame, packOf(one).box, fontMeasurer(themeOf(one).fonts));
    return (id: string) => texts.find((text) => text.id === id)!;
  };
  const LEADS = [
    [500, 400],
    [400, 500],
    [21_500, 9],
    [9, 21_500],
  ] as const;

  it.each(['horizontal', 'vertical'] as const)('keep each unit clear of its pp, %s', (shape) => {
    for (const [left, right] of LEADS) {
      const box = boxesAt(shape, left, right);
      for (const side of ['left', 'right']) {
        const gap = box(`${side}-unit`).x0 - box(`${side}-pp`).x1;
        expect(gap, `${side} of ${left} to ${right}`).toBeGreaterThan(0);
      }
    }
  });

  it('keep off the line between the plays', () => {
    for (const [left, right] of LEADS) {
      const box = boxesAt('horizontal', left, right);
      const line = nodesOf('hairline', 'horizontal', left, right).node('divider');
      const end = line.x + (line.node as RectFrame).width;
      for (const id of ['left-pp', 'left-unit']) {
        expect(box(id).x1, `${id} of ${left} to ${right}`).toBeLessThan(line.x);
      }
      for (const id of ['right-pp', 'right-unit']) {
        expect(box(id).x0, `${id} of ${left} to ${right}`).toBeGreaterThan(end);
      }
    }
  });

  it('stand on the line and hang under it where the plays are one over the other', () => {
    for (const [left, right] of [
      [500, 400],
      [400, 500],
    ] as const) {
      const { node } = nodesOf('hairline', 'vertical', left, right);
      const line = node('line');
      const lower = node('right-pp');
      const rise = 0.71 * (lower.node as TextFrame).size;
      expect(line.y - node('left-pp').y, `${left} to ${right}`).toBeCloseTo(19.5, 6);
      expect(lower.y - rise - (line.y + 3), `${left} to ${right}`).toBeCloseTo(12.5, 6);
    }
  });
});

describe('the names of the two sides', () => {
  const check = (type: string, text: string, more: object = {}) => {
    const root = [{ type: 'text', text }];
    const id = `test:${type}.run`;
    const result = validateStylePack(
      { ...minimalPack(), formatVersion: 6, id, type, root, ...more },
      ['style.json'],
    );
    return result.ok ? null : result.errors.map(({ message }) => message).join('\n');
  };

  it('are read by a comparison alone, from version 6 of the format on', () => {
    expect(check('comparison', '{left.pp} {transition(right.pp, 400ms, ease-out)}')).toBeNull();
    expect(check('pp', '{left.pp}')).toContain('left.pp');
    expect(check('comparison', 'x', { formatVersion: 5 })).toContain('6');
  });

  it('leave the option of who is on the left to the application', () => {
    const named = (key: string) => [{ key, kind: 'boolean', label: 'Left', default: true }];
    expect(check('comparison', 'x', { params: named(LEFT_PLAY_KEY) })).not.toBeNull();
    expect(check('comparison', 'x', { params: named('left') })).toBeNull();
  });
});
