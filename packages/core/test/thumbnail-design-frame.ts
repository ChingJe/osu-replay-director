/**
 * The frame a stored thumbnail design draws, from what the file stores: its style, its options
 * (the accent as a role of the design's own theme or a colour), its theme and the values typed
 * for it, the way the application resolves them to a style's parameters and the theme's names.
 * A font the frame names as a role of the theme is turned into the theme's font, so that a frame
 * can be compared with one made when the fonts were fixed by the style.
 */
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type { FrameNode } from '../src/style-packs/run/frame-types.ts';
import { themeColour, themeValues } from '../src/style-packs/run/theme-values.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import type { ThumbnailDesign } from '../src/thumbnail/design.ts';
import type { ComponentTheme, FontRole } from '../src/theme/theme.ts';
import { FONT_ROLES } from '../src/theme/theme.ts';
import { frameOf } from './style-pack-run-fixtures.ts';
import { thumbnailInputs } from './thumbnail-pack-fixtures.ts';
import type { ThumbnailState } from './thumbnail-states.ts';

/** The value of a colour option: a role of the theme (the surface with its opacity) or a colour. */
function colourOption(text: string, theme: Readonly<ComponentTheme>): Value {
  if (text === 'accent') return themeColour(theme.accent);
  if (text === 'text') return themeColour(theme.colours.text);
  if (text === 'muted') return themeColour(theme.colours.muted);
  if (text === 'surface') return themeColour(theme.colours.surface, theme.colours.surfaceAlpha);
  return colourOfHex(text);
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

/** The frame of `design` in `state`, with the fonts as the theme names them. */
export function designFrame(design: ThumbnailDesign, state: ThumbnailState): FrameNode[] {
  const manifest = BUILTIN_PACKS.find((entry) => entry.manifest.id === design.styleId)!.manifest;
  const params: Record<string, Value> = {};
  for (const param of manifest.params ?? []) {
    const given = design.options[param.key];
    const value = given ?? param.default;
    params[param.key] =
      param.kind === 'colour'
        ? colourOption(String(value), design.theme)
        : param.kind === 'number'
          ? Number(value)
          : (value as Value);
  }
  const frame = frameOf(manifest, {
    values: thumbnailInputs(state.facts, state.images ?? {}, design.fields),
    params,
    theme: Object.fromEntries(themeValues(design.theme)),
  });
  return withThemeFonts(frame, design.theme);
}
