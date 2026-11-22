/**
 * The files a video's styles name by the hash of their content: the pictures (and later videos)
 * of the layout's elements and the files of the scenes' cards, by their `asset` options. Layout
 * presets and export jobs list exactly these files (see `LayoutPreset.assets`,
 * `ExportLook.assets`). Elements and scenes go through one collector, so that a style gets the
 * same treatment wherever it is used.
 */

import { ASSET_KEY } from '../asset-refs.ts';
import type { AssetType } from '../asset-refs.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { BUILTIN_STYLES } from '../style-pack/builtin-styles.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import type { VideoLayout } from './layout.ts';

/** What names files by styles: the layout's elements, the scenes' cards and the thumbnail's style (each optional). */
export interface AssetUsers {
  readonly layout?: Readonly<VideoLayout> | undefined;
  /** Each scene's style and option values (a `SceneChoice`; the layout does not import the scenes). */
  readonly scenes?:
    | Readonly<
        Partial<
          Record<
            SceneKind,
            { readonly styleId: string; readonly options: Readonly<Record<string, unknown>> }
          >
        >
      >
    | undefined;
  /** The thumbnail's style and its option values (a `ThumbnailDesign` has them; the layers' pictures are its own). */
  readonly thumb?:
    { readonly styleId: string; readonly options: Readonly<Record<string, unknown>> } | undefined;
}

/** What a scene keeps of its card: its style and the style's option values. */
export type SceneChoiceOptions = Readonly<{
  styleId: string;
  options: Readonly<Record<string, unknown>>;
}>;

/**
 * `choice` without the file `sha256`: every asset option of its style that names the file is
 * left empty (the option's default). The choice itself when none does.
 */
export function choiceWithoutAsset<T extends SceneChoiceOptions>(
  choice: T,
  sha256: string,
  registry: StyleRegistry = BUILTIN_STYLES,
): T {
  const style = registry.get(choice.styleId);
  const named = Object.entries(choice.options).filter(
    ([key, value]) =>
      value === sha256 && style?.options.some((spec) => spec.key === key && spec.kind === 'asset'),
  );
  if (named.length === 0) return choice;
  return {
    ...choice,
    options: { ...choice.options, ...Object.fromEntries(named.map(([key]) => [key, ''])) },
  };
}

/**
 * The files the layout's elements, the scenes and the thumbnail's style name: by asset options of styles `registry` has (`known`,
 * with the kinds of file every option naming it accepts: a file named by several options must
 * suit all of them, whatever the order of the elements), and by option values in the form of a
 * hash under keys no known style has (`possible`: options of a style this version does not
 * have, or added to a style by a newer version; they are dropped when the layout preset is applied,
 * but the file stays packed with it).
 */
export function assetReferences(
  users: AssetUsers,
  registry: StyleRegistry,
): { known: Map<string, readonly AssetType[]>; possible: Set<string> } {
  const known = new Map<string, readonly AssetType[]>();
  const possible = new Set<string>();
  const collect = (styleId: string, options: Readonly<Record<string, unknown>>): void => {
    const style = registry.get(styleId);
    for (const [key, value] of Object.entries(options)) {
      if (typeof value !== 'string' || value === '') continue;
      const spec = style?.options.find((option) => option.key === key);
      if (spec?.kind === 'asset') {
        const before = known.get(value);
        known.set(
          value,
          before === undefined ? spec.types : before.filter((type) => spec.types.includes(type)),
        );
      } else if (spec === undefined && ASSET_KEY.test(value)) {
        possible.add(value);
      }
    }
  };
  for (const element of users.layout?.elements ?? []) collect(element.styleId, element.options);
  for (const scene of Object.values(users.scenes ?? {})) collect(scene.styleId, scene.options);
  if (users.thumb !== undefined) collect(users.thumb.styleId, users.thumb.options);
  return { known, possible };
}

/**
 * The hashes of the files `users` name (by asset options of styles `registry` has, and by
 * option values in the form of a hash under keys no known style has): the files a layout preset
 * with these parts must pack, and may pack.
 */
export function layoutAssetHashes(
  users: AssetUsers,
  registry: StyleRegistry = BUILTIN_STYLES,
): Set<string> {
  const { known, possible } = assetReferences(users, registry);
  return new Set([...known.keys(), ...possible]);
}

/**
 * The hashes of the files the elements and scenes of `users` name (by asset options of styles
 * `registry` has; a hidden element's too, since a clip of the time line can show it): the files
 * an export job lists, and needs.
 */
export function jobAssetHashes(
  users: AssetUsers,
  registry: StyleRegistry = BUILTIN_STYLES,
): Set<string> {
  return new Set(assetReferences(users, registry).known.keys());
}

/**
 * The files `users` name, as {@link jobAssetHashes}, each with the kinds of file the options
 * naming it accept: what a job lists a file as when the library no longer has it.
 */
export function jobAssetTypes(
  users: AssetUsers,
  registry: StyleRegistry = BUILTIN_STYLES,
): Map<string, readonly AssetType[]> {
  return assetReferences(users, registry).known;
}
