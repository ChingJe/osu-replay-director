/**
 * The player card of a look on paper is printed on paper whether or not the website gave the
 * player: the offline card has the paper frame round its banner, the second ink beside the
 * picture, the panel and the texts, and the colours of the card with data, not the plain look's
 * black frame, accent bar and grey banner.
 */
import { describe, expect, it } from 'vitest';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { CARD_LOOKS } from '../src/style-packs/builtin/cards/tokens.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import {
  AUTO_ON_WEBSITE,
  OFFLINE,
  ONLINE,
  UNKNOWN_PLAYER,
  byId,
  cardFrame,
} from './card-fixtures.ts';

const RISO = CARD_LOOKS.find((look) => look.id === 'riso')!;
const PAPER = RISO.paper.kind === 'paper' ? RISO.paper : expect.unreachable();
const PACK = CARD_MANIFESTS.find((manifest) => manifest.id === 'builtin:playerCard.riso')!;

function settled(data: SceneData): FrameNode[] {
  return cardFrame(PACK, data, {}, PACK.scene!.settle!, RISO.theme);
}

function node(frame: FrameNode[], id: string): FrameNode {
  const found = byId(frame, id);
  expect(found, id).toBeDefined();
  return found!.node;
}

const fillOf = (frame: FrameNode[], id: string): unknown => {
  const found = node(frame, id);
  return 'fill' in found ? found.fill : undefined;
};

describe('the offline player card of a look on paper', () => {
  const online = settled(ONLINE);

  it.each([
    ['no API', OFFLINE],
    ['Auto', AUTO_ON_WEBSITE],
    ['an unknown player', UNKNOWN_PLAYER],
  ] as const)('is printed on paper like the card with data (%s)', (_name, data) => {
    const offline = settled(data);
    // The paper round the banner and the second ink slipped beside it.
    expect(fillOf(offline, 'banner-offline-frame-ink')).toEqual(fillOf(online, 'banner-frame-ink'));
    expect(fillOf(offline, 'banner-offline-frame-paper')).toEqual(
      fillOf(online, 'banner-frame-paper'),
    );
    // The banner's tint is the paper's, and the picture has its second ink and paper frame.
    expect(fillOf(offline, 'banner-offline-tint')).toEqual(fillOf(online, 'banner-tint'));
    expect(fillOf(offline, 'avatar-offline-ink')).toEqual(fillOf(online, 'avatar-ink'));
    expect(fillOf(offline, 'avatar-offline-frame')).toEqual(fillOf(online, 'avatar-frame'));
    // The plain look's accent bar under the picture is not drawn.
    expect(byId(offline, 'avatar-offline-bar')).toBeUndefined();
    // The panel has its second ink.
    expect(fillOf(offline, 'panel-offline-shadow-ink')).toEqual(fillOf(online, 'panel-shadow-ink'));
  });

  it('writes its texts on the picture in the picture inks with the second ink beside them', () => {
    const offline = settled(OFFLINE);
    const name = node(offline, 'off-name') as TextFrame;
    const onlineName = node(online, 'name') as TextFrame;
    expect(name.colour).toEqual(onlineName.colour);
    expect(name.shadow).toEqual(onlineName.shadow);
    for (const [id, like] of [
      ['off-played-label', 'country-name'],
      ['off-played-at', 'country-rank'],
      ['client', 'country-name'],
    ] as const) {
      const text = node(offline, id) as TextFrame;
      const model = node(online, like) as TextFrame;
      expect(text.colour, id).toEqual(model.colour);
      expect(text.shadow, id).toEqual(model.shadow);
    }
    expect(name.shadow?.colour).toEqual(colourOfHex(PAPER.secondInk));
    // The beatmap's version in the slim panel is in the second ink, not the accent.
    expect((node(offline, 'np-version') as TextFrame).colour).toEqual(colourOfHex(PAPER.secondInk));
  });
});

describe('the panel under the banner of the player card of a look on paper', () => {
  const gapOf = (frame: FrameNode[], banner: string, shadow: string): number => {
    const above = byId(frame, banner)!;
    const panel = byId(frame, shadow)!;
    // The shadow stands `off` px right and down of the panel.
    return panel.y - PAPER.player.panelShadow.off - (above.y + above.node.height);
  };

  it('stands the panel gap below the banner, with and without website data', () => {
    expect(RISO.panel.gap).toBeGreaterThan(0);
    expect(gapOf(settled(ONLINE), 'banner', 'panel-shadow')).toBe(RISO.panel.gap);
    expect(gapOf(settled(OFFLINE), 'banner-offline', 'panel-offline-shadow')).toBe(RISO.panel.gap);
  });
});
