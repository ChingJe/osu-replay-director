/**
 * Parts of a layout preset: a layout preset cut down to the parts a user chose to export or import,
 * with only the files those parts still use, and the job of a video in a layout preset's look (the
 * command line's `--layout-preset`).
 */

import type { SkinInfo } from '../api-library.ts';
import { shapedVideo } from '../export/job.ts';
import type { ExportJob } from '../export/job.ts';
import { jobStyles } from '../export/job-packs.ts';
import { copyData } from '../field-checks.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import { CLASSIC_THEME } from '../theme/theme.ts';
import { sameData } from '../same-data.ts';
import { resolveSceneChoice } from '../style-packs/scene-styles.ts';
import { sceneStyleTiming } from '../style-packs/scene-style-timing.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { backgroundsOfCards, darkeningBackgrounds, layBehind } from '../edit/card-backgrounds.ts';
import { cardClipsOf, orderedCardsOf, styledClipsOf } from '../edit/card-look.ts';
import { themedClipsOf } from '../edit/clip-theme.ts';
import { shapeOf } from '../edit/frame-shape.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import { timelineAssets } from '../edit/media-assets.ts';
import { withPlayfieldSeed } from '../edit/playfield-look.ts';
import { verticalScenes } from '../edit/vertical-transform.ts';
import { seedOfSkinPart } from './skin-part.ts';
import { savedElementClips } from '../edit/preset-tracks.ts';
import { jobAssetHashes, layoutAssetHashes } from '../style-packs/style-assets.ts';
import { thumbnailAssetHashes } from '../thumbnail/check-design.ts';
import { LAYOUT_PRESET_PARTS, shapeOfLayoutPreset } from './layout-preset.ts';
import type { LayoutPreset, LayoutPresetPart, LayoutPresetParts } from './layout-preset.ts';

/**
 * The hashes of the files `parts` name: those the saved element clips and the scenes name (see
 * `layoutAssetHashes`), the sound files of the saved tracks and the pictures of the thumbnail.
 */
export function partsAssetHashes(
  parts: Readonly<LayoutPresetParts>,
  registry: StyleRegistry = BUILTIN_STYLES,
): Set<string> {
  return new Set([
    ...layoutAssetHashes(
      {
        clips: parts.tracks === undefined ? [] : savedElementClips(parts.tracks),
        scenes: parts.scenes,
        thumb: parts.thumb,
      },
      registry,
    ),
    ...(parts.tracks === undefined ? [] : timelineAssets(parts.tracks).map((a) => a.sha256)),
    ...thumbnailAssetHashes(parts.thumb),
  ]);
}

/** The ids of the styles outside the `builtin` namespace that the saved clips, the scenes and the thumbnail of `parts` use. */
export function packStyleIds(parts: Readonly<LayoutPresetParts>): Set<string> {
  const ids = new Set<string>();
  for (const clip of parts.tracks === undefined ? [] : savedElementClips(parts.tracks)) {
    ids.add(clip.styleId);
  }
  for (const kind of SCENE_KINDS) {
    for (const look of parts.scenes?.[kind] ?? []) ids.add(look.styleId);
  }
  if (parts.thumb !== undefined) ids.add(parts.thumb.styleId);
  return new Set([...ids].filter((id) => !id.startsWith('builtin:')));
}

/** Where the theme of a version 1 layout preset is pasted (see {@link legacyThemePaste}). */
export interface LegacyThemePaste {
  readonly theme: ComponentTheme;
  /** The element clips take it (the parts have no tracks). */
  readonly elements: boolean;
  /** The cards, the failure effect and the looks of new cards take it (no scenes in the parts). */
  readonly cards: boolean;
  /** The thumbnail takes it (the parts have no thumbnail). */
  readonly thumbnail: boolean;
}

/** Whether `parts` hold nothing but the theme of a version 1 file. */
export function holdsOnlyLegacyTheme(parts: Readonly<LayoutPresetParts>): boolean {
  return parts.theme !== undefined && Object.keys(parts).length === 1;
}

/** Whether `parts` have a part that carries a theme of its own. */
function hasThemedPart(parts: Readonly<LayoutPresetParts>): boolean {
  return parts.tracks !== undefined || parts.scenes !== undefined || parts.thumb !== undefined;
}

/**
 * Where the theme a version 1 layout preset leaves behind (see `LayoutPresetParts.theme`) is
 * pasted when `parts` are applied; null when it is not pasted at all. It goes with the parts that
 * carry a theme (the tracks, the scenes and the thumbnail) and with a file that holds nothing else;
 * a file applied for other parts only (the skin, the cursor…) leaves every theme of the project
 * as it is. Where it goes: the clips and the looks of the kinds the parts do not bring
 * themselves (the saved clips, the cards' looks and the thumbnail keep the themes saved with
 * them).
 */
export function legacyThemePaste(parts: Readonly<LayoutPresetParts>): LegacyThemePaste | null {
  const { theme } = parts;
  if (theme === undefined) return null;
  if (!hasThemedPart(parts) && !holdsOnlyLegacyTheme(parts)) return null;
  return {
    theme,
    elements: parts.tracks === undefined,
    cards: parts.scenes === undefined,
    thumbnail: parts.thumb === undefined,
  };
}

/**
 * `layoutPreset` with only those of `parts` it has, and only the files they still use (a copy that
 * shares nothing with it), and the legacy theme of a version 1 file when it goes with them (see
 * `legacyThemePaste`). The result passes `checkLayoutPreset` when `layoutPreset` does.
 */
export function layoutPresetWithParts(
  layoutPreset: Readonly<LayoutPreset>,
  parts: readonly LayoutPresetPart[],
  registry: StyleRegistry = BUILTIN_STYLES,
): LayoutPreset {
  const kept: LayoutPresetParts = {};
  for (const part of LAYOUT_PRESET_PARTS) {
    if (parts.includes(part) && Object.hasOwn(layoutPreset.parts, part)) {
      (kept as Record<string, unknown>)[part] = copyData(layoutPreset.parts[part]);
    }
  }
  // The theme of a version 1 file is not a part a user chooses. It stays only when it will be
  // used: with a part that carries a theme, or alone in the file (see `legacyThemePaste`).
  const { theme } = layoutPreset.parts;
  if (theme !== undefined && (hasThemedPart(kept) || holdsOnlyLegacyTheme(layoutPreset.parts))) {
    kept.theme = copyData(theme);
  }
  const used = partsAssetHashes(kept, registry);
  const packIds = packStyleIds(kept);
  return {
    format: layoutPreset.format,
    version: layoutPreset.version,
    ...(layoutPreset.shape === undefined ? {} : { shape: layoutPreset.shape }),
    manifest: { ...layoutPreset.manifest },
    parts: kept,
    assets: layoutPreset.assets
      .filter((asset) => used.has(asset.sha256))
      .map((asset) => ({ ...asset })),
    stylePacks: layoutPreset.stylePacks
      .filter((pack) => packIds.has(pack.id))
      .map((pack) => ({ ...pack })),
  };
}

/**
 * Makes the job's packs and files the ones its clips use after its cards were restyled: a pack only
 * the old looks used goes, and the files the new looks name must be among the job's (the layout
 * preset brings none), else a `RangeError` names the card and the file.
 */
function carryWhatCardsNeed(job: ExportJob, styles: StyleRegistry): void {
  const clips = styledClipsOf(job.timeline);
  const used = new Set(clips.map((clip) => clip.styleId));
  job.look.stylePacks = job.look.stylePacks.filter((pack) => used.has(pack.manifest.id));
  const needed = jobAssetHashes({ clips }, styles);
  const carried = new Set(job.look.assets.map((asset) => asset.sha256));
  for (const hash of needed) {
    if (carried.has(hash)) continue;
    const card = cardClipsOf(job.timeline).find((clip) =>
      jobAssetHashes({ clips: [clip] }, styles).has(hash),
    );
    throw new RangeError(
      `The ${card === undefined ? 'card' : `card ${card.name ?? card.scene}`} of the layout preset uses a file (${hash}) that the job does not carry.`,
    );
  }
  const sounds = new Set(
    job.timeline.audio.flatMap((track) =>
      track.clips.flatMap((clip) => (clip.kind === 'media' ? [clip.source.asset.sha256] : [])),
    ),
  );
  job.look.assets = job.look.assets.filter(
    (asset) => needed.has(asset.sha256) || sounds.has(asset.sha256),
  );
}

/**
 * `job` in the look of `layoutPreset`: each part the layout preset has takes the place of the job's
 * (the legacy theme, where it goes (see `legacyThemePaste`); each card clip's look and theme,
 * resolved against the application's styles and the packs the job carries; the skin and the
 * gameplay look, copied into every playfield clip and game sound clip and the source's intro
 * skip; Auto's cursor when Auto plays; the video settings (their size in the shape of the job's
 * time line) and the file name template); the parts it lacks are left as they are. The layout preset's tracks are not applied
 * here: the clips of the job's time line are cut to its play, so the job is made from the layout
 * preset's tracks to begin with (the page that makes the job applies them). `skinId` is the
 * library's skin of the layout preset's skin name (ignored when the layout preset has no skin
 * part).
 *
 * Throws a `RangeError` when the layout preset's frame rate is not the job's: the job's time line
 * is cut at its own frames, so the layout preset's video settings cannot replace the job's.
 */
export function applyLayoutPresetToJob(
  job: Readonly<ExportJob>,
  layoutPreset: Readonly<LayoutPreset>,
  skinId: string,
): ExportJob {
  const result = copyData(job) as ExportJob;
  const { parts } = layoutPreset;
  // A theme the layout preset has is pasted into the clips that take it: the legacy theme of a
  // version 1 file (see `legacyThemePaste`) into the clips the parts do not bring, and each look
  // of a card into the cards. The classic theme follows the accent of the export settings, which
  // the job already has, so it changes nothing, as when a layout preset is applied in the app.
  const take = (clip: { theme: ComponentTheme }, theme: Readonly<ComponentTheme>): void => {
    if (!sameData(theme, CLASSIC_THEME)) clip.theme = copyData(theme) as ComponentTheme;
  };
  const legacy = legacyThemePaste(parts);
  if (legacy !== null) {
    for (const clip of themedClipsOf(result.timeline)) {
      if (clip.kind === 'element' ? legacy.elements : legacy.cards) take(clip, legacy.theme);
    }
  }
  if (parts.scenes !== undefined) {
    // The packs the job carries are the ones its cards can be drawn in.
    const styles = jobStyles(result.look.stylePacks);
    const turns =
      shapeOfLayoutPreset(layoutPreset) === 'horizontal' && shapeOf(job.timeline) === 'vertical';
    const scenes = turns ? verticalScenes(parts.scenes, styles) : parts.scenes;
    const own = backgroundsOfCards(result.timeline);
    const darkening = darkeningBackgrounds(result.timeline);
    const pictures = result.timeline.video.flatMap(({ clips }) => clips);
    for (const kind of SCENE_KINDS) {
      const looks = scenes[kind];
      for (const [n, card] of orderedCardsOf(result.timeline, kind).entries()) {
        const { choice } = resolveSceneChoice(kind, looks[Math.min(n, looks.length - 1)]!, styles);
        card.styleId = choice.styleId;
        card.options = choice.options;
        layBehind(
          card,
          {
            own: pictures.find(({ id }) => id === own.get(card.id)),
            darkens: darkening.has(card.id),
            shape: shapeOf(result.timeline),
          },
          choice.behind,
          () => sceneStyleTiming(choice.styleId, result.look.stylePacks)!.background,
        );
        take(card, looks[Math.min(n, looks.length - 1)]!.theme);
      }
    }
    // The failure effect takes the theme of the results card, as in the app.
    const stamp = parts.scenes.results[0]?.theme;
    if (stamp !== undefined) {
      for (const clip of themedClipsOf(result.timeline))
        if (clip.kind === 'fail') take(clip, stamp);
    }
    carryWhatCardsNeed(result, styles);
    // The cards now have other looks: which of them draw a place is no longer what was recorded.
    delete result.placeCards;
  }
  if (parts.skin !== undefined) {
    // Each playfield and game sound clip takes a copy; the intro skip is the source's.
    result.timeline = withPlayfieldSeed(
      result.timeline,
      seedOfSkinPart(skinId, parts.skin.gameplay),
    );
    result.source.skipIntro = parts.skin.gameplay.skipIntro;
  }
  if (parts.cursor !== undefined && result.source.kind === 'auto') {
    result.source.cursor = copyData(parts.cursor.auto);
  }
  if (parts.export !== undefined) {
    const { fps } = parts.export.video;
    if (fps !== job.video.fps) {
      throw new RangeError(
        `The layout preset's frame rate (${fps} fps) is not the job's (${job.video.fps} fps), and the job's time line is cut at its own frames: make the job again with the layout preset.`,
      );
    }
    result.video = shapedVideo(copyData(parts.export.video), shapeOf(job.timeline));
    result.output.fileNameTemplate = parts.export.fileNameTemplate;
  }
  return result;
}

/**
 * The skin of `skins` (the library's) a layout preset's skin part names: the first of that name, or
 * else the first of that name in another case; null when there is none.
 */
export function skinByName<T extends Pick<SkinInfo, 'id' | 'name'>>(
  skins: readonly T[],
  name: string,
): T | null {
  const folded = name.toLowerCase();
  return (
    skins.find((skin) => skin.name === name) ??
    skins.find((skin) => skin.name.toLowerCase() === folded) ??
    null
  );
}
