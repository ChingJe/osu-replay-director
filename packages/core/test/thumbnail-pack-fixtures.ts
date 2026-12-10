/**
 * What the tests of the built-in thumbnail styles share: the parameter values of a style (the
 * colour option as the renderer gives it), the facts of a play, the frame a style resolves to for
 * them and the pictures they say there are, and the lookup of a node or its text in a frame.
 */
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { themeValues } from '../src/style-packs/run/theme-values.ts';
import { BUILTIN_THEMES, FONT_ROLES, isBuiltinThemeId } from '../src/theme/theme.ts';
import type { ComponentTheme, FontRole } from '../src/theme/theme.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import type { ModIconLookup } from '../src/style-packs/run/mod-icon-items.ts';
import { thumbnailValues } from '../src/style-packs/run/thumbnail-values.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import type { ThumbnailDesign } from '../src/thumbnail/design.ts';
import { thumbnailData } from '../src/thumbnail/thumbnail-data.ts';
import { defaultOptions } from '../src/styles/option-schema.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

/** The option values of the style `id` with `change`: its defaults, the accent the tests use. */
export function optionsOf(
  id: string,
  change: Record<string, unknown> = {},
): Record<string, string | number | boolean> {
  const all = { ...defaultOptions(BUILTIN_STYLES.get(id)!.options), ...change };
  return { ...all, ...('accent' in all ? { accent: '#7cc4ff' } : {}) } as Record<
    string,
    string | number | boolean
  >;
}

/** The parameter values of the style `id` with `change`. */
function paramsOf(id: string, change: Record<string, unknown> = {}): Record<string, Value> {
  return Object.fromEntries(
    Object.entries(optionsOf(id, change)).map(([key, value]) => [
      key,
      key === 'accent'
        ? colourOfHex('#7cc4ff')!
        : key === 'image' && value === ''
          ? null
          : (value as Value),
    ]),
  );
}

export interface Facts {
  values: Record<string, string>;
  status: {
    rank: number | null;
    topPlay: boolean | null;
    misses: number | null;
    sliderBreaks: number | null;
  };
}

const FACTS: Facts = {
  values: {
    player: 'Someone',
    artist: 'An Artist',
    title: 'A Title',
    diff: 'Hard',
    stars: '5.50',
    mods: 'HDDT',
    acc: '98.50',
    pp: '412',
    combo: '1234',
    rank: '3',
  },
  status: { rank: 1, topPlay: false, misses: 0, sliderBreaks: 0 },
};

/** The values a thumbnail style reads for `facts`, and the pictures `images` says there are. */
export function thumbnailInputs(
  facts: Facts = FACTS,
  images: { avatar?: boolean; background?: boolean } = {},
  fields: ThumbnailDesign['fields'] = {},
  icons: ModIconLookup | null = null,
): Record<string, Value> {
  const values = thumbnailValues(thumbnailData(facts, fields), icons);
  const picture = (source: 'avatar' | 'beatmap'): Value => ({ kind: 'image', source, id: source });
  values.set('player.avatar', images.avatar === true ? picture('avatar') : null);
  values.set('beatmap.background', images.background === true ? picture('beatmap') : null);
  return Object.fromEntries(values);
}

/** The frame tree with every font that is a role of `theme` named by the theme's font. */
export function withThemeFonts(nodes: readonly FrameNode[], theme: ComponentTheme): FrameNode[] {
  return nodes.map((node): FrameNode => {
    if (node.type === 'group') {
      return { ...node, children: withThemeFonts(node.children, theme) };
    }
    if (node.type === 'text' && (FONT_ROLES as readonly string[]).includes(node.font)) {
      return { ...node, font: theme.fonts[node.font as FontRole] };
    }
    return node;
  });
}

/**
 * The theme a thumbnail style is drawn in when a test does not say: the built-in theme of its
 * set, which is the theme of the layout preset that has it; none (no names) for any other style.
 */
export function ownThemeOf(styleId: string): ComponentTheme | undefined {
  const set = styleId.replace(/^builtin:thumbnail\./, '');
  return isBuiltinThemeId(set) ? BUILTIN_THEMES[set] : undefined;
}

/**
 * The frame of `manifest` for `facts` (and the pictures `images` says there are), in `theme`
 * (the style's own set's by default). A font the frame names as a role of the theme is the
 * theme's font, so that a frame reads the same as when the style fixed its fonts.
 */
export function thumbnailFrame(
  manifest: StylePackManifest,
  change: Record<string, unknown> = {},
  facts: Facts = FACTS,
  images: { avatar?: boolean; background?: boolean } = {},
  fields: ThumbnailDesign['fields'] = {},
  measurer?: TextMeasurer,
  icons: ModIconLookup | null = null,
  theme: ComponentTheme | undefined = ownThemeOf(manifest.id),
): FrameNode[] {
  const frame = frameOf(manifest, {
    values: thumbnailInputs(facts, images, fields, icons),
    params: paramsOf(manifest.id, change),
    ...(theme === undefined
      ? {}
      : { theme: Object.fromEntries(themeValues(theme)), fonts: theme.fonts }),
    ...(measurer === undefined ? {} : { measurer }),
  });
  return theme === undefined ? frame : withThemeFonts(frame, theme);
}

/** The node `id` anywhere in `nodes`; undefined when it is not drawn. */
export function find(nodes: readonly FrameNode[], id: string): FrameNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    if ('children' in node) {
      const inside = find(node.children as readonly FrameNode[], id);
      if (inside !== undefined) return inside;
    }
  }
  return undefined;
}

export const textOf = (nodes: readonly FrameNode[], id: string): string | undefined =>
  (find(nodes, id) as TextFrame | undefined)?.text;
