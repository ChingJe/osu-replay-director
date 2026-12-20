/**
 * What Arc's Combo track draws as the combo rises, breaks and rises again: the fill as a share of
 * the full combo, the notch at the highest combo, the FC tag while there has been no miss and no
 * slider break, the flash of a break, and what is left out without the beatmap's full combo or
 * with an option off.
 */
import { describe, expect, it } from 'vitest';
import { ARC_TOKENS } from '../src/style-packs/builtin/sets/arc.ts';
import { ARCADE_TOKENS } from '../src/style-packs/builtin/sets/arcade.ts';
import { BLOCK_TOKENS } from '../src/style-packs/builtin/sets/block.ts';
import { comboTrackSet } from '../src/style-packs/builtin/sets/combo-track.ts';
import { VARIANT_MANIFESTS } from '../src/style-packs/builtin/sets/index.ts';
import type {
  FrameNode,
  GroupFrame,
  PolygonFrame,
  RectFrame,
  TextFrame,
} from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { ARC_THEME } from '../src/theme/theme.ts';
import { TIME, find, state, text } from './set-pack-draw.ts';
import { frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

const TRACK = VARIANT_MANIFESTS.find((manifest) => manifest.id === 'builtin:combo.arc-track')!;

/** The track's left edge and width, as the design has them. */
const LEFT = 18;
const WIDTH = 204;
const FULL = 1000;

/** A play at `combo` (highest `best`) on a beatmap whose full combo is 1000, `more` over it. */
function play(
  combo: number,
  best: number,
  values: Record<string, Value> = {},
  more: Partial<PackState> = {},
): PackState {
  return state('normal', {
    ...more,
    values: {
      combo,
      'combo.max': best,
      'beatmap.maxCombo': FULL,
      'count.miss': 0,
      'count.sliderBreak': 0,
      ...values,
    },
  });
}

const draw = (at: PackState, time?: number): FrameNode[] => frameIn(TRACK, at, ARC_THEME, time);
const fillOf = (nodes: FrameNode[]): RectFrame => find<RectFrame>(nodes, 'fill')!;
const notchOf = (nodes: FrameNode[]): PolygonFrame | undefined =>
  find<PolygonFrame>(nodes, 'notch');

const ACCENT = colourOfHex(ARC_THEME.accent);
const TEXT = colourOfHex(ARC_THEME.colours.text);
const MUTED = colourOfHex(ARC_THEME.colours.muted);
const MISS = colourOfHex(ARC_THEME.colours.judgement.miss);

/** A break at `TIME`: the combo was `lost` and is 0 now, the highest combo stays. */
function broken(lost: number, values: Record<string, Value>): PackState {
  return play(0, lost, values, {
    events: { 'combo.break': [{ time: TIME, data: { lost } }] },
  });
}

describe('the Arc combo track', () => {
  it('fills the share of the full combo, with the notch at its end and FC while nothing broke', () => {
    const steady = draw(play(412, 412));
    expect(text(steady, 'value')).toBe('412');
    expect(fillOf(steady)).toMatchObject({ x: LEFT, width: (412 / FULL) * WIDTH, fill: ACCENT });
    // The notch is where the fill ends and bright: the combo is the highest so far.
    expect(notchOf(steady)!.x).toBeCloseTo(LEFT + (412 / FULL) * WIDTH, 5);
    expect(notchOf(steady)!.fill).toEqual(TEXT);
    expect(text(steady, 'fc')).toBe('FC');
    expect(find<RectFrame>(steady, 'cap')!.fill).toEqual(ACCENT);
    // A combo past the full combo (a value of the wrong beatmap) does not overflow the track.
    expect(fillOf(draw(play(1200, 1200))).width).toBe(WIDTH);
  });

  it('flashes the number and the fill in the miss colour after a miss, back to their own in 600 ms', () => {
    const at = broken(412, { 'count.miss': 1 });
    // Just before the break the combo was 412 and nothing had broken.
    const before = draw(play(412, 412), TIME - 1);
    expect(text(before, 'fc')).toBe('FC');
    const colours = [0, 100, 600].map((after) => {
      const nodes = draw(at, TIME + after);
      return {
        number: find<TextFrame>(nodes, 'value')!.colour,
        fill: fillOf(nodes).fill,
      };
    });
    expect(colours[0]).toEqual({ number: MISS, fill: MISS });
    // On its way back: neither the miss colour nor its own.
    expect(colours[1]!.number).not.toEqual(MISS);
    expect(colours[1]!.number).not.toEqual(TEXT);
    expect(colours[1]!.fill).not.toEqual(MISS);
    expect(colours[1]!.fill).not.toEqual(ACCENT);
    expect(colours[2]).toEqual({ number: TEXT, fill: ACCENT });
    const after = draw(at, TIME + 600);
    // The fill is back to 0, FC is gone, the cap is muted and the notch stays where the best was.
    expect(fillOf(after).width).toBe(0);
    expect(find(after, 'fc')).toBeUndefined();
    expect(find<RectFrame>(after, 'cap')!.fill).toEqual({ ...MUTED, a: 0.5 });
    expect(notchOf(after)!.x).toBeCloseTo(LEFT + (412 / FULL) * WIDTH, 5);
    expect(notchOf(after)!.fill).toEqual(MUTED);
  });

  it('treats a slider break as a miss: FC goes even with no miss', () => {
    const at = broken(300, { 'count.miss': 0, 'count.sliderBreak': 1 });
    const nodes = draw(at, TIME + 600);
    expect(find(nodes, 'fc')).toBeUndefined();
    expect(find<RectFrame>(nodes, 'cap')!.fill).toEqual({ ...MUTED, a: 0.5 });
    expect(find<TextFrame>(draw(at, TIME), 'value')!.colour).toEqual(MISS);
    // A combo that glides down to 0 over the break: the fill follows it.
    const gliding = draw(
      play(
        0,
        300,
        { 'count.sliderBreak': 1 },
        { tracks: { combo: { initial: 300, times: [TIME], values: [0] } } },
      ),
      TIME + 35,
    );
    expect(fillOf(gliding).width).toBeGreaterThan(0);
    expect(fillOf(gliding).width).toBeLessThan((300 / FULL) * WIDTH);
  });

  it('moves the notch with the fill again once the combo is past the best before the break', () => {
    const rising = draw(play(250, 412, { 'count.miss': 1 }));
    expect(notchOf(rising)!.x).toBeCloseTo(LEFT + (412 / FULL) * WIDTH, 5);
    expect(notchOf(rising)!.fill).toEqual(MUTED);
    const past = draw(play(450, 450, { 'count.miss': 1 }));
    expect(notchOf(past)!.x).toBeCloseTo(fillOf(past).x + fillOf(past).width, 5);
    expect(notchOf(past)!.fill).toEqual(TEXT);
    expect(find(past, 'fc')).toBeUndefined();
  });

  it('draws only the number without the full combo, and no notch before the first combo', () => {
    for (const full of [null, 0]) {
      const nodes = draw(play(412, 412, { 'beatmap.maxCombo': full }));
      expect(text(nodes, 'value'), String(full)).toBe('412');
      for (const id of ['track', 'fill', 'cap', 'notch', 'fc']) {
        expect(find(nodes, id), `${full} ${id}`).toBeUndefined();
      }
    }
    const start = draw(play(0, 0));
    expect(find(start, 'track')).toBeDefined();
    expect(notchOf(start)).toBeUndefined();
  });

  it('leaves out the notch or the FC tag with its option off, and nothing else', () => {
    const all = draw(play(412, 412));
    const noNotch = draw(play(412, 412, {}, { params: { notch: false } }));
    const noTag = draw(play(412, 412, {}, { params: { fcTag: false } }));
    expect(notchOf(noNotch)).toBeUndefined();
    expect(find(noNotch, 'fc')).toBeDefined();
    expect(find(noTag, 'fc')).toBeUndefined();
    expect(notchOf(noTag)).toBeDefined();
    const without = (nodes: readonly FrameNode[], id: string): FrameNode[] =>
      nodes.flatMap<FrameNode>((node) =>
        node.id === id
          ? []
          : node.type === 'group'
            ? [{ ...node, children: without(node.children, id) }]
            : [node],
      );
    expect(noNotch).toEqual(without(all, 'notch'));
    expect(noTag).toEqual(without(all, 'fc'));
  });

  it('flashes as the set’s own combo does when another set draws it: the plate, or a burst', () => {
    const shape = ARC_TOKENS.variants!.comboTrack!.shape;
    const at = broken(412, { 'count.miss': 1 });
    // A set whose break flashes the plate: the plate goes red and the number stays as it is.
    const plated = comboTrackSet(BLOCK_TOKENS, shape);
    const surface = find<PolygonFrame>(frameIn(plated, play(412, 412), ARC_THEME), 'plate')!.fill;
    const plateAt = (after: number): unknown =>
      find<PolygonFrame>(frameIn(plated, at, ARC_THEME, TIME + after), 'plate')!.fill;
    expect(plateAt(0)).toEqual(MISS);
    expect(plateAt(600)).toEqual(surface);
    expect(find<TextFrame>(frameIn(plated, at, ARC_THEME, TIME), 'value')!.colour).not.toEqual(
      MISS,
    );
    expect(fillOf(frameIn(plated, at, ARC_THEME, TIME)).fill).toEqual(MISS);
    // A set whose break bursts: the numbers shake and the red frame grows out and fades.
    const bursting = comboTrackSet(ARCADE_TOKENS, shape);
    const early = frameIn(bursting, at, ARC_THEME, TIME + 60);
    expect(find<GroupFrame>(early, 'shake')!.x).not.toBe(0);
    expect(find<RectFrame>(early, 'burst')!.opacity).toBeGreaterThan(0);
    expect(find<TextFrame>(early, 'value')!.colour).not.toEqual(TEXT);
    const settled = frameIn(bursting, at, ARC_THEME, TIME + 600);
    expect(find<GroupFrame>(settled, 'shake')!.x).toBe(0);
    // Arc's own break flashes the number, with neither.
    const arc = draw(at, TIME + 60);
    expect(find(arc, 'shake')).toBeUndefined();
    expect(find(arc, 'burst')).toBeUndefined();
  });
});
