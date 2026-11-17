/**
 * The files a layout's elements name by the hash of their content: the pictures (and later
 * videos) of the elements the user adds, by their `asset` options. Layout presets and export jobs
 * list exactly these files (see `LayoutPreset.assets`, `ExportLook.assets`).
 */

import { ASSET_KEY } from '../asset-refs.ts';
import { IMAGE_TYPES } from '../images/image-info.ts';
import type { AssetType } from '../asset-refs.ts';
import { BUILTIN_STYLES } from '../styles/builtin-styles.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import type { VideoLayout } from './layout.ts';

/**
 * The files the layout's elements name: by asset options of styles `registry` has (`known`,
 * with the kinds of file every option naming it accepts: a file named by several options must
 * suit all of them, whatever the order of the elements), and by option values in the form of a
 * hash under keys no known style has (`possible`: options of a style this version does not
 * have, or added to a style by a newer version; they are dropped when the layout preset is applied,
 * but the file stays packed with it).
 */
export function assetReferences(
  layout: VideoLayout | undefined,
  registry: StyleRegistry,
): { known: Map<string, readonly AssetType[]>; possible: Set<string> } {
  const known = new Map<string, readonly AssetType[]>();
  const possible = new Set<string>();
  for (const element of layout?.elements ?? []) {
    const style = registry.get(element.styleId);
    for (const [key, value] of Object.entries(element.options)) {
      if (typeof value !== 'string' || value === '') continue;
      const spec = style?.options.find((option) => option.key === key);
      if (spec?.kind === 'asset') {
        const before = known.get(value);
        known.set(
          value,
          before === undefined ? spec.types : before.filter((type) => spec.types.includes(type)),
        );
      } else if (spec?.kind === 'image' && spec.library && ASSET_KEY.test(value)) {
        // A picture of the library chosen for a style pack's picture option.
        const before = known.get(value);
        known.set(
          value,
          before === undefined
            ? IMAGE_TYPES
            : before.filter((type) => (IMAGE_TYPES as readonly AssetType[]).includes(type)),
        );
      } else if (spec === undefined && ASSET_KEY.test(value)) {
        possible.add(value);
      }
    }
  }
  return { known, possible };
}

/**
 * The hashes of the files `layout` names (by asset options of styles `registry` has, and by
 * option values in the form of a hash under keys no known style has): the files a layout preset with
 * this layout must pack, and may pack.
 */
export function layoutAssetHashes(
  layout: VideoLayout | undefined,
  registry: StyleRegistry = BUILTIN_STYLES,
): Set<string> {
  const { known, possible } = assetReferences(layout, registry);
  return new Set([...known.keys(), ...possible]);
}

/**
 * The hashes of the files the elements of `layout` name (by asset options of styles `registry`
 * has; a hidden element's too, since a clip of the time line can show it): the layout's files an
 * export job lists, and needs.
 */
export function jobAssetHashes(
  layout: VideoLayout,
  registry: StyleRegistry = BUILTIN_STYLES,
): Set<string> {
  return new Set(assetReferences(layout, registry).known.keys());
}

/**
 * The files the elements of `layout` name, as {@link jobAssetHashes}, each with the kinds of file
 * the options naming it accept: what a job lists a file as when the library no longer has it.
 */
export function jobAssetTypes(
  layout: VideoLayout,
  registry: StyleRegistry = BUILTIN_STYLES,
): Map<string, readonly AssetType[]> {
  return assetReferences(layout, registry).known;
}
