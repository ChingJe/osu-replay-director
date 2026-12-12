/**
 * What the tests of the cards in the new looks share: the made-up sample play with and without
 * the osu! API, as Auto and with parts of its data missing, and the frame of a card pack at a
 * moment of its own time.
 */
import { SAMPLE_SCENE_DATA } from '../src/scenes/sample-scene-data.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { CARD_LOOKS } from '../src/style-packs/builtin/cards/tokens.ts';
import type { CardTokens } from '../src/style-packs/builtin/cards/tokens.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { ModIconLookup } from '../src/style-packs/run/mod-icon-items.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import { themeColour, themeValues } from '../src/style-packs/run/theme-values.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

/** The looks that are checked: all of `CARD_LOOKS`, each with the theme it is made for. */
export const CHECKED_LOOKS: readonly { tokens: CardTokens; theme: Readonly<ComponentTheme> }[] =
  CARD_LOOKS.map((tokens) => ({ tokens, theme: tokens.theme }));

/** The sample play with the osu! API. */
export const ONLINE: SceneData = SAMPLE_SCENE_DATA;

/** The sample play without the osu! API. */
export const OFFLINE: SceneData = {
  ...SAMPLE_SCENE_DATA,
  player: { ...SAMPLE_SCENE_DATA.player, online: null },
  beatmap: { ...SAMPLE_SCENE_DATA.beatmap, online: null },
  online: null,
};

/** Auto's play: no player, no date, no osu! API. */
export const AUTO: SceneData = {
  ...OFFLINE,
  player: { name: 'Auto', playedAt: null, online: null },
  play: { ...OFFLINE.play, auto: true },
};

/**
 * Auto's play on a beatmap the website has: no player, so no online part, but the beatmap's own
 * page (its status and date) is there.
 */
export const AUTO_ON_WEBSITE: SceneData = {
  ...AUTO,
  beatmap: { ...AUTO.beatmap, online: SAMPLE_SCENE_DATA.beatmap.online },
};

/** A replay of a player the website does not have, on a beatmap it does: the same without the name's profile. */
export const UNKNOWN_PLAYER: SceneData = {
  ...SAMPLE_SCENE_DATA,
  player: { ...SAMPLE_SCENE_DATA.player, online: null },
  online: null,
};

/** The sample play with the website's data, a player and a beatmap that have given no more of it. */
export function withoutOnline(parts: {
  readonly badges?: boolean;
  readonly monthlyPlays?: boolean;
  readonly strains?: boolean;
  readonly cover?: boolean;
}): SceneData {
  const user = SAMPLE_SCENE_DATA.player.online!;
  return {
    ...SAMPLE_SCENE_DATA,
    player: {
      ...SAMPLE_SCENE_DATA.player,
      online: {
        ...user,
        ...(parts.badges === true ? { badges: 0, badgeList: [] } : {}),
        ...(parts.monthlyPlays === true ? { monthlyPlayCounts: [] } : {}),
        ...(parts.cover === true ? { coverUrl: null } : {}),
      },
    },
    beatmap: {
      ...SAMPLE_SCENE_DATA.beatmap,
      ...(parts.strains === true ? { strains: null } : {}),
    },
  };
}

/**
 * The frame of a card pack at `time` ms of its own time, for a play and a theme, with the texts
 * measured by `measurer` (the fixed-width one of the fixtures when left out).
 */
export function cardFrame(
  manifest: StylePackManifest,
  data: SceneData,
  options: Record<string, boolean | string>,
  time: number,
  theme: Readonly<ComponentTheme>,
  measurer?: TextMeasurer,
  icons: ModIconLookup | null = null,
): FrameNode[] {
  const values = sceneValues(data, icons);
  values.set('scene.time', time);
  values.set('scene.length', manifest.scene!.natural);
  const params: Record<string, Value> = {};
  for (const param of manifest.params ?? []) {
    const given = options[param.key] ?? param.default;
    params[param.key] = param.kind === 'colour' ? themeColour(theme.accent) : (given as Value);
  }
  return frameOf(manifest, {
    values: Object.fromEntries(values),
    params,
    theme: Object.fromEntries(themeValues(theme)),
    time,
    box: { width: 1920, height: 1080 },
    ...(measurer === undefined ? {} : { measurer }),
  });
}

/** A node and where its parents put it: the box in the frame's pixels. */
export interface Placed {
  readonly node: FrameNode;
  readonly x: number;
  readonly y: number;
}

/** Every node of a frame with its place in the frame, in drawing order. */
export function placed(nodes: readonly FrameNode[], dx = 0, dy = 0): Placed[] {
  return nodes.flatMap((node): Placed[] => {
    const here = { node, x: dx + node.x, y: dy + node.y };
    return [here, ...(node.type === 'group' ? placed(node.children, here.x, here.y) : [])];
  });
}

/** The first node of a frame with the id `id`, with its place. */
export function byId(nodes: readonly FrameNode[], id: string): Placed | undefined {
  return placed(nodes).find((entry) => entry.node.id === id);
}
