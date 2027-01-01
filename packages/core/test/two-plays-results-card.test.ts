// The results of two plays on one card: what it writes of each play is what the play's own card
// says, and the better of two values, the leader and a play that failed are marked as such.
import { isDeepStrictEqual } from 'node:util';
import { describe, expect, it } from 'vitest';
import { statesOf } from '../src/style-folders/card-states.ts';
import type { CardState } from '../src/style-folders/card-states.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import type { FrameNode, GroupFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { byId, cardFrame, lookOfCard, placed } from './card-fixtures.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';

const PAIRS = CARD_MANIFESTS.filter(({ type, plays }) => type === 'results' && plays === 2);
const SIDES = ['left', 'right'] as const;

/** The weights a look writes the better value of a row in, and the other one. */
const WEIGHTS: Readonly<Record<string, readonly [strong: number, weak: number]>> = {
  arc: [900, 700],
  block: [800, 600],
  hairline: [500, 300],
  arcade: [900, 700],
  riso: [900, 700],
  visor: [700, 500],
  facet: [700, 500],
};

const stateOf = (manifest: StylePackManifest, name: string): CardState =>
  statesOf(manifest).find((state) => state.name === name)!;

function frameOfState(
  manifest: StylePackManifest,
  state: CardState,
  time = manifest.scene!.settle!,
  shown: Readonly<Record<string, boolean>> = {},
): FrameNode[] {
  const { theme } = lookOfCard(manifest.id);
  const measurer = fontMeasurer(theme.fonts);
  return cardFrame(manifest, state, state.options, time, theme, measurer, null, [], shown);
}

const settled = (manifest: StylePackManifest, name: string): FrameNode[] =>
  frameOfState(manifest, stateOf(manifest, name));

function textOf(frame: readonly FrameNode[], id: string): string | undefined {
  const node = byId(frame, id)?.node;
  return node?.type === 'text' ? node.text : undefined;
}

const textsOf = (frame: readonly FrameNode[]): string[] =>
  placed(frame).flatMap(({ node }) => (node.type === 'text' ? [node.text] : []));

describe.each(PAIRS.map((manifest) => [manifest.id, manifest] as const))('%s', (_id, manifest) => {
  const wide = manifest.orientation !== 'vertical';
  const { tokens, theme } = lookOfCard(manifest.id);
  const [strong, weak] = WEIGHTS[tokens.id]!;
  // Hairline has no plates: it writes the leader's figure in the accent. Riso runs the leader's
  // ink from the difference or, over each other, writes it on the leader's figure alone: it marks
  // nobody where there is none.
  const leading = (frame: readonly FrameNode[], side: string): boolean => {
    if (tokens.id === 'riso') {
      if (!wide) {
        return ['figure-lead', 'score-lead'].some((id) =>
          textOf(frame, `${side}-${id}`)?.startsWith('+'),
        );
      }
      const run = byId(frame, `${side}-run`)?.node;
      return run?.type === 'rect' && run.width > 41;
    }
    // Nor has Visor, whose figures stand in brackets.
    if (tokens.id !== 'hairline' && tokens.id !== 'visor')
      return byId(frame, `${side}-figure-plate`) !== undefined;
    const { node } = byId(frame, `${side}-figure`)!;
    return node.type === 'text' && isDeepStrictEqual(node.colour, colourOfHex(theme.accent));
  };
  const rows = wide
    ? ['accuracy', 'combo', 'miss', 'count100', 'count50', 'unstable-rate']
    : ['accuracy', 'combo', 'miss'];

  it('writes of each play what its own card says', () => {
    const single = CARD_MANIFESTS.find(({ id }) => id === manifest.id.replace('-pair', ''))!;
    for (const name of ['two plays, settle', 'failed, settled']) {
      const state = stateOf(manifest, name);
      const frame = frameOfState(manifest, state);
      for (const [side, data] of [
        ['left', state.data],
        ['right', state.second!],
      ] as const) {
        const own = textsOf(frameOfState(single, { ...state, data }));
        for (const row of rows.filter((id) => id !== 'unstable-rate')) {
          expect(own, `${name}, ${side} ${row}`).toContain(textOf(frame, `${side}-${row}`));
        }
        expect(own).toContain(textOf(frame, `${side}-grade-letter`));
        // A card of its own may write the pp with a decimal; a play that failed has none there.
        if (data.play.failed === null) {
          const rounded = own.map((text) => String(Math.round(Number.parseFloat(text))));
          expect(rounded).toContain(textOf(frame, `${side}-figure`));
        }
        expect(textsOf(frame)).toContain(data.player.name);
      }
    }
  });

  it('marks the better of two values, and neither of two that are level', () => {
    const frame = settled(manifest, 'two plays, settle');
    const marked = (side: string, row: string): boolean => {
      const node = byId(frame, `${side}-${row}`)!.node;
      if (node.type !== 'text') throw new Error('not a text');
      if (wide) {
        const line = byId(frame, `${side}-${row}-better`) !== undefined;
        if (line) expect(node.weight).toBe(strong);
        return line;
      }
      return node.weight === strong;
    };
    const better = (row: string) => SIDES.filter((side) => marked(side, row));
    expect(better('accuracy')).toEqual(['right']);
    expect(better('combo')).toEqual(['right']);
    expect(better('miss')).toEqual(['right']);
    if (!wide) return;
    expect(better('count100')).toEqual(['right']);
    expect(better('count50')).toEqual([]);
    expect(better('unstable-rate')).toEqual(['left']);
  });

  it('marks neither of two values that are written alike', () => {
    const frame = settled(manifest, 'close, by score, settled');
    for (const side of SIDES) {
      expect(textOf(frame, `${side}-accuracy`)).toBe('98.74%');
      expect((byId(frame, `${side}-accuracy`)!.node as TextFrame).weight).toBe(strong);
      expect(byId(frame, `${side}-accuracy-better`)).toBeUndefined();
    }
  });

  it.each([
    ['left', 'the first failed, settled'],
    ['right', 'failed, settled'],
  ] as const)('has the other play lead when the one on the %s alone failed', (failed, name) => {
    const frame = settled(manifest, name);
    const others = tokens.id === 'riso' ? [] : SIDES.filter((side) => side !== failed);
    expect(SIDES.filter((side) => leading(frame, side))).toEqual(others);
  });

  it('puts the leader on a plate and writes the difference once', () => {
    const plates = (name: string) => {
      const frame = settled(manifest, name);
      return SIDES.filter((side) => leading(frame, side));
    };
    const count = (name: string, text: RegExp): number =>
      textsOf(settled(manifest, name)).filter((found) => text.test(found)).length;
    expect(plates('two plays, settle')).toEqual(['right']);
    expect(count('two plays, settle', /^\+56(?: pp)?$/iu)).toBe(1);
    expect(plates('by score, settled')).toEqual(['right']);
    expect(count('by score, settled', /^\+84,330$/u)).toBe(1);
    expect(count('by score, settled', /^468pp$/u)).toBe(1);
    expect(plates('close, by score, settled')).toEqual(['right']);
    expect(count('close, by score, settled', /^\+440$/u)).toBe(1);
    expect(plates('level, settled')).toEqual([]);
    expect(count('level, settled', /^Tie$/iu)).toBe(1);
  });

  it('writes the difference of the figures it shows in every frame of the count', () => {
    const counts = [
      ['two plays, settle', 56],
      ['by score, settled', 84_330],
      ['a pp of four digits, settled', 182],
    ] as const;
    for (const [name, last] of counts) {
      const state = stateOf(manifest, name);
      const seen = new Set<number>();
      for (let time = 0; time <= manifest.scene!.settle!; time += 1000 / 60) {
        const frame = frameOfState(manifest, state, time);
        const [left, right] = SIDES.map((side) =>
          Number((textOf(frame, `${side}-figure`) ?? '0').replaceAll(',', '')),
        );
        const gap = Math.abs(left! - right!);
        const written = placed(frame).flatMap(({ node }) =>
          node.type === 'text' && node.opacity > 0 && /^\+|^Tie$/iu.test(node.text)
            ? [Number(node.text.replace(/,| pp/giu, ''))]
            : [],
        );
        expect(written, `${name} at ${time}`).toEqual(gap === 0 ? [] : [gap]);
        seen.add(gap);
        expect(leading(frame, 'left'), `${name} at ${time}`).toBe(false);
      }
      expect(seen.size, name).toBeGreaterThan(20);
      expect(Math.max(...seen), name).toBe(last);
    }
  });

  it('says a tie while the figures of a tie still count', () => {
    const state = stateOf(manifest, 'level, settled');
    for (const time of [750, 900, manifest.scene!.settle!]) {
      const ties = textsOf(frameOfState(manifest, state, time)).filter((text) =>
        /^tie$/iu.test(text),
      );
      expect(ties, String(time)).toHaveLength(1);
    }
  });

  it('says when a play failed, in place of a difference', () => {
    const one = textsOf(settled(manifest, 'failed, settled'));
    expect(one).toContain('Failed 1:24');
    expect(one.filter((text) => /^\+|^Tie$/iu.test(text))).toEqual([]);
    const frame = settled(manifest, 'failed, settled');
    expect(leading(frame, 'left')).toBe(tokens.id !== 'riso');
    expect(byId(frame, 'right-figure')!.node.opacity).toBeCloseTo(0.55);
    expect(byId(frame, 'left-figure')!.node.opacity).toBe(1);
    const both = settled(manifest, 'both failed, settled');
    expect(textsOf(both)).toEqual(expect.arrayContaining(['Failed 0:41', 'Failed 1:24']));
    for (const side of SIDES) expect(leading(both, side)).toBe(false);
    for (const side of SIDES) {
      const { weight, opacity } = byId(both, `${side}-accuracy`)!.node as TextFrame;
      expect([weight, opacity]).toEqual([weak, 1]);
      expect(byId(both, `${side}-accuracy-better`)).toBeUndefined();
    }
  });

  it('draws what a failed play has weaker, once: where it is worse, and where it is level', () => {
    const drawn = (name: string, side: string, row: string): [number, number] => {
      const { weight, opacity } = byId(settled(manifest, name), `${side}-${row}`)!
        .node as TextFrame;
      return [weight, opacity];
    };
    expect(drawn('failed, settled', 'right', 'accuracy')).toEqual([weak, 1]);
    expect(drawn('failed, settled', 'left', 'accuracy')).toEqual([strong, 1]);
    expect(drawn('the first failed, settled', 'left', 'miss')).toEqual([strong, 0.6]);
  });

  it('writes a failed figure in the text colour: it is dimmed once, as a whole', () => {
    // These two write the unit of a figure as they write the figure; the others have a quiet unit.
    const plainUnit = tokens.id === 'arcade' || tokens.id === 'hairline';
    for (const name of ['failed, settled', 'failed, by score, settled']) {
      const frame = settled(manifest, name);
      const ids = plainUnit && !name.includes('score') ? ['figure', 'figure-unit'] : ['figure'];
      for (const id of ids) {
        const node = byId(frame, `right-${id}`)!.node as TextFrame;
        expect(node.colour, `${name}: ${id}`).toEqual(colourOfHex(theme.colours.text));
        expect(node.opacity, `${name}: ${id}`).toBeCloseTo(0.55);
      }
    }
  });

  it('writes a username of fifteen wide letters whole', () => {
    const state = stateOf(manifest, 'two plays, settle');
    const name = 'W'.repeat(15);
    const data = { ...state.data, player: { ...state.data.player, name } };
    expect(textOf(frameOfState(manifest, { ...state, data }), 'left-name')).toBe(name);
  });

  it('says that the clip holds the final result', () => {
    const state = stateOf(manifest, 'two plays, settle');
    const frame = frameOfState(manifest, state, undefined, { 'scene.finalTag': true });
    const { node } = byId(frame, 'final-tag-text')!;
    if (node.type !== 'text') throw new Error('final-tag-text');
    expect(node.text).toMatch(/^final result$/iu);
    expect(node.size * node.shrink).toBeGreaterThanOrEqual(wide ? 24 : 28);
  });

  it('writes both names at the size the longer one fits in', () => {
    const scales = SIDES.map((side) => {
      const row = wide ? '' : 'row-';
      const fit = byId(
        settled(manifest, 'long names and many mods, settled'),
        `${side}-${row}name-fit`,
      )!.node as GroupFrame;
      expect(fit.width * fit.scaleX).toBeLessThanOrEqual(wide ? 404.01 : 570.01);
      return fit.scaleX;
    });
    expect(scales[0]).toBe(scales[1]);
  });

  it('has neither a leader nor a tie without the figures to compare', () => {
    const texts = textsOf(settled(manifest, 'without the pp calculation, settled'));
    expect(texts.filter((text) => text === '—')).toHaveLength(wide ? 4 : 2);
    expect(texts.filter((text) => /^\+|^Tie$|^pp$/iu.test(text))).toEqual([]);
  });

  it('keeps the parts of a tall card in the room a phone leaves', () => {
    if (wide) return;
    for (const state of statesOf(manifest).filter(({ time }) => time === 'settle')) {
      for (const at of placed(frameOfState(manifest, state))) {
        if (at.node.type !== 'text') continue;
        expect(at.y, `${state.name}: ${at.node.text}`).toBeGreaterThan(236);
        expect(at.y, `${state.name}: ${at.node.text}`).toBeLessThan(1516);
      }
    }
  });
});

describe('the ring of Arcade', () => {
  it('keeps the widest difference of scores clear of its notches', () => {
    const manifest = PAIRS.find(({ id }) => id === 'builtin:results.arcade-pair')!;
    const state = stateOf(manifest, 'by score, settled');
    const scored = (data: typeof state.data, score: number) => ({
      ...data,
      play: { ...data.play!, score },
    });
    const frame = frameOfState(manifest, {
      ...state,
      data: scored(state.data, 0),
      second: scored(state.second!, 1_000_000),
    });
    const { node } = byId(frame, 'difference')!;
    expect(node.type === 'text' ? node.text : '').toBe('+1,000,000');
    // The inner edge of the notches is 70 px from the middle; the text keeps 10 px from it.
    expect(node.type === 'text' ? node.textWidth : Infinity).toBeLessThanOrEqual(120);
  });
});
