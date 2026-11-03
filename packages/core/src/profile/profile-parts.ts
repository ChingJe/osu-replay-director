/**
 * Parts of a style profile: a profile cut down to the parts a user chose to export or import,
 * with only the files those parts still use, and the job of a video in a profile's look (the
 * command line's `--profile`).
 */

import type { SkinInfo } from '../api-library.ts';
import type { ExportJob } from '../export/job.ts';
import { copyData } from '../field-checks.ts';
import { resolveSceneLooks, sceneChoices } from '../scenes/scene-styles.ts';
import { BUILTIN_STYLES } from '../styles/builtin-styles.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { timelineAssets } from '../edit/media-assets.ts';
import { layoutAssetHashes } from '../layout/layout-assets.ts';
import { thumbnailAssetHashes } from '../thumbnail/check-design.ts';
import { PROFILE_PARTS } from './profile.ts';
import type { Profile, ProfilePart, ProfileParts } from './profile.ts';

/**
 * The hashes of the files `parts` name: those the layout's elements name (see
 * `layoutAssetHashes`), the sound files of the saved tracks and the pictures of the thumbnail.
 */
export function partsAssetHashes(
  parts: Readonly<ProfileParts>,
  registry: StyleRegistry = BUILTIN_STYLES,
): Set<string> {
  return new Set([
    ...layoutAssetHashes(parts.layout, registry),
    ...(parts.tracks === undefined ? [] : timelineAssets(parts.tracks).map((a) => a.sha256)),
    ...thumbnailAssetHashes(parts.thumb),
  ]);
}

/**
 * `profile` with only those of `parts` it has, and only the files they still use (a copy that
 * shares nothing with it). The tracks go only with the layout they show the elements of. The
 * result passes `checkProfile` when `profile` does.
 */
export function profileWithParts(
  profile: Readonly<Profile>,
  parts: readonly ProfilePart[],
  registry: StyleRegistry = BUILTIN_STYLES,
): Profile {
  const kept: ProfileParts = {};
  for (const part of PROFILE_PARTS) {
    if (parts.includes(part) && Object.hasOwn(profile.parts, part)) {
      (kept as Record<string, unknown>)[part] = copyData(profile.parts[part]);
    }
  }
  if (kept.layout === undefined) delete kept.tracks;
  const used = partsAssetHashes(kept, registry);
  return {
    format: profile.format,
    version: profile.version,
    manifest: { ...profile.manifest },
    parts: kept,
    assets: profile.assets.filter((asset) => used.has(asset.sha256)).map((asset) => ({ ...asset })),
  };
}

/**
 * `job` in the look of `profile`: each part the profile has takes the place of the job's (the
 * theme and scenes resolved against the application's styles; the skin, as `skinId`, and the
 * gameplay look; Auto's cursor when Auto plays; the video and audio settings and the file name
 * template); the parts it lacks are left as they are. The profile's layout and time line are not
 * applied here: the clips of the job's time line refer to its layout and its play, so the job is
 * made in the profile's layout and time line to begin with (the page that makes the job applies
 * them). `skinId` is the library's skin of the profile's skin name (ignored when the profile has
 * no skin part).
 *
 * Throws a `RangeError` when the profile's frame rate is not the job's: the job's time line is
 * cut at its own frames, so the profile's video settings cannot replace the job's.
 */
export function applyProfileToJob(
  job: Readonly<ExportJob>,
  profile: Readonly<Profile>,
  skinId: string,
): ExportJob {
  const result = copyData(job) as ExportJob;
  const { parts } = profile;
  if (parts.theme !== undefined) result.look.theme = copyData(parts.theme);
  if (parts.scenes !== undefined) {
    result.look.scenes = resolveSceneLooks(sceneChoices(parts.scenes), BUILTIN_STYLES).scenes;
  }
  if (parts.skin !== undefined) {
    result.look.skinId = skinId;
    result.look.gameplay = { ...parts.skin.gameplay };
  }
  if (parts.cursor !== undefined && result.source.kind === 'auto') {
    result.source.cursor = copyData(parts.cursor.auto);
  }
  if (parts.export !== undefined) {
    const { fps } = parts.export.video;
    if (fps !== job.video.fps) {
      throw new RangeError(
        `The profile's frame rate (${fps} fps) is not the job's (${job.video.fps} fps), and the job's time line is cut at its own frames: make the job again with the profile.`,
      );
    }
    result.video = copyData(parts.export.video);
    result.audio = { ...parts.export.audio };
    result.output.fileNameTemplate = parts.export.fileNameTemplate;
  }
  return result;
}

/**
 * The skin of `skins` (the library's) a profile's skin part names: the first of that name, or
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
