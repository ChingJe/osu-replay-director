/**
 * What the packs of the Hairline set draw as a function of their parameters and the play: the
 * ink (the theme's text colour, which the whole set follows), the thin tracks and rules, the
 * numbers under their labels, the serif italic of the name and the ranks, the line of the hit
 * error bar with a tick for each window, and the rows of text of the leaderboard.
 */
import { describe, expect, it } from 'vitest';
import { HAIRLINE_TOKENS } from '../src/style-packs/builtin/sets/hairline.ts';
import { setManifests } from '../src/style-packs/builtin/sets/index.ts';
import type {
  FrameNode,
  GroupFrame,
  RectFrame,
  TextFrame,
} from '../src/style-packs/run/frame-types.ts';
import { colourOfHex, mixColours } from '../src/style-packs/run/values.ts';
import type { Colour } from '../src/style-packs/run/values.ts';
import { HAIRLINE_THEME } from '../src/theme/theme.ts';
import { find, setDrawing, state, text } from './set-pack-draw.ts';
import { PACK_STATES, appliesTo, frameIn } from './set-pack-states.ts';

const { pack, draw } = setDrawing(HAIRLINE_TOKENS);

const hex = (value: string) => colourOfHex(value);
const rect = (type: string, id: string, at = state('normal')): RectFrame =>
  find<RectFrame>(draw(type, at), id)!;
const label = (type: string, id: string, at = state('normal')): TextFrame =>
  find<TextFrame>(draw(type, at), id)!;

/** The theme of a light background: the same set with the text colour set dark. */
const DARK_INK = '#161616';
const LIGHT_THEME = {
  ...HAIRLINE_THEME,
  colours: { ...HAIRLINE_THEME.colours, text: DARK_INK },
};

/** Every colour a frame draws with: texts, fills and strokes of every node under `nodes`. */
function coloursOf(nodes: readonly FrameNode[]): Colour[] {
  const found: Colour[] = [];
  for (const node of nodes) {
    if (node.type === 'text') found.push(node.colour);
    if (node.type === 'rect' || node.type === 'ellipse' || node.type === 'polygon') {
      if (node.fill !== null && 'r' in node.fill) found.push(node.fill);
      if (node.stroke !== null) found.push(node.stroke.colour);
    }
    if (node.type === 'group') found.push(...coloursOf(node.children));
  }
  return found;
}

const sameInk = (a: Colour, b: Colour): boolean => a.r === b.r && a.g === b.g && a.b === b.b;

describe('the Hairline packs', () => {
  it('are named Hairline, one for each of the thirteen elements, each with an ink and no shadow', () => {
    const manifests = setManifests(HAIRLINE_TOKENS);
    expect(manifests.map((manifest) => manifest.id).sort()).toEqual(
      [
        'accuracy',
        'bpm',
        'combo',
        'health',
        'hitError',
        'keys',
        'leaderboard',
        'mods',
        'playerInfo',
        'pp',
        'score',
        'stars',
        'strainGraph',
      ].map((type) => `builtin:${type}.hairline`),
    );
    for (const manifest of manifests) {
      expect(manifest.name).toBe('Hairline');
      const keys = (manifest.params ?? []).map((param) => param.key);
      expect(keys[0], manifest.id).toBe('ink');
      expect(keys).not.toContain('shadow');
      expect(manifest.params![0]).toMatchObject({ kind: 'colour', default: 'text' });
    }
  });

  it('have the defaults of the design', () => {
    const defaults = (type: string): Record<string, unknown> =>
      Object.fromEntries((pack(type).params ?? []).map((param) => [param.key, param.default]));
    expect(defaults('health')).toEqual({
      ink: 'text',
      danger: '#ff4f1f',
      dangerAt: 30,
      gap: 100,
      edge: false,
    });
    expect(defaults('score')).toEqual({ ink: 'text', separator: 'comma', label: true });
    expect(defaults('stars')).toEqual({ ink: 'text', label: true });
    expect(defaults('strainGraph')).toEqual({
      ink: 'text',
      bars: 60,
      legend: true,
      dim: true,
      dimPlayed: false,
      reading: 'accent',
      showReading: true,
      edge: false,
    });
    // No profile pictures in the rows.
    expect(Object.keys(defaults('leaderboard'))).toEqual([
      'ink',
      'rows',
      'order',
      'boardSize',
      'listMode',
      'anchor',
      'scrollTime',
      'otherRows',
      'footer',
    ]);
  });
});

describe('the ink', () => {
  it('is the theme’s text colour, and an element’s own ink replaces it for that element', () => {
    expect(label('score', 'value').colour).toEqual(hex('#f2efe8'));
    const red = state('normal', { params: { ink: hex('#aa0000')! } });
    expect(label('score', 'value', red).colour).toEqual(hex('#aa0000'));
    expect(label('score', 'label', red).colour).toMatchObject({ ...hex('#aa0000'), a: 0.62 });
  });

  it('turns the whole set dark when the theme’s text colour is set dark, on any background', () => {
    const light = hex('#f2efe8')!;
    for (const manifest of setManifests(HAIRLINE_TOKENS)) {
      for (const at of PACK_STATES.filter((entry) => entry.only === undefined)) {
        const colours = coloursOf(frameIn(manifest, at, LIGHT_THEME));
        expect(
          colours.some((colour) => sameInk(colour, light)),
          `${manifest.id} ${at.name} still has the light text colour`,
        ).toBe(false);
      }
    }
    const score = frameIn(pack('score'), state('normal'), LIGHT_THEME);
    expect(find<TextFrame>(score, 'value')!.colour).toEqual(hex(DARK_INK));
  });
});

/** The relative luminance of a colour of 0–255 channels (WCAG 2). */
function luminance(colour: Colour): number {
  const linear = (channel: number): number => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(colour.r) + 0.7152 * linear(colour.g) + 0.0722 * linear(colour.b);
}

/** The contrast ratio of two colours (WCAG 2): 1 for the same, 21 for black on white. */
function contrast(a: Colour, b: Colour): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

/** Every text of the nodes, in the groups too. */
function textsOf(nodes: readonly FrameNode[]): TextFrame[] {
  return nodes.flatMap((node) =>
    node.type === 'text' ? [node] : node.type === 'group' ? textsOf(node.children) : [],
  );
}

describe('the judgement colours on a light background', () => {
  it('stay readable in every pack: every text that is not in the ink or the accent has a contrast of at least 3', () => {
    const background = hex('#e6e1d6')!;
    const excluded = [
      hex(DARK_INK)!,
      hex(HAIRLINE_THEME.accent)!,
      hex(HAIRLINE_TOKENS.palette.standInInk)!,
    ];
    const seen = new Set<string>();
    for (const manifest of setManifests(HAIRLINE_TOKENS)) {
      for (const at of PACK_STATES.filter((entry) => appliesTo(manifest, entry))) {
        for (const text of textsOf(frameIn(manifest, at, LIGHT_THEME))) {
          // Left out: the accent, the set's one brand colour, which is kept in any ink, and the
          // initial on the picture's stand-in tile (light on a dark tile, whatever the ink is).
          // What is checked is every other colour, that is, the colours of the judgements.
          if (excluded.some((colour) => sameInk(text.colour, colour))) continue;
          seen.add(`${manifest.id} ${text.id}`);
          expect(
            contrast(text.colour, background),
            `${manifest.id} ${at.name} ${text.id}`,
          ).toBeGreaterThanOrEqual(3);
        }
      }
    }
    // The labels of the 100s, the 50s and the misses are these texts, and the combo's number
    // while its break flash fades from the accent to the ink.
    expect([...seen].sort()).toEqual([
      'builtin:combo.hairline value',
      'builtin:hitError.hairline meh-label',
      'builtin:hitError.hairline miss-label',
      'builtin:hitError.hairline ok-label',
    ]);
  });
});

describe('the health bars', () => {
  it('are a thin track under a thicker fill in the ink, from the outer end towards the gap', () => {
    const frames = draw('health', state('normal', { values: { hp: 0.5 } }));
    expect(find<RectFrame>(frames, 'track-left')).toMatchObject({
      x: 10,
      y: 23,
      width: 440,
      height: 1,
    });
    expect(find<RectFrame>(frames, 'track-right')).toMatchObject({ x: 550, width: 440 });
    expect(find<RectFrame>(frames, 'track-left')!.fill).toMatchObject({
      ...hex('#f2efe8'),
      a: 0.25,
    });
    const left = find<RectFrame>(frames, 'fill-left')!;
    const right = find<RectFrame>(frames, 'fill-right')!;
    // Half of the 440 px track is left, standing at the inner end; 3 px thick across it.
    expect(left.width).toBeCloseTo(220, 5);
    expect(left.x + left.width).toBeCloseTo(450, 5);
    expect(right.width).toBeCloseTo(220, 5);
    expect(right.x).toBe(550);
    expect([left.y, left.height]).toEqual([22, 3]);
    expect(left.fill).toEqual(hex('#f2efe8'));
  });

  it('have a track in the element’s own ink, at a quarter of it, with no option of its own', () => {
    expect((pack('health').params ?? []).map((param) => param.key)).not.toContain('track');
    const red = state('normal', { params: { ink: hex('#aa0000')! } });
    expect(rect('health', 'track-left', red).fill).toMatchObject({ ...hex('#aa0000'), a: 0.25 });
    expect(rect('health', 'fill-left', red).fill).toEqual(hex('#aa0000'));
  });

  it('turn to the warning colour below the threshold, and move the tracks with the gap', () => {
    expect(rect('health', 'fill-left', state('low-health')).fill).toEqual(hex('#ff4f1f'));
    const wide = draw('health', state('normal', { params: { gap: 200 } }));
    expect(find<RectFrame>(wide, 'track-left')!.width).toBeCloseTo(390, 5);
    expect(find<RectFrame>(wide, 'track-right')!.x).toBeCloseTo(600, 5);
  });
});

describe('the top row', () => {
  it('puts each number under a label that names it, both centred in the box', () => {
    const stars = draw('stars');
    expect(text(stars, 'label')).toBe('STARS');
    expect(text(stars, 'value')).toBe('9.61');
    expect(find<TextFrame>(stars, 'label')).toMatchObject({ x: 70, y: 6, size: 12, weight: 500 });
    expect(find<TextFrame>(stars, 'value')).toMatchObject({ x: 70, y: 24, size: 26, weight: 300 });
    expect(find(stars, 'star')).toBeUndefined();
    expect(text(draw('bpm'), 'value')).toBe('285');
    expect(text(draw('bpm'), 'label')).toBe('BPM');
    expect(text(draw('score'), 'value')).toBe('6,369,594');
    expect(text(draw('score'), 'label')).toBe('SCORE');
  });

  it('centres a number in the box when its label is switched off', () => {
    const off = state('normal', { params: { label: false } });
    for (const type of ['stars', 'bpm', 'score']) {
      expect(find(draw(type, off), 'label'), type).toBeUndefined();
      expect(find<TextFrame>(draw(type, off), 'value')!.y, type).toBe(18);
    }
    expect(find(draw('accuracy', off), 'label')).toBeUndefined();
    const line = find<GroupFrame>(draw('accuracy', off), 'line')!;
    // The line moves up 6 px, so that its numbers (on the line 24) stand on the line 18.
    expect(line.y + find<TextFrame>(line.children, 'value')!.y).toBe(18);
  });

  it('writes the accuracy with the percent sign in the accent and the grade, or without it', () => {
    const accuracy = draw('accuracy');
    expect(text(accuracy, 'label')).toBe('ACCURACY');
    expect(text(accuracy, 'value')).toBe('98.42');
    expect(find<TextFrame>(accuracy, 'percent')!.colour).toEqual(hex('#ff4f1f'));
    expect(text(accuracy, 'grade')).toBe(' S');
    expect(find<TextFrame>(accuracy, 'grade')!.weight).toBe(600);
    expect(find<TextFrame>(accuracy, 'grade')!.colour).toEqual(hex('#f2efe8'));
    expect(
      find(draw('accuracy', state('normal', { params: { grade: false } })), 'grade'),
    ).toBeUndefined();
  });
});

describe('the player', () => {
  it('writes the name in the display face, slanted, and each rank under its label', () => {
    const normal = draw('playerInfo');
    expect(find<TextFrame>(normal, 'name')).toMatchObject({
      font: 'display',
      italic: true,
      x: 190,
      y: 87,
    });
    expect(text(normal, 'name')).toBe('Player');
    expect(text(normal, 'country-rank-label')).toBe('COUNTRY · XX');
    expect(text(normal, 'country-rank-number')).toBe('#3');
    expect(text(normal, 'global-rank-label')).toBe('GLOBAL');
    expect(text(normal, 'global-rank-number')).toBe('#12');
    // Centred 115 px either side of the picture's middle, on the lines of the top row.
    expect(find<TextFrame>(normal, 'country-rank-number')).toMatchObject({ x: 75, y: 62 });
    expect(find<TextFrame>(normal, 'global-rank-label')).toMatchObject({ x: 305, y: 44 });
    expect(find(normal, 'frame')).toBeUndefined();
  });

  it('leaves the country code out of its label when the option is off, and shows only the name without the API', () => {
    const plain = draw('playerInfo', state('normal', { params: { country: false } }));
    expect(text(plain, 'country-rank-label')).toBe('COUNTRY');
    const offline = draw('playerInfo', state('no-api'));
    expect(text(offline, 'name')).toBe('Player');
    expect(find(offline, 'country-rank')).toBeUndefined();
    expect(find(offline, 'global-rank')).toBeUndefined();
  });

  it('keeps the ranks clear of the picture even for a seven-digit rank', () => {
    const wide = state('normal', {
      values: { 'player.globalRank': 1234567, 'player.countryRank': 123456 },
    });
    const frames = draw('playerInfo', wide);
    for (const id of ['country-rank-number', 'global-rank-number']) {
      const number = find<TextFrame>(frames, id)!;
      // Room for 150 px between the picture and the end of the box, centred on the rank.
      expect(number.textWidth).toBeLessThanOrEqual(150);
    }
  });
});

describe('the hit error module', () => {
  it('is a thin rule over the module, a line for the bar with a tick at each window, no bands', () => {
    const frames = draw('hitError');
    expect(find<RectFrame>(frames, 'rule')).toMatchObject({ width: 288, height: 1 });
    expect(find(frames, 'plate')).toBeUndefined();
    for (const id of ['band-50', 'band-100', 'band-300']) expect(find(frames, id)).toBeUndefined();
    expect(find<RectFrame>(frames, 'line')).toMatchObject({ x: 12, width: 264, height: 1 });
    expect(find<RectFrame>(frames, 'tick-300-early')!.x).toBeCloseTo(99.5, 5);
    expect(find<RectFrame>(frames, 'mean-tick')!.fill).toEqual(hex('#ff4f1f'));
  });

  it('writes the counts in the ink under labels in the exact judgement colours with the default ink', () => {
    const counts = draw('hitError');
    const ink = hex('#f2efe8')!;
    expect(find<TextFrame>(counts, 'miss-label')!.colour).toEqual(hex('#ff6b6b'));
    expect(find<TextFrame>(counts, 'ok-label')!.colour).toEqual(hex('#7fdc8a'));
    expect(find<TextFrame>(counts, 'meh-label')!.colour).toEqual(hex('#e8c23a'));
    expect(find<TextFrame>(counts, 'miss-value')!.colour).toEqual(ink);
    expect(find<TextFrame>(counts, 'break-label')!.colour).toEqual(ink);
  });

  it('mixes a share of a dark ink into the labels, the more the darker the ink is', () => {
    const labels = (inkHex: string): Colour => {
      const theme = { ...HAIRLINE_THEME, colours: { ...HAIRLINE_THEME.colours, text: inkHex } };
      const frame = frameIn(pack('hitError'), state('normal'), theme);
      return find<TextFrame>(frame, 'ok-label')!.colour;
    };
    const share = HAIRLINE_TOKENS.hitError.labelInk;
    expect(share).toBe(0.45);
    const green = hex('#7fdc8a')!;
    // Nearly black: almost the whole share (1 - 2 * luminance of #161616 is 0.984).
    const dark = labels(DARK_INK);
    const expected = mixColours(green, hex(DARK_INK)!, share * (1 - 2 * 0.008023));
    expect(dark.r).toBeCloseTo(expected.r, 2);
    expect(dark.g).toBeCloseTo(expected.g, 2);
    expect(dark.b).toBeCloseTo(expected.b, 2);
    // A mid grey (luminance 0.216) mixes less than the black does; a light grey (above 0.5) none.
    const grey = labels('#808080');
    expect(grey.g).toBeGreaterThan(dark.g);
    expect(grey.g).toBeLessThan(green.g);
    expect(labels('#c0c0c0')).toEqual(green);
  });
});

describe('the counters', () => {
  it('stand under a thin rule with no plate, the combo with the highest combo and the mark', () => {
    const combo = draw('combo');
    expect(find(combo, 'plate')).toBeUndefined();
    expect(find<RectFrame>(combo, 'rule')).toMatchObject({ width: 240, height: 1 });
    expect(text(combo, 'value')).toBe('412');
    expect(text(combo, 'rest')).toBe(' / 520×');
    expect(find<TextFrame>(combo, 'value')!.weight).toBe(200);
    expect(text(draw('pp'), 'rest')).toBe(' / 1,477pp');
  });

  it('flash the number in the accent when the combo breaks, and settle back to the ink', () => {
    const events = { 'combo.break': [{ time: 10_000, data: { lost: 412 } }] };
    const value = (at: number): TextFrame =>
      find<TextFrame>(
        frameIn(pack('combo'), state('normal'), HAIRLINE_TOKENS.theme, 10_000 + at, events),
        'value',
      )!;
    expect(value(0).colour).toEqual(hex('#ff4f1f'));
    expect(value(300).colour).not.toEqual(hex('#f2efe8'));
    expect(value(700).colour).toEqual(hex('#f2efe8'));
  });
});

describe('the strain graph', () => {
  const bars = (at = state('normal')): RectFrame[] =>
    find<GroupFrame>(draw('strainGraph', at), 'bars')!.children as RectFrame[];

  it('stands the bars on nothing, with a title line above them', () => {
    const frames = draw('strainGraph');
    expect(find(frames, 'chart')).toBeUndefined();
    expect(find(frames, 'title-block')).toBeUndefined();
    expect(find(frames, 'title-mark')).toBeUndefined();
    expect(text(frames, 'title-name')).toBe('STRAIN');
    expect(bars()).toHaveLength(60);
  });

  it('draws the part played in the ink and the rest at a fifth of it', () => {
    const lit = (bar: RectFrame): boolean =>
      JSON.stringify(bar.fill) === JSON.stringify(hex('#f2efe8'));
    expect(bars().filter(lit)).toHaveLength(Math.floor(60 * 0.46 + 0.5));
    expect(bars().at(-1)!.fill).toMatchObject({ ...hex('#f2efe8'), a: 0.18 });
    expect(bars(state('normal', { params: { dim: false } })).every(lit)).toBe(true);
  });

  it('marks where the play is with a line in the accent that stays inside the box at both ends', () => {
    const line = (position: number) =>
      rect(
        'strainGraph',
        'playhead',
        state('normal', { values: { 'strains.position': position } }),
      );
    expect(line(0.5).fill).toEqual(hex('#ff4f1f'));
    expect(line(0).x).toBe(0);
    expect(line(1).x + line(1).width).toBe(304);
  });
});

describe('the leaderboard', () => {
  const rows = (at = state('normal')): GroupFrame[] =>
    find<GroupFrame>(draw('leaderboard', at), 'rows')!.children as GroupFrame[];

  it('writes the play’s row in the accent with a dash before it, the others in the ink', () => {
    const live = rows()[3]!;
    const other = rows()[0]!;
    expect(find<TextFrame>(live.children, 'name')!.colour).toEqual(hex('#ff4f1f'));
    expect(find<TextFrame>(live.children, 'pp')!.colour).toEqual(hex('#ff4f1f'));
    expect(find<RectFrame>(live.children, 'mark')).toMatchObject({ x: -14, width: 10, height: 2 });
    expect(find<TextFrame>(other.children, 'name')!.colour).toEqual(hex('#f2efe8'));
    expect(find(other.children, 'mark')).toBeUndefined();
    // Half as faint as the row's 60% allows: half in all (the row's share is 0.6 of it).
    expect(find<TextFrame>(other.children, 'rank')!.opacity).toBeCloseTo(0.5 / 0.6);
    expect(find<TextFrame>(live.children, 'rank')!.opacity).toBe(1);
  });

  it('writes the rank in the display face, slanted, and has no picture, grade or plate', () => {
    const row = rows()[0]!;
    expect(find<TextFrame>(row.children, 'rank')).toMatchObject({ font: 'display', italic: true });
    for (const id of ['picture', 'grade', 'rank-block', 'body-block', 'mods-plate']) {
      expect(find(row.children, id), id).toBeUndefined();
    }
    expect(rows().map((entry) => entry.y)).toEqual([0, 46, 92, 138, 184, 230, 276, 322]);
  });

  it('keeps the score line, the pp, the accuracy and the mods in their places', () => {
    const row = rows()[0]!;
    expect(text(row.children, 'score')).toBe('9.1M');
    expect(text(row.children, 'combo')).toBe('1,548X');
    expect(text(row.children, 'misses')).toBe('1 MISS');
    expect(text(row.children, 'pp')).toBe('702');
    expect(text(row.children, 'accuracy')).toBe('99.00%');
    expect(text(row.children, 'mods')).toBe('HD');
    // The pp and accuracy end 50 px from the content's right edge, the mods at the edge.
    expect(find<TextFrame>(row.children, 'pp')!.x).toBe(290 - 50);
    expect(find<TextFrame>(row.children, 'mods')!.x).toBe(290);
  });

  it('writes the footer as a slanted lower-case line at the left, and no footer block', () => {
    const nodes = draw('leaderboard');
    expect(text(nodes, 'footer')).toBe('sorted by score');
    expect(find<TextFrame>(nodes, 'footer')).toMatchObject({
      x: 44,
      italic: true,
      font: 'display',
    });
    expect(find(nodes, 'footer-block')).toBeUndefined();
  });

  it('writes the gliding pp of the pp element in the play’s row', () => {
    const rise = { initial: 480, times: [9900], values: [515.4] };
    const live = state('normal', {
      values: {
        'leaderboard.rows': [
          {
            rank: 1,
            'rank.text': '1',
            name: 'Player',
            avatar: null,
            pp: 515.4,
            score: 6_000_000,
            'score.total': 6_000_000,
            accuracy: 0.98,
            'combo.max': 400,
            'count.miss': 0,
            mods: '',
            grade: 'S',
            'grade.colour': hex('#f1c94a'),
            'accuracy.text': '98.00',
            live: true,
          },
        ],
      },
      tracks: { pp: rise },
    });
    const row = text(find<GroupFrame>(draw('leaderboard', live), 'rows')!.children, 'pp');
    const element = text(draw('pp', live), 'value');
    expect(element).not.toBe('515');
    expect(row).toBe(element);
  });
});

describe('the keys', () => {
  it('write the speed with its unit as a small label, no blocks, and a line under the count of the key that is down', () => {
    const keys = draw('keys');
    expect(text(keys, 'speed-1')).toBe('180');
    expect(text(keys, 'speed-unit-1')).toBe('BPM');
    expect(find(keys, 'speed-block-1')).toBeUndefined();
    expect(find(keys, 'count-block-1')).toBeUndefined();
    expect(find(keys, 'label-1')).toBeUndefined();
    expect(find<RectFrame>(keys, 'bar-2')).toMatchObject({ x: 222, y: 38, width: 58, height: 3 });
    expect(find<RectFrame>(keys, 'bar-2')!.fill).toEqual(hex('#ff4f1f'));
    // At rest the line is not drawn in any colour.
    expect(find<RectFrame>(keys, 'bar-1')!.fill).toMatchObject({ a: 0 });
  });

  it('gives the speed in quarter notes as half of it', () => {
    const quarter = state('normal', { params: { bpmUnit: 'quarter' } });
    expect(text(draw('keys', quarter), 'speed-1')).toBe('90');
  });
});
