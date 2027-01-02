/**
 * The files of a new folder of styles, made from what the program ships: a built-in look (a
 * layout preset: its elements, cards and thumbnail, with the styles they use) or one built-in
 * style. Every style that is a pack becomes a `style.json` of the folder, in the `mine`
 * namespace (the application's own namespace is closed to anyone else); a style that is not a pack
 * (the skin's own HUD) stays named by its built-in id.
 */

import { unsaidInLayout } from '../stored-looks/added-options.ts';
import { copyData } from '../field-checks.ts';
import type { LayoutPreset } from '../layout-presets/layout-preset.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { defaultStyleId } from '../styles/registry.ts';
import { isForTwoPlays, saysItIsForTwoPlays } from '../styles/style-shape.ts';
import type { StyledType } from '../styles/element-types.ts';
import {
  BUILTIN_LAYOUT_PRESETS,
  builtinLookNames,
} from '../layout-presets/builtin-layout-presets.ts';
import { builtinAsLayoutPreset } from '../layout-presets/builtin-layout-preset.ts';
import { builtinStyleFolder } from '../style-packs/builtin-folder.ts';
import { copiedStyleName } from '../style-packs/copy-name.ts';
import { BUILTIN_PACKS } from '../style-packs/builtin/index.ts';
import type { StylePackManifest } from '../style-packs/types.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import {
  GUIDE_FILE_NAME,
  LAYOUT_FILE_NAME,
  SCHEMA_FOLDER_NAME,
  VALUES_FILE_NAME,
} from './names.ts';
import type { FolderRole } from './names.ts';
import { LOOK_ELEMENT_TYPES, folderRole, roleFolder, roleType } from './names.ts';
import { guideText } from './guide.ts';
import { presetToLookFolder, styleIdsByRole } from './layout-convert.ts';
import type { FolderStyle } from './layout-convert.ts';
import { LAYOUT_SCHEMA_TEXT, STYLE_SCHEMA_TEXT } from './schemas.ts';
import { styleJsonText } from './style-json-text.ts';
import { VALUES_TEXT } from './values-text.ts';
import type { FolderStyleChoice, LayoutFile } from './layout-file.ts';

/** The namespace of the styles written into a new folder. */
const NEW_FOLDER_NAMESPACE = 'mine';

/**
 * The pictures of built-in styles a folder needs: by path in the folder, the file among the
 * pictures of all built-in styles (`character.horns/images/face.png`).
 */
export type BuiltinPictures = Map<string, string>;

/** What a new folder holds. */
export interface NewFolder {
  kind: 'look' | 'style';
  /** The built-in look or style it was made from, as the person asked for it. */
  from: string;
  /** Text files by path, forward slashes. */
  files: Map<string, string>;
  pictures: BuiltinPictures;
  /** What of the look the folder could not hold, one sentence each. */
  unheld: string[];
}

const SCHEMA_STYLE = `${SCHEMA_FOLDER_NAME}/style.schema.json`;
const SCHEMA_LAYOUT = `${SCHEMA_FOLDER_NAME}/layout.schema.json`;

/**
 * `$schema` of a file in `folder` (`''` for the folder's root): the schema's path relative to the
 * file, as an editor resolves it.
 */
function schemaFrom(folder: string, schema: string): string {
  const depth = folder === '' ? 0 : folder.split('/').length;
  return `${'../'.repeat(depth)}${schema}`;
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

/** `manifest` as a style of the new folder: the same style under an id of the `mine` namespace. */
function ownManifest(manifest: StylePackManifest): StylePackManifest {
  const own = copyData(manifest);
  own.id = own.id.replace(/^[^:]+:/, `${NEW_FOLDER_NAMESPACE}:`);
  return own;
}

/** The text of a `style.json` of the folder, in `folder` (`''` for the folder's root). */
function styleText(manifest: StylePackManifest, folder = '', name?: string): string {
  const own = ownManifest(manifest);
  if (name !== undefined) own.name = name;
  return styleJsonText({ $schema: schemaFrom(folder, SCHEMA_STYLE), ...own });
}

/** The built-in pack a new folder may start from: undefined for a native style. */
function builtinPack(id: string): StylePackManifest | undefined {
  return BUILTIN_PACKS.find((pack) => pack.manifest.id === id)?.manifest;
}

/** The pictures of `manifest` for the style in `folder` (`''` for the folder's root). */
function picturesOf(manifest: StylePackManifest, folder = ''): BuiltinPictures {
  return new Map(
    Object.values(manifest.assets ?? {}).map(({ file }) => [
      folder === '' ? file : `${folder}/${file}`,
      `${builtinStyleFolder(manifest.id)}/${file}`,
    ]),
  );
}

/** The files every folder has besides its styles. */
function guideFiles(kind: 'look' | 'style'): Map<string, string> {
  const files = new Map<string, string>();
  files.set(GUIDE_FILE_NAME, guideText(kind));
  files.set(VALUES_FILE_NAME, VALUES_TEXT);
  files.set(SCHEMA_STYLE, STYLE_SCHEMA_TEXT);
  if (kind === 'look') files.set(SCHEMA_LAYOUT, LAYOUT_SCHEMA_TEXT);
  return files;
}

/**
 * The files of a folder started from `from`: a built-in look (`arc`, `builtin:arc`) or a built-in
 * style (`builtin:combo.arc`). A text for `from` that is neither gives `error`.
 */
export function newFolder(from: string): NewFolder | { error: string } {
  const named = from.startsWith('builtin:') ? from : `builtin:${from}`;
  const preset = BUILTIN_LAYOUT_PRESETS.find((candidate) => candidate.id === named);
  if (preset !== undefined) return newLook(from, preset);
  const manifest = builtinPack(from);
  if (manifest !== undefined && isForTwoPlays(manifest) && !saysItIsForTwoPlays(manifest)) {
    // A copy under the `mine` namespace would lose the built-in id that marks it as one of two plays.
    return {
      error: `"${from}" draws one of two plays beside the other and cannot start a folder; start from a style of one play, such as ${defaultStyleId(manifest.type)}.`,
    };
  }
  if (manifest !== undefined) {
    const files = guideFiles('style');
    // The style is the person's own from now on: under the built-in's name the style list would
    // show two entries of one name.
    files.set('style.json', styleText(manifest, '', copiedStyleName(manifest.name)));
    return { kind: 'style', from, files, pictures: picturesOf(manifest), unheld: [] };
  }
  const looks = builtinLookNames().join(', ');
  return {
    error: `"${from}" is not a built-in look (${looks}) or the id of a built-in style (such as builtin:combo.arc).`,
  };
}

/** The name a look made from the built-in look `name` starts with (`Arc (copy)`). */
function copyName(name: string): string {
  return `${name} (copy)`;
}

function newLook(from: string, builtin: (typeof BUILTIN_LAYOUT_PRESETS)[number]): NewFolder {
  const made = newFolderFromPreset(builtinAsLayoutPreset(builtin), () => undefined);
  const { files, pictures, unheld } = made;
  return { kind: 'look', from, files, pictures, unheld };
}

/** `preset` with every style id that `replace` names given another, and the options of those entries emptied. */
function withStyleIds(
  preset: Readonly<LayoutPreset>,
  replace: ReadonlyMap<string, string>,
): LayoutPreset {
  const copy = copyData(preset) as LayoutPreset;
  const change = (entry: { styleId: string; options: Record<string, unknown> }): void => {
    const other = replace.get(entry.styleId);
    if (other === undefined) return;
    entry.styleId = other;
    entry.options = {};
  };
  for (const track of copy.parts.tracks?.video ?? []) {
    if ('clips' in track) for (const clip of track.clips) change(clip);
  }
  for (const kind of SCENE_KINDS) for (const look of copy.parts.scenes?.[kind] ?? []) change(look);
  if (copy.parts.thumb !== undefined) change(copy.parts.thumb);
  return copy;
}

/** What a new folder made from a layout preset holds. */
export interface NewFolderFromPreset {
  /** Text files by path, forward slashes. */
  files: Map<string, string>;
  pictures: BuiltinPictures;
  /** What of the layout preset the folder could not hold, one sentence each. */
  unheld: string[];
  /**
   * The folders (`styles/combo`) whose style is one the caller gave (an installed pack, by
   * `external`): the caller adds that style's pictures and fonts to the folder.
   */
  copied: Map<string, string>;
}

/**
 * The files of a new look folder made from a layout preset: the look it holds, a folder for the
 * style of each element, card and the thumbnail, and the texts that explain the folder. A style
 * that is a built-in pack, or that `external` gives (an installed pack or a draft: its manifest,
 * options' needs and hash), becomes the folder's own under the `mine` namespace; a style that is
 * not a pack (the skin's own HUD) stays named by its built-in id. A style that is none of these
 * (not installed any more) is replaced by its type's default, and that is told in `unheld`.
 */
export function newFolderFromPreset(
  given: Readonly<LayoutPreset>,
  external: (styleId: string) => FolderStyle | undefined,
): NewFolderFromPreset {
  const missing: string[] = [];
  const replace = new Map<string, string>();
  const known = new Set<string>();
  const roles = styleIdsByRole(given);
  for (const [folder, id] of roles) {
    if (known.has(id) || replace.has(id)) continue;
    if (BUILTIN_STYLES.get(id) !== undefined || external(id) !== undefined) {
      known.add(id);
      continue;
    }
    const type = folderRole(folder);
    const styled = type === null ? null : roleType(type);
    replace.set(id, defaultStyleId(styled as StyledType));
    missing.push(id);
  }
  const preset = withStyleIds(given, replace);
  const held = new Map<string, FolderStyle>();
  for (const id of known) {
    const own = external(id);
    if (own !== undefined && BUILTIN_STYLES.get(id) === undefined) held.set(id, own);
  }
  const { layout, unheld } = presetToLookFolder(preset, held);
  if (missing.length > 0) {
    unheld.unshift(
      `${missing.length === 1 ? 'a style that is' : `${missing.length} styles that are`} not installed any more (the folder uses the default style of its place)`,
    );
  }
  const files = guideFiles('look');
  const copied = new Map<string, string>();
  const pictures: BuiltinPictures = new Map();
  const written: LayoutFile = copyData(layout);
  // A style that is a pack becomes the folder's own; one that is not stays what it is named.
  const take = (choice: FolderStyleChoice | undefined, role: FolderRole): void => {
    if (choice === undefined) return;
    const folder = roleFolder(role);
    if (choice.style === undefined) {
      // The entry says the folder's own: the style is one `external` gave.
      const own = external(roles.get(folder) ?? '');
      if (own === undefined) return;
      files.set(`${folder}/style.json`, styleText(own.manifest, folder));
      copied.set(folder, roles.get(folder)!);
      return;
    }
    const manifest = builtinPack(choice.style);
    if (manifest === undefined) return;
    files.set(`${folder}/style.json`, styleText(manifest, folder));
    for (const [name, file] of picturesOf(manifest, folder)) pictures.set(name, file);
    // What the entry left out as a built-in style's, the folder's own style would read as its default.
    const unsaid = Object.entries(unsaidInLayout(choice.style)).filter(([key, value]) =>
      manifest.params?.some((param) => param.key === key && param.default !== value),
    );
    if (unsaid.length > 0) choice.options = { ...Object.fromEntries(unsaid), ...choice.options };
    delete choice.style;
  };
  for (const type of LOOK_ELEMENT_TYPES) take(written.elements[type], { kind: 'element', type });
  for (const scene of SCENE_KINDS) take(written.cards[scene], { kind: 'card', scene });
  take(written.thumbnail, { kind: 'thumbnail' });
  // The look is the person's own from now on: a name of a built-in look would list the preset
  // under the built-in's name once it is installed.
  written.name = copyName(given.manifest.name);
  written.description = '';
  files.set(LAYOUT_FILE_NAME, json({ $schema: SCHEMA_LAYOUT, ...written }));
  return { files, pictures, unheld, copied };
}
