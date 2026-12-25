import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { cardFrame, lookOfCard, placed } from './card-fixtures.ts';
import { statesOf, timeOf } from './card-pack-states.ts';

const ID = 'builtin:results.arc-vertical';
const manifest = CARD_MANIFESTS.find(({ id }) => id === ID)!;
const { theme } = lookOfCard(ID);
const STATES = statesOf(manifest);

const framesOf = (own: ComponentTheme = theme): FrameNode[][] =>
  STATES.map((state) =>
    cardFrame(
      manifest,
      state.data,
      state.options,
      timeOf(state, manifest),
      own,
      fontMeasurer(own.fonts),
      null,
      [],
      { 'scene.finalTag': true },
    ),
  );

const nodesOf = (frames: readonly FrameNode[][]) =>
  frames.flatMap((frame) => placed(frame).map(({ node }) => node));
/** The edges the texts have, by the id of the text; `none` for a text without. */
const edgesOf = (frames: readonly FrameNode[][]) => {
  const found = new Map<string, Set<string>>();
  for (const node of nodesOf(frames)) {
    if (node.type !== 'text') continue;
    const { outline } = node;
    const edge = outline === undefined ? 'none' : `${outline.width} ${outline.colour.r}`;
    found.set(node.id!, (found.get(node.id!) ?? new Set()).add(edge));
  }
  return found;
};

describe('the dark edge of the vertical results of Arc', () => {
  it('is round the words on the picture, thinner round small ones, and round no other', () => {
    const edged: string[] = [];
    for (const [id, edges] of edgesOf(framesOf())) {
      if (edges.has('none')) expect([id, ...edges]).toEqual([id, 'none']);
      else edged.push(`${id}: ${[...edges].join()}`);
    }
    expect(edged.sort()).toEqual([
      'credit: 2 0',
      'place-label: 2 0',
      'place: 4 0',
      'player-auto: 2 0',
      'player-name: 2 0',
      'player-played: 2 0',
      'player-rank: 2 0',
      'title: 3 0',
      'version: 2 0',
    ]);
    const plain = [...edgesOf(framesOf()).keys()];
    for (const id of ['grade-letter', 'pp', 'accuracy', 'failed', 'final-tag-text'])
      expect(plain).toContain(id);
  });

  it('is gone at a Text outline of 0, with every text where it was', () => {
    const off = framesOf({ ...theme, text: { ...theme.text, outline: 0 } });
    expect(new Set([...edgesOf(off).values()].flatMap((edges) => [...edges]))).toEqual(
      new Set(['none']),
    );
    expect(nodesOf(off).filter(({ id }) => /^globe-.*-edge$/u.test(id ?? ''))).toEqual([]);
    const bare = (frames: readonly FrameNode[][]) =>
      nodesOf(frames).flatMap((node) => {
        if (node.type !== 'text') return [];
        const { outline: _, ...rest } = node;
        return [rest];
      });
    expect(bare(framesOf())).toEqual(bare(off));
  });

  it('is light round dark words', () => {
    const { colours } = theme;
    const dark = { ...theme, colours: { ...colours, text: '#101418', muted: '#303438' } };
    const edges = edgesOf(framesOf(dark));
    for (const id of ['title', 'version', 'player-name', 'place-label', 'credit'])
      expect(
        [...edges.get(id)!].map((edge) => edge.split(' ')[1]),
        id,
      ).toEqual(['255']);
  });

  it('is round the globe as round the words, light for dark ones', () => {
    const { colours } = theme;
    const dark = { ...theme, colours: { ...colours, text: '#101418' } };
    const strokesOf = (own?: typeof theme) => {
      const strokes = nodesOf(framesOf(own)).flatMap((node) =>
        node.type === 'ellipse' && /^globe-.*-edge$/u.test(node.id ?? '')
          ? [`${node.id} ${node.stroke?.colour.r}`]
          : [],
      );
      return [...new Set(strokes)].sort();
    };
    expect(strokesOf()).toEqual(['globe-dot-edge 0', 'globe-ring-edge 0']);
    expect(strokesOf(dark)).toEqual(['globe-dot-edge 255', 'globe-ring-edge 255']);
  });
});
