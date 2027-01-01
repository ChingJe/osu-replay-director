/**
 * What the tests of the cards in the new looks share: the made-up sample play with and without
 * the osu! API, as Auto and with parts of its data missing, and the frame of a card pack at a
 * moment of its own time.
 */
import type { CardState } from '../src/style-folders/card-states.ts';
import { cardValues } from '../src/style-folders/look-request.ts';
import type { SceneData } from '../src/scenes/scene-data.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { CARD_LOOKS } from '../src/style-packs/builtin/cards/tokens.ts';
import type { CardTokens } from '../src/style-packs/builtin/cards/token-types.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import type { ModIconLookup } from '../src/style-packs/run/mod-icon-items.ts';
import { themeColour, themeValues } from '../src/style-packs/run/theme-values.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { lookOfPack } from '../../../test-support/look-of-pack.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

interface CheckedLook {
  readonly tokens: CardTokens;
  readonly theme: Readonly<ComponentTheme>;
}

/** The looks that are checked: all of `CARD_LOOKS`, each with the theme it is made for. */
export const CHECKED_LOOKS: readonly CheckedLook[] = CARD_LOOKS.map((tokens) => ({
  tokens,
  theme: tokens.theme,
}));

/** The look a card's id is of, in either shape (`builtin:results.arc-vertical` is of `arc`). */
export function lookOfCard(id: string): CheckedLook {
  return CHECKED_LOOKS.find((look) => look.tokens.id === lookOfPack(id))!;
}

/** The horizontal cards of one play. */
export const HORIZONTAL_CARDS = CARD_MANIFESTS.filter(
  ({ orientation, plays }) => orientation === undefined && plays === undefined,
);

// The sample plays are data the command that draws a folder of styles uses as well: they live in the
// package, and the tests import them from here.
export {
  AUTO,
  AUTO_ON_WEBSITE,
  OFFLINE,
  ONLINE,
  UNKNOWN_PLAYER,
  withoutOnline,
} from '../src/style-folders/card-states.ts';

/**
 * The frame of a card pack at `time` ms of its own time, for a play and a theme, with the texts
 * measured by `measurer` (the fixed-width one of the fixtures when left out); `shown` are values of
 * the clip (`scene.finalTag`). A card of two plays has the one play on both sides, unless the state
 * names a second.
 */
export function cardFrame(
  manifest: StylePackManifest,
  given: SceneData | Pick<CardState, 'data' | 'second'>,
  options: Record<string, boolean | string>,
  time: number,
  theme: Readonly<ComponentTheme>,
  measurer?: TextMeasurer,
  icons: ModIconLookup | null = null,
  hiddenMods: readonly string[] = [],
  shown: Readonly<Record<string, Value>> = {},
): FrameNode[] {
  const plays = 'data' in given ? given : { data: given };
  const values = cardValues(
    manifest.plays === undefined ? { data: plays.data } : { second: plays.data, ...plays },
    icons,
    hiddenMods,
  );
  values.set('scene.time', time);
  values.set('scene.length', manifest.scene!.natural);
  const params: Record<string, Value> = {};
  for (const param of manifest.params ?? []) {
    const given = options[param.key] ?? param.default;
    params[param.key] = param.kind === 'colour' ? themeColour(theme.accent) : (given as Value);
  }
  return frameOf(manifest, {
    values: { ...Object.fromEntries(values), ...shown },
    params,
    theme: Object.fromEntries(themeValues(theme)),
    time,
    box: manifest.box,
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
