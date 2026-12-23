import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { builtinAsLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import { builtinLayoutPresetById } from '../src/layout-presets/builtin-layout-presets.ts';
import { readLayoutPresetJson } from '../src/layout-presets/read-layout-preset.ts';
import { lookFolderToPreset, presetToLookFolder } from '../src/style-folders/layout-convert.ts';
import { readLayoutFile } from '../src/style-folders/layout-file.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { cardClipsOf } from '../src/edit/card-look.ts';
import { resolveOptions } from '../src/styles/option-schema.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { cardFrame, lookOfCard, placed } from './card-fixtures.ts';
import { ok } from './edit-ops-fixtures.ts';
import { scene, timeline as timelineOf, videoTrack } from './edit-fixtures.ts';
import { statesOf, timeOf } from './card-pack-states.ts';

const ID = 'builtin:results.arc-vertical';
const manifest = CARD_MANIFESTS.find(({ id }) => id === ID)!;
const { theme } = lookOfCard(ID);
const STATES = statesOf(manifest);

const framesOf = (edge: boolean | undefined, own: ComponentTheme = theme): FrameNode[][] =>
  STATES.map((state) =>
    cardFrame(
      manifest,
      state.data,
      { ...state.options, ...(edge === undefined ? {} : { edge }) },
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

describe('the Dark edge of the vertical results of Arc', () => {
  it('is on unless it is turned off, and an option of no other results', () => {
    const edge = (id: string) =>
      CARD_MANIFESTS.find((card) => card.id === id)!.params!.find(({ key }) => key === 'edge');
    expect(edge(ID)).toMatchObject({ kind: 'boolean', label: 'Dark edge', default: true });
    expect(framesOf(undefined)).toEqual(framesOf(true));
    const others = CARD_MANIFESTS.filter(({ id }) => id !== ID);
    expect(others.filter(({ id }) => edge(id) !== undefined)).toEqual([]);
  });

  it('is round the words on the picture, thinner round small ones, and round no other', () => {
    const edged: string[] = [];
    for (const [id, edges] of edgesOf(framesOf(true))) {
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
    const plain = [...edgesOf(framesOf(true)).keys()];
    for (const id of ['grade-letter', 'pp', 'accuracy', 'failed', 'final-tag-text'])
      expect(plain).toContain(id);
  });

  it('is gone when it is off, with every text where it was', () => {
    const off = framesOf(false);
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
    expect(bare(framesOf(true))).toEqual(bare(off));
  });

  it('is light round dark words', () => {
    const { colours } = theme;
    const dark = { ...theme, colours: { ...colours, text: '#101418', muted: '#303438' } };
    const edges = edgesOf(framesOf(true, dark));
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
      const strokes = nodesOf(framesOf(true, own)).flatMap((node) =>
        node.type === 'ellipse' && /^globe-.*-edge$/u.test(node.id ?? '')
          ? [`${node.id} ${node.stroke?.colour.r}`]
          : [],
      );
      return [...new Set(strokes)].sort();
    };
    expect(strokesOf()).toEqual(['globe-dot-edge 0', 'globe-ring-edge 0']);
    expect(strokesOf(dark)).toEqual(['globe-dot-edge 255', 'globe-ring-edge 255']);
  });

  it('stays off in a layout preset and in a look folder', () => {
    const preset = builtinAsLayoutPreset(builtinLayoutPresetById('builtin:arc-vertical')!);
    const [results] = preset.parts.scenes!.results;
    expect(results!.options.edge).toBe(true);
    results!.options = { ...results!.options, edge: false };
    const read = readLayoutPresetJson(JSON.stringify(preset));
    if ('error' in read) throw new Error(read.error);
    expect(read.layoutPreset.parts.scenes!.results[0]!.options.edge).toBe(false);
    const { layout, unheld } = presetToLookFolder(preset);
    expect(unheld).toEqual([]);
    const file = readLayoutFile(JSON.parse(JSON.stringify(layout)));
    const again = lookFolderToPreset(
      { layout: file.layout!, styles: new Map() },
      { appVersion: 'test', createdAt: '2026-01-01T00:00:00.000Z' },
    );
    expect(again.parts.scenes!.results[0]!.options.edge).toBe(false);
  });

  it('is of the one card it is turned off on', () => {
    const start = timelineOf({
      video: [
        videoTrack('cards', [
          scene('r1', 0, 3000, { scene: 'results' }),
          scene('r2', 4000, 3000, { scene: 'results' }),
        ]),
      ],
    });
    const cards = (timeline: typeof start) => cardClipsOf(timeline);
    for (const card of cards(start)) Object.assign(card, { styleId: ID, options: {} });
    const [one, two] = cards(start);
    const { timeline } = ok(start, {
      op: 'setLook',
      clips: [one!.id],
      option: { key: 'edge', value: false },
    });
    const edge = (card: typeof one) =>
      resolveOptions(BUILTIN_STYLES.get(ID)!.options, card!.options).values.edge;
    expect(cards(timeline).map(edge)).toEqual([false, true]);
    expect(cards(timeline)[1]).toEqual(two);
  });
});
