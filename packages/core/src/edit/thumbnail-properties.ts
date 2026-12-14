/**
 * What a person can change about the thumbnail's style, as data (see `clip-properties.ts`, whose
 * catalogue of the settings of a clip this goes with): found in the schemas of the thumbnail styles,
 * so a new style or option is covered without touching this module.
 */

import { withOption } from '../styles/kept-options.ts';
import type { OptionValue } from '../styles/option-schema.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { BUILTIN_THEME_IDS } from '../theme/theme.ts';
import type { BuiltinThemeId } from '../theme/theme.ts';
import {
  THEME_ITEMS,
  themeItemSamples,
  themeItemValue,
  withBuiltinTheme,
  withThemeItem,
} from '../theme/theme-items.ts';
import type { ThumbnailDesign } from '../thumbnail/design.ts';
import { switchThumbnailStyle } from './thumbnail-edit.ts';
import { DEFAULT_PICTURE_FRAME } from '../styles/picture-frame.ts';
import type { FramedPicture } from '../styles/player-overrides.ts';
import { SAMPLE_FILE, optionSamples } from './clip-properties.ts';

/** One thing a person can change about the thumbnail's style, found in the schemas of its styles. */
export interface ThumbnailProperty {
  readonly id: string;
  /** Whether the thumbnail has it now (an option of the style it is drawn in). */
  applies(design: Readonly<ThumbnailDesign>, styles: StyleRegistry): boolean;
  /** Values to set, each different from the design's own. */
  samples(design: Readonly<ThumbnailDesign>, styles: StyleRegistry): unknown[];
  /** The design with `value` set. */
  edit(design: Readonly<ThumbnailDesign>, value: unknown, styles: StyleRegistry): ThumbnailDesign;
}

/** Pictures of the user's to set as the avatar: a file (one the check does not look up) and none. */
const SAMPLE_AVATAR: FramedPicture = {
  asset: { sha256: SAMPLE_FILE, type: 'png', name: 'sample.png' },
  frame: { x: 0.5, y: -0.5, scale: 2 },
};
const NO_AVATAR: FramedPicture = { asset: null, frame: { ...DEFAULT_PICTURE_FRAME } };

/**
 * The properties of the thumbnail's style: whether it is shown, the style itself, and one for each
 * option key some thumbnail style of the registry has. Its layers are edited as a whole (see
 * `PROJECT_EDITS`).
 */
export function thumbnailProperties(styles: StyleRegistry): ThumbnailProperty[] {
  const keys = new Set<string>();
  for (const style of styles.stylesOf('thumbnail')) {
    for (const spec of style.options) keys.add(spec.key);
  }
  const optionSpecOf = (design: Readonly<ThumbnailDesign>, registry: StyleRegistry, key: string) =>
    registry.get(design.styleId)?.options.find((entry) => entry.key === key);
  return [
    {
      id: 'thumbnail:player:avatar',
      applies: () => true,
      samples: (design) =>
        [SAMPLE_AVATAR, NO_AVATAR].filter(
          (value) => JSON.stringify(value) !== JSON.stringify(design.player?.avatar),
        ),
      edit: (design, value) => ({
        ...design,
        player: { ...design.player, avatar: value as FramedPicture },
      }),
    },
    {
      id: 'thumbnail:player:country',
      applies: () => true,
      samples: (design) => ['FI', null].filter((value) => value !== design.player?.country),
      edit: (design, value) => ({
        ...design,
        player: { ...design.player, country: value as string | null },
      }),
    },
    {
      id: 'thumbnail:theme:base',
      applies: () => true,
      samples: (design) => BUILTIN_THEME_IDS.filter((id) => id !== design.theme.baseId),
      edit: (design, value) => ({ ...design, theme: withBuiltinTheme(value as BuiltinThemeId) }),
    },
    ...THEME_ITEMS.map((item): ThumbnailProperty => ({
      id: `thumbnail:theme:${item.id}`,
      applies: () => true,
      samples: (design) => themeItemSamples(item, themeItemValue(design.theme, item)),
      edit: (design, value) => ({ ...design, theme: withThemeItem(design.theme, item, value) }),
    })),
    {
      id: 'thumbnail:styleHidden',
      applies: () => true,
      samples: (design) => [!design.styleHidden],
      edit: (design, value) => ({ ...design, styleHidden: value as boolean }),
    },
    {
      id: 'thumbnail:style',
      applies: () => true,
      samples: (design, registry) =>
        registry
          .stylesOf('thumbnail')
          .map((style) => style.id)
          .filter((id) => id !== design.styleId),
      edit: (design, value, registry) => switchThumbnailStyle(design, value as string, registry),
    },
    ...[...keys].map((key): ThumbnailProperty => ({
      id: `thumbnail:option:${key}`,
      applies: (design, registry) => optionSpecOf(design, registry, key) !== undefined,
      samples: (design, registry) => {
        const spec = optionSpecOf(design, registry, key)!;
        return optionSamples(spec, design.options[key] ?? spec.default);
      },
      edit: (design, value) => ({
        ...design,
        options: withOption(design.options, key, value as OptionValue),
      }),
    })),
  ];
}
