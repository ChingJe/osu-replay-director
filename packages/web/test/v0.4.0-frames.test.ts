// The frames of the 0.4.0 samples that depend on something newer than 0.3.0. The snapshots are a
// record of how an old file draws: they are not accepted anew (`vitest -u`) to make a test pass.
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  cardChangesOf,
  projectWithAddedOptions,
  sceneDataForCard,
} from '@ord/core';
import type { ComponentTheme } from '@ord/core';
import type { FrameNode } from '../../core/src/style-packs/run/frame-types.ts';
import { cardFrame, ONLINE } from '../../core/test/card-fixtures.ts';
import { outline } from '../../core/test/set-pack-outline.ts';
import { leaderboardRowItems, leaderboardRowMods } from '../src/render/pack/leaderboard-items.ts';
import {
  boardRowsOf,
  cardsOfScene,
  elementNodes,
  elementOfType,
  iconsOf,
  manifestOf,
} from './format-sample-frames.ts';
import { sampleJson } from './format-sample-read.ts';
import type { Json } from './format-sample-read.ts';

/** The sample's project, its looks completed as they are when the application reads it. */
const read = (name: string): Json =>
  projectWithAddedOptions(sampleJson('v0.4.0', name).project, BUILTIN_STYLES) as Json;
const wide = read('project-horizontal.json');
const tall = read('project-vertical.json');

const snapshot = (name: string) => `__snapshots__/v0.4.0/${name}.txt`;

/** The bands round the letters, which `outline` leaves out. */
function bands(nodes: readonly FrameNode[]): string[] {
  return nodes.flatMap((node) => {
    if (node.type === 'group') return bands(node.children);
    if (node.type !== 'text' || node.outline === undefined) return [];
    return [`"${node.text}" ${JSON.stringify(node.outline)}`];
  });
}

const frameText = (nodes: readonly FrameNode[]): string =>
  `${outline(nodes)}## outlines\n${bands(nodes).join('\n')}\n`;

/** The made-up play of the card tests, its best scores on songs with plain invented titles. */
const DATA = {
  ...ONLINE,
  online: {
    ...ONLINE.online!,
    topPlays: ONLINE.online!.topPlays.map((play, index) => ({
      ...play,
      beatmap: { ...play.beatmap!, title: `Made-up Song ${index + 1}` },
    })),
  },
};

function cardNodes(clip: Json, finalTag = false): FrameNode[] {
  const manifest = manifestOf(clip.styleId);
  return cardFrame(
    manifest,
    sceneDataForCard(DATA, cardChangesOf(clip)),
    clip.options as Record<string, boolean | string>,
    manifest.scene!.settle!,
    clip.theme as ComponentTheme,
    undefined,
    iconsOf(clip.skinId),
    clip.hiddenMods,
    { 'scene.finalTag': finalTag },
  );
}

function boardText(clip: Json): string {
  const rows = boardRowsOf(clip);
  const icons = iconsOf(clip.skinId);
  return frameText(
    elementNodes(clip, {
      'leaderboard.rows': leaderboardRowItems(rows, null, 'stable', undefined, icons),
      'leaderboard.rowMods': leaderboardRowMods(rows, icons),
      'leaderboard.order': 'score',
      'leaderboard.liveRank': rows.findIndex((row) => row.live) + 1,
    }),
  );
}

describe('the frames of the 0.4.0 horizontal sample', () => {
  it('outlines the pp counter’s texts', async () => {
    const nodes = elementNodes(elementOfType(wide, 'pp'));
    // The colour of the text's own group and that of the muted letters.
    expect(bands(nodes).join('\n')).toContain('"colour":{"kind":"colour","r":91,"g":35,"b":51');
    expect(bands(nodes).join('\n')).toContain('"r":247,"g":201,"b":72');
    await expect(frameText(nodes)).toMatchFileSnapshot(snapshot('pp-outline'));
  });

  it('casts the shadow of the caption', async () => {
    const text = frameText(elementNodes(elementOfType(wide, 'text')));
    expect(text).toContain('#3d1f5c');
    await expect(text).toMatchFileSnapshot(snapshot('caption-shadow'));
  });

  it.each([
    ['playerCard', 0, false],
    ['beatmapCard', 0, false],
    ['results', 1, true],
  ])('draws the %s card with what it changed', async (scene, index, finalTag) => {
    const text = frameText(cardNodes(cardsOfScene(wide, scene)[index]!, finalTag));
    await expect(text).toMatchFileSnapshot(snapshot(`card-${scene}`));
  });
});

describe('the frames of the 0.4.0 vertical sample', () => {
  it.each(['combo', 'pp', 'playerInfo', 'mapInfo', 'text', 'health'])(
    'draws the %s',
    async (type) => {
      const text = frameText(elementNodes(elementOfType(tall, type)));
      await expect(text).toMatchFileSnapshot(snapshot(`vertical-${type}`));
    },
  );

  it('draws the leaderboard without its rank bar', async () => {
    await expect(boardText(elementOfType(tall, 'leaderboard'))).toMatchFileSnapshot(
      snapshot('vertical-leaderboard'),
    );
  });

  it.each(['beatmapCard', 'results'])('draws the %s card', async (scene) => {
    const text = frameText(cardNodes(cardsOfScene(tall, scene)[0]!));
    await expect(text).toMatchFileSnapshot(snapshot(`vertical-card-${scene}`));
  });
});
