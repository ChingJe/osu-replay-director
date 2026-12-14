/**
 * A look folder as a layout preset, and back. The folder (`layout.json` and the style folders it
 * names) holds what a layout preset's `tracks`, `scenes` and `thumb` parts hold of a look: for
 * every element type one track with one clip over the whole play, for every kind of card its look,
 * and the thumbnail's style, options and theme.
 *
 * - {@link lookFolderToPreset} makes the layout preset a folder describes; it is an ordinary
 *   layout preset, the same data a saved one has.
 * - {@link presetToLookFolder} writes a layout preset as a folder and says what the folder cannot
 *   hold (`unheld`): the parts the form has no place for, and anything of the held parts it would
 *   not give back. Nothing is dropped without being listed: the loss is found by making the preset
 *   again from the folder and comparing the two.
 *
 * The theme: `layout.json` has one shared theme, and an entry that is drawn with another says
 * only what it changes. The shared theme is the one most clips are drawn with.
 */

import { copyData } from '../field-checks.ts';
import { sameData } from '../layout-presets/same-data.ts';
import {
  LAYOUT_PRESET_FORMAT,
  LAYOUT_PRESET_FORMAT_VERSION,
} from '../layout-presets/layout-preset.ts';
import type {
  LayoutPreset,
  LayoutPresetParts,
  LayoutPresetStylePack,
} from '../layout-presets/layout-preset.ts';
import { lookTracks } from '../layout-presets/builtin-tracks.ts';
import type { ResolvedTrackEntry } from '../layout-presets/builtin-tracks.ts';
import type { LayoutPresetTracks } from '../edit/preset-tracks.ts';
import type { ElementClipType } from '../edit/edit-timeline.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import type { SceneKind } from '../scene-kinds.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { packStyleDefinition } from '../style-packs/pack-style.ts';
import type { SceneChoice, SceneLooks } from '../style-packs/scene-styles.ts';
import type { StylePackManifest } from '../style-packs/types.ts';
import { defaultOptions, resolveOptions } from '../styles/option-schema.ts';
import type { OptionSchema, OptionValues } from '../styles/option-schema.ts';
import type { StyleNeed } from '../styles/registry.ts';
import { newThumbnailOptions } from '../edit/thumbnail-edit.ts';
import { mergeTheme, themeOverride } from './theme-merge.ts';
import type { ThumbnailDesign } from '../thumbnail/design.ts';
import { CLASSIC_THEME } from '../theme/theme.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import { FOLDER_STYLE, STYLE_FOLDER_FORMAT, STYLE_FOLDER_FORMAT_VERSION } from './layout-file.ts';
import type { FolderElement, FolderStyleChoice, LayoutFile } from './layout-file.ts';
import { LOOK_ELEMENT_TYPES, roleFolder } from './names.ts';
import type { FolderRole, LookElementType } from './names.ts';

/** A style held in a look folder, as far as making a preset needs it. */
export interface FolderStyle {
  manifest: StylePackManifest;
  needs: readonly StyleNeed[];
  /** The SHA-256 of the style's `.ordstyle` file, which the layout preset carries. */
  sha256: string;
}

/** A look folder, read: `layout.json` and the styles of its folders, by folder (`styles/combo`). */
export interface LookFolder {
  layout: LayoutFile;
  styles: ReadonlyMap<string, FolderStyle>;
}

/** The track id an element of `type` gets: the type in kebab-case (`hitError` is `hit-error`). */
export function trackIdOf(type: string): string {
  return type.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
}

/** What a choice of the layout file stands for: the style's id and its options' schema. */
export interface ChosenStyle {
  styleId: string;
  schema: OptionSchema;
}

/**
 * The style `choice` of `role` names, or null when there is none: it names a built-in style that
 * does not exist or is of another type, or the folder has no style where it should.
 */
function chosenStyle(
  choice: FolderStyleChoice | undefined,
  role: FolderRole,
  styles: ReadonlyMap<string, FolderStyle>,
): ChosenStyle | null {
  const named = choice?.style ?? FOLDER_STYLE;
  if (named === FOLDER_STYLE) {
    const own = styles.get(roleFolder(role));
    if (own === undefined) return null;
    const definition = packStyleDefinition(own.manifest, own.needs, own.sha256);
    return { styleId: own.manifest.id, schema: definition.options };
  }
  const builtin = BUILTIN_STYLES.get(named);
  return builtin === undefined ? null : { styleId: builtin.id, schema: builtin.options };
}

const roleOfElement = (type: LookElementType): FolderRole => ({ kind: 'element', type });

/** The layout preset a look folder describes (an ordinary one, with the parts the form holds). */
export function lookFolderToPreset(
  folder: LookFolder,
  made: { appVersion: string; createdAt: string },
): LayoutPreset {
  const { layout, styles } = folder;
  const used = new Map<string, LayoutPresetStylePack>();
  const note = (choice: FolderStyleChoice | undefined, role: FolderRole): void => {
    if ((choice?.style ?? FOLDER_STYLE) !== FOLDER_STYLE) return;
    const own = styles.get(roleFolder(role));
    if (own !== undefined && !used.has(own.manifest.id)) {
      used.set(own.manifest.id, {
        id: own.manifest.id,
        version: own.manifest.version,
        sha256: own.sha256,
      });
    }
  };
  const entries: ResolvedTrackEntry[] = [];
  for (const [key, element] of Object.entries(layout.elements) as [
    LookElementType,
    FolderElement,
  ][]) {
    const role = roleOfElement(key);
    const chosen = chosenStyle(element, role, styles);
    if (chosen === null) throw new RangeError(`${key} has no style`);
    note(element, role);
    entries.push({
      id: element.track ?? trackIdOf(key),
      type: key as ElementClipType,
      styleId: chosen.styleId,
      options: resolveOptions(chosen.schema, element.options ?? {}).values,
      rect: element.box === undefined || element.box === null ? null : { ...element.box },
      theme: mergeTheme(layout.theme, element.theme),
    });
  }
  const scenes = {} as SceneLooks;
  for (const kind of SCENE_KINDS) {
    const choice = layout.cards[kind];
    const role: FolderRole = { kind: 'card', scene: kind };
    const chosen = chosenStyle(choice ?? { style: `builtin:${kind}.arc` }, role, styles);
    if (chosen === null) throw new RangeError(`${kind} has no style`);
    note(choice, role);
    scenes[kind] = [
      {
        styleId: chosen.styleId,
        options: resolveOptions(chosen.schema, choice?.options ?? {}).values,
        theme: mergeTheme(layout.theme, choice?.theme),
      },
    ];
  }
  const parts: LayoutPresetParts = { tracks: lookTracks(entries), scenes };
  if (layout.thumbnail !== undefined) {
    const role: FolderRole = { kind: 'thumbnail' };
    const chosen = chosenStyle(layout.thumbnail, role, styles);
    if (chosen === null) throw new RangeError('The thumbnail has no style');
    note(layout.thumbnail, role);
    const design: ThumbnailDesign = {
      styleId: chosen.styleId,
      options: thumbnailOptions(chosen.schema, layout.thumbnail.options ?? {}),
      theme: mergeTheme(layout.theme, layout.thumbnail.theme),
      styleHidden: false,
      layers: [],
      fields: {},
    };
    parts.thumb = design;
  }
  return {
    format: LAYOUT_PRESET_FORMAT,
    version: LAYOUT_PRESET_FORMAT_VERSION,
    manifest: {
      name: layout.name,
      author: layout.author,
      createdAt: made.createdAt,
      appVersion: made.appVersion,
      description: layout.description === '' ? null : layout.description,
      baseLayoutPreset: null,
    },
    parts,
    assets: [],
    stylePacks: [...used.values()],
  };
}

/** The options of a thumbnail: the values a new one starts with, over them what the file sets. */
function thumbnailOptions(schema: OptionSchema, given: OptionValues): OptionValues {
  const resolved = resolveOptions(schema, given).values;
  const set: OptionValues = Object.fromEntries(
    Object.keys(given).flatMap((key) =>
      resolved[key] === undefined ? [] : [[key, resolved[key]]],
    ),
  );
  return { ...newThumbnailOptions(schema), ...set };
}

/**
 * The id of the style a layout preset gives each place of a look folder (`styles/combo`,
 * `cards/results`, `thumbnail`); the first clip of an element type, the first look of a card.
 */
export function styleIdsByRole(preset: Readonly<LayoutPreset>): Map<string, string> {
  const ids = new Map<string, string>();
  for (const track of preset.parts.tracks?.video ?? []) {
    if (!('clips' in track)) continue;
    for (const clip of track.clips) {
      const type = LOOK_ELEMENT_TYPES.find((candidate) => candidate === clip.type);
      if (type === undefined) continue;
      const folder = roleFolder({ kind: 'element', type });
      if (!ids.has(folder)) ids.set(folder, clip.styleId);
    }
  }
  for (const scene of SCENE_KINDS) {
    const first = preset.parts.scenes?.[scene]?.[0];
    if (first !== undefined) ids.set(roleFolder({ kind: 'card', scene }), first.styleId);
  }
  if (preset.parts.thumb !== undefined) {
    ids.set(roleFolder({ kind: 'thumbnail' }), preset.parts.thumb.styleId);
  }
  return ids;
}

/** What writing a layout preset as a folder gave. */
export interface PresetAsFolder {
  layout: LayoutFile;
  /** What the folder cannot hold of the layout preset, one sentence each; empty when nothing. */
  unheld: string[];
}

/** The built-in style options as the file keeps them: only what differs from the defaults. */
function changedOptions(defaults: OptionValues, values: OptionValues): OptionValues {
  return Object.fromEntries(
    Object.entries(values).filter(([key, value]) => defaults[key] !== value),
  );
}

/** The shared theme: the one most of the clips are drawn with (the first when they all differ). */
function sharedTheme(themes: readonly ComponentTheme[]): ComponentTheme {
  let best = themes[0] ?? (CLASSIC_THEME as ComponentTheme);
  let bestCount = 0;
  for (const theme of themes) {
    const count = themes.filter((other) => sameData(other, theme)).length;
    if (count > bestCount) {
      best = theme;
      bestCount = count;
    }
  }
  return copyData(best);
}

/** The held style `held` as the schema of its options. */
function heldSchema(held: FolderStyle): OptionSchema {
  return packStyleDefinition(held.manifest, held.needs, held.sha256).options;
}

/**
 * `choice`'s style and options for a style id of the preset, in the file's words. A style in
 * `held` has a folder of its own: the entry names no style (the folder's), and its options are
 * what differs from that style's defaults.
 */
function choiceOf(
  styleId: string,
  options: OptionValues,
  theme: ComponentTheme,
  shared: ComponentTheme,
  baseline: (schema: OptionSchema) => OptionValues = defaultOptions,
  held: ReadonlyMap<string, FolderStyle> = new Map(),
): FolderStyleChoice {
  const own = held.get(styleId);
  const schema = own === undefined ? BUILTIN_STYLES.get(styleId)?.options : heldSchema(own);
  const changed = schema === undefined ? options : changedOptions(baseline(schema), options);
  const override = themeOverride(shared, theme);
  return {
    ...(own === undefined ? { style: styleId } : {}),
    ...(Object.keys(changed).length === 0 ? {} : { options: changed }),
    ...(override === null ? {} : { theme: override }),
  };
}

/**
 * Writes `preset` as a look folder's `layout.json`. Its styles are named by id (a built-in one;
 * a style of an installed pack is named the same way and the folder then has to be given its
 * file); `unheld` lists what the folder cannot give back.
 *
 * `held` are the styles the folder has a folder for, by the id the preset names them with
 * (the manifest of each may have another id: the folder's own): the entries that use them name
 * no style (the folder's is meant) and hold options as that style's defaults differ.
 */
export function presetToLookFolder(
  preset: Readonly<LayoutPreset>,
  held: ReadonlyMap<string, FolderStyle> = new Map(),
): PresetAsFolder {
  const { parts } = preset;
  const unheld: string[] = [];
  const elements: Partial<Record<LookElementType, FolderElement>> = {};
  const clips: {
    type: LookElementType;
    track: string;
    styleId: string;
    options: OptionValues;
    theme: ComponentTheme;
    box: FolderElement['box'];
  }[] = [];
  for (const track of parts.tracks?.video ?? []) {
    if (!('clips' in track)) continue;
    for (const clip of track.clips) {
      const type = LOOK_ELEMENT_TYPES.find((candidate) => candidate === clip.type);
      if (type === undefined || clips.some((other) => other.type === type)) continue;
      clips.push({
        type,
        track: track.id,
        styleId: clip.styleId,
        options: clip.options,
        theme: clip.theme,
        box: clip.transform.rect === null ? null : { ...clip.transform.rect },
      });
    }
  }
  const themes = [
    ...clips.map((clip) => clip.theme),
    ...SCENE_KINDS.flatMap((kind) =>
      (parts.scenes?.[kind] ?? []).slice(0, 1).map((card) => card.theme),
    ),
    ...(parts.thumb === undefined ? [] : [parts.thumb.theme]),
  ];
  const shared = sharedTheme(themes);
  for (const clip of clips) {
    elements[clip.type] = {
      ...choiceOf(clip.styleId, clip.options, clip.theme, shared, defaultOptions, held),
      ...(clip.box === null || clip.box === undefined ? {} : { box: clip.box }),
      ...(clip.track === trackIdOf(clip.type) ? {} : { track: clip.track }),
    };
  }
  const cards: Partial<Record<SceneKind, FolderStyleChoice>> = {};
  for (const kind of SCENE_KINDS) {
    const first = parts.scenes?.[kind]?.[0];
    if (first !== undefined)
      cards[kind] = choiceOf(
        first.styleId,
        first.options,
        first.theme,
        shared,
        defaultOptions,
        held,
      );
  }
  const layout: LayoutFile = {
    format: STYLE_FOLDER_FORMAT,
    formatVersion: STYLE_FOLDER_FORMAT_VERSION,
    name: preset.manifest.name,
    author: preset.manifest.author,
    description: preset.manifest.description ?? '',
    theme: shared,
    elements,
    cards,
    ...(parts.thumb === undefined
      ? {}
      : {
          thumbnail: choiceOf(
            parts.thumb.styleId,
            parts.thumb.options,
            parts.thumb.theme,
            shared,
            newThumbnailOptions,
            held,
          ),
        }),
  };
  unheld.push(...whatIsLost(preset, layout, held));
  return { layout, unheld };
}

/**
 * The styles of `held` in the folders of the roles that use them: what the folder `layout` has
 * to be read with to give the preset back. Each is given the id the preset names it with, so
 * that what is compared is the entries and not the names of the styles.
 */
function heldByRole(
  preset: Readonly<LayoutPreset>,
  held: ReadonlyMap<string, FolderStyle>,
): Map<string, FolderStyle> {
  const styles = new Map<string, FolderStyle>();
  for (const [folder, id] of styleIdsByRole(preset)) {
    const own = held.get(id);
    if (own !== undefined) styles.set(folder, { ...own, manifest: { ...own.manifest, id } });
  }
  return styles;
}

/** Describes what of `preset` the folder `layout` does not give back. */
function whatIsLost(
  preset: Readonly<LayoutPreset>,
  layout: LayoutFile,
  held: ReadonlyMap<string, FolderStyle>,
): string[] {
  const lost: string[] = [];
  for (const part of ['timeline', 'skin', 'cursor', 'export', 'youtube', 'theme'] as const) {
    if (preset.parts[part] !== undefined) {
      lost.push(`The "${part}" part of the layout preset has no place in a style folder.`);
    }
  }
  // A style that is not built in has its files in a folder of its own, which this comparison
  // does not have: the rest of the comparison cannot be made, and that is said.
  const foreign = [
    ...(preset.parts.tracks?.video ?? []).flatMap((track) =>
      'clips' in track ? track.clips.map((clip) => clip.styleId) : [],
    ),
    ...SCENE_KINDS.flatMap((kind) =>
      (preset.parts.scenes?.[kind] ?? []).map((card) => card.styleId),
    ),
    ...(preset.parts.thumb === undefined ? [] : [preset.parts.thumb.styleId]),
  ].filter(
    (id, index, all) =>
      BUILTIN_STYLES.get(id) === undefined && !held.has(id) && all.indexOf(id) === index,
  );
  for (const id of foreign) {
    lost.push(`The style "${id}" is not built in, so its files have to be put in the folder.`);
  }
  if (foreign.length > 0) {
    lost.push(
      'The rest of the preset is not compared with the folder while a style is not built in.',
    );
    return lost;
  }
  let again: LayoutPreset;
  try {
    again = lookFolderToPreset(
      { layout, styles: heldByRole(preset, held) },
      {
        appVersion: preset.manifest.appVersion,
        createdAt: preset.manifest.createdAt,
      },
    );
  } catch {
    lost.push('The preset could not be compared with a style folder.');
    return lost;
  }
  lost.push(...tracksLost(preset.parts.tracks, again.parts.tracks));
  lost.push(...scenesLost(preset.parts.scenes, again.parts.scenes));
  if (preset.parts.thumb !== undefined && !sameData(preset.parts.thumb, again.parts.thumb)) {
    lost.push(
      'The thumbnail has layers, typed values or hidden style that a style folder cannot hold.',
    );
  }
  return lost;
}

function tracksLost(
  before: LayoutPresetTracks | undefined,
  after: LayoutPresetTracks | undefined,
): string[] {
  if (before === undefined) return [];
  const lost: string[] = [];
  // Every track is compared with what the form makes of it: the tracks of elements, the
  // background, the playfield (its place and keyframes), the cards and the audio tracks.
  const byId = (tracks: LayoutPresetTracks | undefined): Map<string, unknown> =>
    new Map([...(tracks?.video ?? []), ...(tracks?.audio ?? [])].map((track) => [track.id, track]));
  const was = byId(before);
  const is = byId(after);
  for (const [id, track] of was) {
    const rebuilt = is.get(id);
    const element = typeof track === 'object' && track !== null && 'clips' in track;
    if (rebuilt === undefined) {
      lost.push(`The track "${id}" is not held (a folder has one track for each element type).`);
    } else if (!sameData(track, rebuilt)) {
      lost.push(
        element
          ? `The track "${id}" differs from what a style folder makes of it (timing, keyframes, names or fades).`
          : `The track "${id}" (not an element: its placement, keyframes, volume, sounds or settings) differs from what a style folder makes of it.`,
      );
    }
  }
  if (!sameData(before.groups, after?.groups) || before.links.length > 0) {
    lost.push('The groups and links of the tracks are made again by the form.');
  }
  return lost;
}

function scenesLost(
  before: LayoutPresetParts['scenes'],
  after: LayoutPresetParts['scenes'],
): string[] {
  if (before === undefined) return [];
  return SCENE_KINDS.flatMap((kind) => {
    const was: readonly SceneChoice[] = before[kind] ?? [];
    if (was.length > 1)
      return [`The ${kind} has ${was.length} looks; a style folder holds the first.`];
    return sameData(was, after?.[kind])
      ? []
      : [`The ${kind} look differs from what a style folder makes of it.`];
  });
}
