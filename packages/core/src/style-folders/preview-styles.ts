/**
 * What the preview draws of a folder: every style it holds or names (a built-in one that is a
 * pack is drawn too), with the theme, the options and the box the folder gives it. A look folder
 * gives each element, card and the thumbnail what `layout.json` says; a style folder gives its
 * one style the classic theme and the style's own defaults.
 */

import { BUILTIN_PACKS } from '../style-packs/builtin/index.ts';
import { packStyleDefinition } from '../style-packs/pack-style.ts';
import type { StylePackManifest } from '../style-packs/types.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import { resolveOptions } from '../styles/option-schema.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import type { LayoutRect } from '../styles/reference-frame.ts';
import { CLASSIC_THEME } from '../theme/theme.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import { FOLDER_STYLE } from './layout-file.ts';
import type { FolderStyleChoice, LayoutFile } from './layout-file.ts';
import { readOptions } from './layout-convert.ts';
import type { FolderStyle } from './layout-convert.ts';
import { LOOK_ELEMENT_TYPES, roleFolder } from './names.ts';
import type { FolderRole } from './names.ts';
import { mergeTheme } from './theme-merge.ts';

/** A style to draw, with what it is drawn with. */
export interface PreviewStyleInput {
  /** What names it in the output: its folder (`styles/combo`), or `style`. */
  readonly key: string;
  /** Where it has a place in a look; null for the one style of a style folder. */
  readonly role: FolderRole | null;
  readonly manifest: StylePackManifest;
  /** Whether the folder holds it (its pictures and fonts are in the folder), or it is built in. */
  readonly held: boolean;
  readonly theme: ComponentTheme;
  readonly options: OptionValues;
  /** Where it sits in a look, when `layout.json` says. */
  readonly box: LayoutRect | null;
}

/** The one style of a style folder. */
export function singlePreviewStyle(style: FolderStyle): PreviewStyleInput {
  const { options } = packStyleDefinition(style.manifest, style.needs, style.sha256);
  return {
    key: 'style',
    role: null,
    manifest: style.manifest,
    held: true,
    theme: { ...CLASSIC_THEME } as ComponentTheme,
    options: resolveOptions(options, {}).values,
    box: null,
  };
}

/** The styles of a look folder that are packs, in the order of `layout.json` (back to front). */
export function lookPreviewStyles(
  layout: LayoutFile,
  packs: ReadonlyMap<string, FolderStyle>,
): PreviewStyleInput[] {
  const found: PreviewStyleInput[] = [];
  const add = (role: FolderRole, choice: FolderStyleChoice, box: LayoutRect | null): void => {
    const key = roleFolder(role);
    const named = choice.style ?? FOLDER_STYLE;
    const own = named === FOLDER_STYLE ? packs.get(key) : undefined;
    const builtin = BUILTIN_PACKS.find((pack) => pack.manifest.id === named);
    const manifest = own?.manifest ?? builtin?.manifest;
    if (manifest === undefined) return;
    const needs = own?.needs ?? builtin?.needs ?? [];
    const schema = packStyleDefinition(manifest, needs, own?.sha256 ?? '0'.repeat(64)).options;
    found.push({
      key,
      role,
      manifest,
      held: own !== undefined,
      theme: mergeTheme(layout.theme, choice.theme),
      options: readOptions(schema, choice),
      box,
    });
  };
  for (const type of LOOK_ELEMENT_TYPES) {
    const element = layout.elements[type];
    if (element !== undefined) add({ kind: 'element', type }, element, element.box ?? null);
  }
  for (const scene of SCENE_KINDS) {
    const card = layout.cards[scene];
    if (card !== undefined) add({ kind: 'card', scene }, card, null);
  }
  if (layout.thumbnail !== undefined) add({ kind: 'thumbnail' }, layout.thumbnail, null);
  return found;
}
