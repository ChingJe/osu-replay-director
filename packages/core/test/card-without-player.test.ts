/**
 * The cards follow the data that is there: the player's parts (the cover and panel of the player
 * card, the line of the results card) follow whether the website gave the player, and the
 * beatmap's ranked status follows whether it has the beatmap, whatever the player and the
 * leaderboard are. Auto and a replay whose player the website does not have draw the title bar
 * with the beatmap's status, in every look.
 */
import { describe, expect, it } from 'vitest';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import {
  AUTO,
  AUTO_ON_WEBSITE,
  CHECKED_LOOKS,
  OFFLINE,
  ONLINE,
  UNKNOWN_PLAYER,
  byId,
  cardFrame,
} from './card-fixtures.ts';

/** The pack of a kind of card in a look. */
function pack(kind: string, look: string): StylePackManifest {
  return CARD_MANIFESTS.find((manifest) => manifest.id === `builtin:${kind}.${look}`)!;
}

/** The card settled, in its look's theme. */
function settled(kind: string, look: (typeof CHECKED_LOOKS)[number], data: SceneData): FrameNode[] {
  const manifest = pack(kind, look.tokens.id);
  return cardFrame(manifest, data, {}, manifest.scene!.settle!, look.theme);
}

const textOf = (frame: FrameNode[], id: string): string | undefined => {
  const node = byId(frame, id)?.node;
  return node?.type === 'text' ? node.text : undefined;
};

describe.each(CHECKED_LOOKS)('the cards in the $tokens.id look', (look) => {
  it('draws the title bar for Auto and for an unknown player, the website’s cover for a known one', () => {
    for (const [name, data] of [
      ['Auto', AUTO_ON_WEBSITE],
      ['an unknown player', UNKNOWN_PLAYER],
      ['no API', OFFLINE],
    ] as const) {
      const frame = settled('playerCard', look, data);
      expect(byId(frame, 'banner-offline'), name).toBeDefined();
      expect(byId(frame, 'banner'), name).toBeUndefined();
      expect(byId(frame, 'panel-clip'), name).toBeUndefined();
    }
    const known = settled('playerCard', look, ONLINE);
    expect(byId(known, 'banner')).toBeDefined();
    expect(byId(known, 'banner-offline')).toBeUndefined();
  });

  it('draws the ranked status whenever the website has the beatmap, and only then', () => {
    for (const [name, data, drawn] of [
      ['Auto on a ranked beatmap', AUTO_ON_WEBSITE, true],
      ['an unknown player on a ranked beatmap', UNKNOWN_PLAYER, true],
      ['a known player', ONLINE, true],
      ['no API', OFFLINE, false],
      ['Auto without the website', AUTO, false],
      // The player is known but the beatmap is not on the website: nothing of it stands alone.
      [
        'a known player, no beatmap page',
        { ...ONLINE, beatmap: { ...ONLINE.beatmap, online: null } },
        false,
      ],
    ] as const) {
      const frame = settled('beatmapCard', look, data);
      for (const id of ['ranked-text', 'ranked-top', 'ranked-bottom']) {
        expect(byId(frame, id) !== undefined, `${name}: ${id}`).toBe(drawn);
      }
    }
    expect(textOf(settled('beatmapCard', look, AUTO_ON_WEBSITE), 'ranked-text')).toMatch(
      /^ranked \d{4}-\d{2}-\d{2}$/i,
    );
  });

  it('writes the date played for an unknown player, the player’s line for a known one, neither for Auto', () => {
    const unknown = settled('results', look, UNKNOWN_PLAYER);
    expect(textOf(unknown, 'player-played')).toMatch(/^played \d{4}-\d{2}-\d{2}$/);
    expect(byId(unknown, 'player-line')).toBeUndefined();
    const known = settled('results', look, ONLINE);
    expect(textOf(known, 'player-line')).toMatch(/^#[\d,]+ · [\d,]+pp$/);
    expect(byId(known, 'player-played')).toBeUndefined();
    const auto = settled('results', look, AUTO_ON_WEBSITE);
    expect(byId(auto, 'player-line')).toBeUndefined();
    expect(byId(auto, 'player-played')).toBeUndefined();
    // The best scores are the player's: an unknown player has none to show.
    expect(byId(unknown, 'best-scores')).toBeUndefined();
  });
});
