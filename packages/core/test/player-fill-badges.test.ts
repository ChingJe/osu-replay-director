/** The badges of a filled player: a card writes the number the player has, pictured or not. */
import { describe, expect, it } from 'vitest';
import type { OsuUser } from '../src/api-osu.ts';
import { filledPlayer, foundPlayerWithin } from '../src/scenes/player-fill.ts';
import type { FoundPlayer } from '../src/scenes/player-fill.ts';
import { sceneDataForCard, typedWebsiteValues } from '../src/scenes/player-values.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { checkPlayerOverrides } from '../src/styles/player-overrides.ts';
import { CHECKED_LOOKS, OFFLINE, ONLINE, byId, cardFrame } from './card-fixtures.ts';

/** A profile with `badges` badges, of which the website lists the first 8 at most. */
function user(badges: number): OsuUser {
  return {
    ...ONLINE.player.online!,
    badges,
    badgeList: Array.from({ length: Math.min(8, badges) }, (_, index) => ({
      imageUrl: `https://assets.ppy.sh/profile-badges/invented-${index}.png`,
      description: `Invented ${index}`,
    })),
  };
}

/** The player with `badges` badges as found with `pictured` of their pictures kept. */
function found(badges: number, pictured: number): FoundPlayer {
  return {
    user: user(badges),
    avatar: null,
    cover: null,
    badges: Array.from({ length: pictured }, (_, index) => ({
      picture: {
        sha256: String(index).padStart(64, '0'),
        type: 'png' as const,
        name: `${index}.png`,
      },
      description: `Invented ${index}`,
    })),
  };
}

const followed = (badges: number): SceneData => ({
  ...ONLINE,
  player: { ...ONLINE.player, online: user(badges) },
  pictures: {},
});

const filled = (badges: number, pictured: number): SceneData =>
  sceneDataForCard(OFFLINE, { player: filledPlayer(found(badges, pictured)) });

describe('the badges a fill writes', () => {
  it.each([
    [20, 8, 12],
    [20, 0, 20],
    [20, 20, 4],
    [8, 8, undefined],
    [8, 0, 8],
    [0, 0, undefined],
    [3, 4, undefined],
  ])('of %i badges with %i pictured counts %s more', (badges, pictured, unlisted) => {
    const values = filledPlayer(found(badges, pictured));
    expect(values.badges?.unlisted).toBe(unlisted);
    expect(values.badges === undefined).toBe(badges === 0);
    expect(() => checkPlayerOverrides(values, 'player')).not.toThrow();
  });

  it('counts a badge whose picture a full project has no room for', () => {
    const full = new Set(Array.from({ length: 1000 }, (_, index) => `used ${index}`));
    const within = foundPlayerWithin(found(20, 8), full);
    expect(within.left).toBe(8);
    expect(filledPlayer(within.found).badges).toEqual({ removed: [], added: [], unlisted: 20 });
  });

  it('are something a profile gives, so a card draws its profile layout for them', () => {
    expect(typedWebsiteValues({ badges: { removed: [], added: [], unlisted: 3 } })).toBe(true);
  });
});

describe.each(CHECKED_LOOKS)('the badges of the $tokens.id player card, filled', (look) => {
  const id = `builtin:playerCard.${look.tokens.id}`;
  const manifest = CARD_MANIFESTS.find((each) => each.id === id)!;
  const settled = (data: SceneData): FrameNode[] =>
    cardFrame(manifest, data, {}, manifest.scene!.settle!, look.theme);
  const written = (frame: FrameNode[]): string | undefined => {
    const node = byId(frame, 'badge-count')?.node;
    return node?.type === 'text' ? node.text : undefined;
  };

  it('writes the number it writes when it follows the website', () => {
    for (const [badges, pictured, text] of [
      [20, 8, '20'],
      [20, 0, '20'],
      [8, 8, '8'],
      [0, 0, undefined],
    ] as const) {
      expect(written(settled(filled(badges, pictured))), `${badges}/${pictured}`).toBe(text);
      expect(written(settled(followed(badges))), `${badges} followed`).toBe(text);
    }
  });

  it.each([
    [1, 'badge'],
    [2, 'badges'],
    [11, 'badges'],
  ])('names %i counted as "%s"', (badges, word) => {
    const node = byId(settled(followed(badges)), 'badge-label')?.node;
    expect(node?.type === 'text' ? node.text.toLowerCase() : undefined).toBe(word);
  });

  it('draws the row with no picture kept as when it follows the website', () => {
    const row = byId(settled(filled(20, 0)), 'badges')!.node;
    expect(row).toEqual(byId(settled(followed(20)), 'badges')!.node);
  });
});
