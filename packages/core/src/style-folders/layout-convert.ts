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
import { sameData } from '../same-data.ts';
import {
  LAYOUT_PRESET_FORMAT,
  LAYOUT_PRESET_FORMAT_VERSION,
  layoutPresetOfShape,
  shapeOfLayoutPreset,
} from '../layout-presets/layout-preset.ts';
import type {
  LayoutPreset,
  LayoutPresetParts,
  LayoutPresetStylePack,
} from '../layout-presets/layout-preset.ts';
import { lookTracks } from '../layout-presets/builtin-tracks.ts';
import type { ResolvedTrackEntry, TracksPlacing } from '../layout-presets/builtin-tracks.ts';
import { restingTransform } from '../edit/element-tracks.ts';
import type { LayoutPresetTracks } from '../edit/preset-tracks.ts';
import { HORIZONTAL_PLAYFIELD } from '../edit/shrink-frame.ts';
import { drawnPlayfieldBox, withDrawnPlayfield } from '../edit/playfield-box.ts';
import { shrunkPlay } from '../edit/shrink-transform.ts';
import type { ElementClipType } from '../edit/edit-timeline.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type { FrameShape } from '../styles/reference-frame.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { packStyleDefinition } from '../style-packs/pack-style.ts';
import type { SceneChoice, SceneLooks } from '../style-packs/scene-styles.ts';
import { newCardBehind } from '../style-packs/scene-style-timing.ts';
import type { StylePackManifest } from '../style-packs/types.ts';
import { defaultOptions, resolveOptions } from '../styles/option-schema.ts';
import type { OptionSchema, OptionValues } from '../styles/option-schema.ts';
import type { StyleNeed } from '../styles/registry.ts';
import { newThumbnailOptions } from '../edit/thumbnail-edit.ts';
import { mergeTheme, themeOverride } from './theme-merge.ts';
import type { ThumbnailDesign } from '../thumbnail/design.ts';
import { CLASSIC_THEME } from '../theme/theme.ts';
import { AUTO_ITEM, THEME_ITEMS, themeItemValue, withThemeItem } from '../theme/theme-items.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import { FOLDER_STYLE, STYLE_FOLDER_FORMAT, STYLE_FOLDER_FORMAT_VERSION } from './layout-file.ts';
import type { FolderElement, FolderStyleChoice, LayoutFile } from './layout-file.ts';
import { LOOK_ELEMENT_TYPES, roleFolder } from './names.ts';
import { elementName, extrasPhrase, nameList, partsPhrase, sceneName } from './unheld-names.ts';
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

/** Where `shrunkTracks` puts the playfield, and how it anchors the elements. */
const HORIZONTAL_PICTURE: TracksPlacing = {
  anchor: 'center',
  playfield: shrunkPlay(restingTransform(), HORIZONTAL_PLAYFIELD),
};

function tracksOfLayout(
  { horizontalPicture, playfield }: Pick<LayoutFile, 'horizontalPicture' | 'playfield'>,
  entries: readonly ResolvedTrackEntry[],
): LayoutPresetTracks {
  return horizontalPicture === true
    ? { ...lookTracks(entries, HORIZONTAL_PICTURE), horizontalPicture }
    : lookTracks(entries, {
        anchor: 'auto',
        playfield: restingTransform(playfield === undefined ? null : { ...playfield }),
      });
}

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
      ...(element.scale === undefined ? {} : { scale: element.scale }),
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
  const parts: LayoutPresetParts = { tracks: tracksOfLayout(layout, entries), scenes };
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
  const preset: LayoutPreset = {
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
  return layoutPresetOfShape(preset, layout.shape ?? 'horizontal');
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
  const shared = copyData(best) as ComponentTheme;
  // An entry's override cannot take a field away, so an optional one is shared only if all have it.
  return keepingCommonOutline(shared, themes);
}

/** `shared` without the fields of the outline that some theme of `themes` does not have. */
function keepingCommonOutline(
  shared: ComponentTheme,
  themes: readonly ComponentTheme[],
): ComponentTheme {
  let kept = shared;
  for (const item of THEME_ITEMS) {
    if (item.optional !== true) continue;
    if (themes.some((theme) => themeItemValue(theme, item) === AUTO_ITEM)) {
      kept = withThemeItem(kept, item, AUTO_ITEM);
    }
  }
  return kept;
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

function shapeFields(
  preset: Readonly<LayoutPreset>,
): Pick<LayoutFile, 'shape' | 'horizontalPicture' | 'playfield'> {
  if (shapeOfLayoutPreset(preset) === 'horizontal') return {};
  if (preset.parts.tracks?.horizontalPicture === true) {
    return { shape: 'vertical', horizontalPicture: true };
  }
  const place = preset.parts.tracks?.video.find(
    (entry) => 'role' in entry && entry.role === 'playfield',
  );
  const box = place !== undefined && 'transform' in place ? place.transform?.rect : null;
  return { shape: 'vertical', ...(box ? { playfield: drawnPlayfieldBox(box) } : {}) };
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
    scale: number;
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
        scale: clip.transform.scale.value,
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
  const vertical = shapeOfLayoutPreset(preset) === 'vertical';
  for (const clip of clips) {
    elements[clip.type] = {
      ...choiceOf(clip.styleId, clip.options, clip.theme, shared, defaultOptions, held),
      ...(clip.box === null || clip.box === undefined ? {} : { box: clip.box }),
      ...(vertical && clip.scale !== 1 ? { scale: clip.scale } : {}),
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
    ...shapeFields(preset),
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

/**
 * Describes what of `preset` the folder `layout` does not give back: short phrases that name the
 * elements, cards and parts as the studio does, grouped by kind of loss (see `unheld-names.ts`).
 */
function whatIsLost(
  preset: Readonly<LayoutPreset>,
  layout: LayoutFile,
  held: ReadonlyMap<string, FolderStyle>,
): string[] {
  const lost: string[] = [];
  const parts = (['timeline', 'skin', 'cursor', 'export', 'youtube', 'theme'] as const).filter(
    (part) => preset.parts[part] !== undefined,
  );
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
  if (foreign.length > 0) {
    lost.push(
      foreign.length === 1
        ? 'a style that is not built in (its files have to be put in the folder, and nothing else is compared meanwhile)'
        : `${foreign.length} styles that are not built in (their files have to be put in the folder, and nothing else is compared meanwhile)`,
    );
    if (parts.length > 0) lost.push(partsPhrase(parts));
    return lost;
  }
  const styles = heldByRole(preset, held);
  let again: LayoutPreset;
  try {
    again = lookFolderToPreset(
      { layout, styles },
      {
        appVersion: preset.manifest.appVersion,
        createdAt: preset.manifest.createdAt,
      },
    );
  } catch {
    lost.push('the look could not be compared with a style folder');
    return lost;
  }
  lost.push(...tracksLost(preset.parts.tracks, again.parts.tracks));
  if (parts.length > 0) lost.push(partsPhrase(parts));
  lost.push(
    ...scenesLost(preset.parts.scenes, again.parts.scenes, {
      shape: shapeOfLayoutPreset(preset),
      packs: [...styles.values()],
    }),
  );
  if (preset.parts.thumb !== undefined && !sameData(preset.parts.thumb, again.parts.thumb)) {
    lost.push('the thumbnail’s layers, typed values and hidden style');
  }
  return lost;
}

/** The name the studio gives a track of a layout preset: its element, or what it is. */
function trackName(track: SavedTrack): string {
  if ('role' in track) {
    return (
      {
        background: 'Background',
        playfield: 'Playfield',
        cards: 'Cards',
        gameplayAudio: 'Gameplay audio',
        cardMusic: 'Card music',
      } as const
    )[track.role];
  }
  const first = track.clips[0];
  if (first !== undefined && 'type' in first) return elementName(first.type);
  return track.name;
}

type SavedTrack = LayoutPresetTracks['video'][number] | LayoutPresetTracks['audio'][number];

function asDrawn(track: SavedTrack): SavedTrack {
  if (!('role' in track) || track.transform === undefined) return track;
  return { ...track, transform: withDrawnPlayfield(track.transform) };
}

function tracksLost(
  before: LayoutPresetTracks | undefined,
  after: LayoutPresetTracks | undefined,
): string[] {
  if (before === undefined) {
    return ['that the elements stay as they are (a folder without elements takes them away)'];
  }
  const lost: string[] = [];
  // Every track is compared with what the form makes of it: the tracks of elements, the
  // background, the playfield (its place and keyframes), the cards and the audio tracks.
  const all = (tracks: LayoutPresetTracks | undefined) => [
    ...(tracks?.video ?? []),
    ...(tracks?.audio ?? []),
  ];
  const is = new Map(all(after).map((track) => [track.id, track]));
  const differ: string[] = [];
  const held = new Set<string>();
  const missing: string[] = [];
  for (const track of all(before)) {
    const rebuilt = is.get(track.id);
    const name = trackName(track);
    if (rebuilt === undefined) missing.push(name);
    else {
      held.add(name);
      if (!sameData(asDrawn(track), rebuilt)) differ.push(name);
    }
  }
  // An element of a kind the folder holds, that there is another of: the second (a folder has
  // one track for each kind); an element of a kind it has no place for at all is named as it is.
  const extras = new Map<string, number>();
  const unplaced: string[] = [];
  for (const name of missing) {
    if (held.has(name)) extras.set(name, (extras.get(name) ?? 0) + 1);
    else unplaced.push(name);
  }
  if (differ.length > 0) lost.push(`timing and keyframes of ${nameList(differ)}`);
  if (extras.size > 0) lost.push(extrasPhrase(extras));
  if (unplaced.length > 0) {
    lost.push(
      `${nameList(unplaced)} (a folder has no place for ${unplaced.length === 1 ? 'it' : 'them'})`,
    );
  }
  if (!sameData(before.groups, after?.groups) || before.links.length > 0) {
    lost.push('track groups and links');
  }
  return lost;
}

/** What a new card starts with depends on: the shape of the video and the styles that are not built in. */
interface NewCards {
  readonly shape: FrameShape;
  readonly packs: readonly Pick<FolderStyle, 'manifest'>[];
}

/** `look` as a folder can give it back: without what the card does to the play under it, where that is nothing or what a new card does. */
function withoutUsualBehind(
  { behind, ...look }: Readonly<SceneChoice>,
  scene: SceneKind,
  { shape, packs }: NewCards,
): SceneChoice {
  const usual =
    behind === undefined ||
    sameData(behind, { dim: 0, blur: 0 }) ||
    sameData(behind, newCardBehind({ scene, styleId: look.styleId }, shape, packs));
  return usual ? look : { ...look, behind };
}

function scenesLost(
  before: LayoutPresetParts['scenes'],
  after: LayoutPresetParts['scenes'],
  cards: NewCards,
): string[] {
  if (before === undefined) return [];
  const more: string[] = [];
  const differ: string[] = [];
  for (const kind of SCENE_KINDS) {
    const was = (before[kind] ?? []).map((look) => withoutUsualBehind(look, kind, cards));
    if (was.length > 1) more.push(sceneName(kind));
    else if (!sameData(was, after?.[kind])) differ.push(sceneName(kind));
  }
  return [
    ...(more.length > 0 ? [`the looks of ${nameList(more)} after the first`] : []),
    ...(differ.length > 0 ? [`details of the look of ${nameList(differ)}`] : []),
  ];
}
