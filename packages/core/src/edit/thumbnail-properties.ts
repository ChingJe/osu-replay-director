/**
 * What a person can change about the thumbnail's style, as data (see `clip-properties.ts`, whose
 * catalogue of the settings of a clip this goes with): found in the schemas of the thumbnail styles,
 * so a new style or option is covered without touching this module.
 */

import { defaultOptions } from '../styles/option-schema.ts';
import type { OptionValue } from '../styles/option-schema.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import type { ThumbnailDesign } from '../thumbnail/design.ts';
import { optionSamples } from './clip-properties.ts';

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
      edit: (design, value, registry) => ({
        ...design,
        styleId: value as string,
        options: defaultOptions(registry.get(value as string)!.options),
      }),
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
        options: { ...design.options, [key]: value as OptionValue },
      }),
    })),
  ];
}
