/**
 * What the packs of the Block set draw as a function of their parameters and the play: the
 * defaults of the design, the framed health bars, the blocks under the numbers, the ranks on
 * blocks, the strain bars, the play's row turned over in the leaderboard, and the plate that
 * flashes on a combo break.
 */
import { describe, expect, it } from 'vitest';
import { setManifests } from '../src/style-packs/builtin/sets/index.ts';
import { BLOCK_TOKENS } from '../src/style-packs/builtin/sets/block.ts';
import type { GroupFrame, RectFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import { find, setDrawing, state, text } from './set-pack-draw.ts';
import { frameIn } from './set-pack-states.ts';

const { pack, draw } = setDrawing(BLOCK_TOKENS);

const hex = (value: string) => colourOfHex(value);
const rect = (type: string, id: string, at = state('normal')): RectFrame =>
  find<RectFrame>(draw(type, at), id)!;

describe('the Block packs', () => {
  it('are named Block, one for each of the thirteen elements, and none has a shadow option', () => {
    const manifests = setManifests(BLOCK_TOKENS);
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
      ].map((type) => `builtin:${type}.block`),
    );
    for (const manifest of manifests) {
      expect(manifest.name).toBe('Block');
      expect((manifest.params ?? []).map((param) => param.key)).not.toContain('shadow');
    }
  });

  it('have the defaults of the design', () => {
    const defaults = (type: string): Record<string, unknown> =>
      Object.fromEntries((pack(type).params ?? []).map((param) => [param.key, param.default]));
    expect(defaults('health')).toEqual({
      fill: 'text',
      danger: '#ff3b30',
      dangerAt: 30,
      track: 'surface',
      gap: 120,
    });
    expect(defaults('score')).toEqual({ separator: 'comma' });
    expect(defaults('strainGraph')).toEqual({
      bars: 60,
      legend: true,
      dim: true,
      dimPlayed: false,
      reading: '#ff3b30',
      showReading: true,
    });
  });
});

describe('the health bars', () => {
  it('stand in frames either side of the gap, with the fill at the inner end', () => {
    const frames = draw('health', state('normal', { values: { hp: 0.25 } }));
    expect(find<RectFrame>(frames, 'track-left')).toMatchObject({
      x: 10,
      y: 14,
      width: 430,
      height: 22,
    });
    expect(find<RectFrame>(frames, 'track-right')).toMatchObject({ x: 560, width: 430 });
    const left = find<RectFrame>(frames, 'fill-left')!;
    const right = find<RectFrame>(frames, 'fill-right')!;
    // The fill is 422 px wide at full health, inset 4 px; a quarter of it is left.
    expect(left.width).toBeCloseTo(105.5, 5);
    expect(left.x + left.width).toBeCloseTo(436, 5);
    expect(right.width).toBeCloseTo(105.5, 5);
    expect(right.x).toBeCloseTo(564, 5);
    expect([left.y, left.height]).toEqual([18, 14]);
  });

  it('turn to the warning colour below the threshold, and move the frames with the gap', () => {
    expect(rect('health', 'fill-left', state('low-health')).fill).toEqual(hex('#ff3b30'));
    expect(rect('health', 'fill-left').fill).toEqual(hex('#f4f4f0'));
    const wide = draw('health', state('normal', { params: { gap: 200 } }));
    expect(find<RectFrame>(wide, 'track-left')!.width).toBeCloseTo(390, 5);
    expect(find<RectFrame>(wide, 'track-right')!.x).toBeCloseTo(600, 5);
  });
});

describe('the top row', () => {
  it('puts each number on a block that fills its box', () => {
    const stars = draw('stars');
    expect(find<RectFrame>(stars, 'block')).toMatchObject({ width: 140, height: 36 });
    expect(find<RectFrame>(stars, 'block')!.fill).toEqual(hex('#ffd200'));
    expect(text(stars, 'value')).toBe('9.61');
    expect(find<TextFrame>(stars, 'value')!.colour).toEqual(hex('#000000'));
    expect(text(draw('bpm'), 'value')).toBe('285 BPM');
    expect(text(draw('score'), 'value')).toBe('6,369,594');
    expect(find<RectFrame>(draw('score'), 'block')!.fill).toEqual(hex('#0b0b0c'));
  });

  it('writes the accuracy on a light block and the grade on a block of its own, or not at all', () => {
    const accuracy = draw('accuracy');
    expect(find<RectFrame>(accuracy, 'block')).toMatchObject({ width: 92 });
    expect(find<RectFrame>(accuracy, 'block')!.fill).toEqual(hex('#f4f4f0'));
    expect(text(accuracy, 'value')).toBe('98.42%');
    expect(find<GroupFrame>(accuracy, 'grade-block')).toMatchObject({ x: 96, width: 34 });
    expect(find<TextFrame>(accuracy, 'grade')!.colour).toEqual(hex('#ffd200'));
    expect(
      find(draw('accuracy', state('normal', { params: { grade: false } })), 'grade-block'),
    ).toBeUndefined();
  });
});

describe('the player', () => {
  it('has a frame and a bar under the picture, the name on a block and each rank on a block', () => {
    const normal = draw('playerInfo', state('normal', { params: { countryAs: 'code' } }));
    expect(find<RectFrame>(normal, 'frame')).toMatchObject({ x: -6, y: -6, width: 76, height: 76 });
    expect(find<RectFrame>(normal, 'bar')).toMatchObject({ x: 152, y: 82, width: 76, height: 6 });
    expect(text(normal, 'name')).toBe('PLAYER');
    expect(text(normal, 'country-rank-number')).toBe('#3');
    expect(text(normal, 'country-rank-label')).toBe('FI');
    expect(text(normal, 'global-rank-number')).toBe('#12');
    expect(text(normal, 'global-rank-label')).toBe('GLOBAL');
    const left = find<RectFrame>(normal, 'country-rank-block')!;
    const right = find<RectFrame>(normal, 'global-rank-block')!;
    // Each rank block is 4 px from the frame, on its own side.
    expect(left.x + left.width).toBe(152 - 4);
    expect(right.x).toBe(152 + 76 + 4);
  });

  it('keeps a rank of six or seven digits and its label inside the rank block', () => {
    const wide = state('normal', {
      values: {
        'player.globalRank': 1234567,
        'player.countryRank': 123456,
        'player.country': 'XXX',
      },
      params: { countryAs: 'code' },
    });
    const frames = draw('playerInfo', wide);
    for (const id of ['country-rank', 'global-rank']) {
      const block = find<RectFrame>(frames, `${id}-block`)!;
      const number = find<TextFrame>(frames, `${id}-number`)!;
      const label = find<TextFrame>(frames, `${id}-label`)!;
      // The line sits in a group at the block's left, so its children are in the block's own px.
      expect(number.x).toBeGreaterThanOrEqual(0);
      expect(number.x + number.textWidth + 6).toBeLessThanOrEqual(label.x);
      expect(label.x + label.textWidth).toBeLessThanOrEqual(block.width);
    }
    // The seven-digit global rank is squeezed; the shorter country rank is not.
    expect(find<TextFrame>(frames, 'global-rank-number')!.shrink).toBeLessThan(1);
    expect(find<TextFrame>(frames, 'country-rank-number')!.shrink).toBe(1);
  });

  it('shows only the picture and the name without the API', () => {
    const offline = draw('playerInfo', state('no-api'));
    expect(text(offline, 'name')).toBe('PLAYER');
    expect(find(offline, 'country-rank')).toBeUndefined();
    expect(find(offline, 'global-rank')).toBeUndefined();
  });
});

describe('the hit error module', () => {
  it('writes the counts in the text colour, under labels in their judgement colours', () => {
    const counts = draw('hitError');
    expect(find<TextFrame>(counts, 'miss-label')!.colour).toEqual(hex('#ff6b6b'));
    expect(find<TextFrame>(counts, 'miss-value')!.colour).toEqual(hex('#f4f4f0'));
    expect(find<RectFrame>(counts, 'rule')).toMatchObject({ height: 5 });
  });
});

describe('the counters', () => {
  it('write the combo with the highest combo and the mark in the accent, and the pp with its unit', () => {
    const combo = draw('combo');
    expect(text(combo, 'value')).toBe('412');
    expect(text(combo, 'rest')).toBe(' / 520');
    expect(text(combo, 'mark')).toBe('X');
    expect(find<TextFrame>(combo, 'mark')!.colour).toEqual(hex('#ffd200'));
    expect(text(draw('combo', state('normal', { params: { max: false } })), 'rest')).toBe('');
    expect(text(draw('pp'), 'rest')).toBe(' / 1,477 PP');
    expect(text(draw('pp', state('normal', { params: { fc: false } })), 'rest')).toBe(' PP');
  });

  it('flash the plate in the miss colour when the combo breaks, and settle back', () => {
    const events = { 'combo.break': [{ time: 10_000, data: { lost: 412 } }] };
    const plate = (at: number): RectFrame =>
      find<RectFrame>(
        frameIn(pack('combo'), state('normal'), BLOCK_TOKENS.theme, 10_000 + at, events),
        'plate',
      )!;
    expect(plate(0).fill).toEqual(hex('#ff6b6b'));
    expect(plate(300).fill).not.toEqual(hex('#0b0b0c'));
    expect(plate(700).fill).toEqual(hex('#0b0b0c'));
    // The number itself keeps its colour.
    expect(
      find<TextFrame>(
        frameIn(pack('combo'), state('normal'), BLOCK_TOKENS.theme, 10_100, events),
        'value',
      )!.colour,
    ).toEqual(hex('#f4f4f0'));
  });
});

describe('the strain graph', () => {
  const bars = (at = state('normal')): RectFrame[] =>
    find<GroupFrame>(draw('strainGraph', at), 'bars')!.children as RectFrame[];

  it('draws a bar for each section up to the number of bars asked for', () => {
    // The made-up strain has sixty sections.
    expect(bars()).toHaveLength(60);
    expect(bars(state('normal', { params: { bars: 30 } }))).toHaveLength(30);
    expect(bars(state('normal', { params: { bars: 200 } }))).toHaveLength(60);
  });

  it('draws the part played in the text colour and the rest dimmed, or all of it lit', () => {
    const light = hex('#f4f4f0');
    const played = bars().filter((bar) => JSON.stringify(bar.fill) === JSON.stringify(light));
    // The play is 46 % through: bars whose middle is before it are lit.
    expect(played).toHaveLength(Math.floor(60 * 0.46 + 0.5));
    expect(bars().at(-1)!.fill).toEqual(hex('#3a3a40'));
    const undimmed = bars(state('normal', { params: { dim: false } }));
    expect(undimmed.every((bar) => JSON.stringify(bar.fill) === JSON.stringify(light))).toBe(true);
  });

  it('stands each bar on the chart’s floor, as high as its strain', () => {
    const heights = bars().map((bar) => bar.height);
    expect(new Set(heights).size).toBeGreaterThan(10);
    for (const bar of bars()) expect(bar.y + bar.height).toBeCloseTo(162 - 8, 5);
    // Without the title the chart takes the whole box.
    const free = bars(state('normal', { params: { legend: false } }));
    expect(free[0]!.height).toBeGreaterThan(bars()[0]!.height);
  });

  it('marks where the play is with a line in the accent, at both ends too', () => {
    const line = (position: number) =>
      rect(
        'strainGraph',
        'playhead',
        state('normal', { values: { 'strains.position': position } }),
      );
    expect(line(0.5)).toMatchObject({ x: 10 + 142 - 1, width: 2 });
    expect(line(0.5).fill).toEqual(hex('#ffd200'));
    expect(line(0).x).toBe(9);
    expect(line(1).x).toBe(10 + 284 - 1);
  });
});

describe('the leaderboard', () => {
  const rows = (at = state('normal')): GroupFrame[] =>
    find<GroupFrame>(draw('leaderboard', at), 'rows')!.children as GroupFrame[];

  it('turns the play’s row over: the rank cell in the accent, the body light, the ink dark', () => {
    const live = rows()[3]!;
    const other = rows()[0]!;
    expect(find<RectFrame>(live.children, 'rank-block')!.fill).toEqual(hex('#ffd200'));
    expect(find<RectFrame>(live.children, 'body-block')!.fill).toEqual(hex('#f4f4f0'));
    expect(find<TextFrame>(live.children, 'name')!.colour).toEqual(hex('#000000'));
    expect(find<RectFrame>(other.children, 'rank-block')!.fill).toEqual(hex('#26262a'));
    expect(find<RectFrame>(other.children, 'body-block')!.fill).toEqual(hex('#0b0b0c'));
    expect(find<TextFrame>(other.children, 'name')!.colour).toEqual(hex('#f4f4f0'));
    // No bar, and the others are not dimmed.
    expect(find(live.children, 'mark')).toBeUndefined();
    expect(find<TextFrame>(other.children, 'name')!.opacity).toBe(1);
  });

  it('keeps a row 46 high with a 4 px gap, in capitals, and a block under the footer', () => {
    expect(rows().map((row) => row.y)).toEqual([0, 46, 92, 138, 184, 230, 276, 322]);
    expect(find<RectFrame>(rows()[0]!.children, 'body-block')).toMatchObject({ y: 2, height: 42 });
    expect(text(rows()[0]!.children, 'name')).toBe('ALDER');
    const nodes = draw('leaderboard');
    expect(find<RectFrame>(nodes, 'footer-block')).toMatchObject({ y: 368, height: 24 });
    expect(text(nodes, 'footer')).toBe('SORTED BY SCORE');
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
    expect(row).toBe(`${element}pp`);
  });
});

describe('the keys', () => {
  it('stand the speed and the count on blocks, and light the bar of the key that is down', () => {
    const keys = draw('keys');
    expect(find<RectFrame>(keys, 'speed-block-1')).toMatchObject({ x: 136, width: 72 });
    expect(find<RectFrame>(keys, 'count-block-1')).toMatchObject({ x: 214, width: 66 });
    expect(text(keys, 'speed-1')).toBe('180 BPM');
    expect(find<RectFrame>(keys, 'bar-2')!.fill).toEqual(hex('#ffd200'));
    expect(find<RectFrame>(keys, 'bar-1')!.fill).toEqual(hex('#26262a'));
  });
});
