/**
 * What the Media tab lists: the project's media list, then the files the project uses without
 * having listed them (a picture a layout preset brought, a sound file on the time line), each
 * once, with how much of the project uses it.
 */

import { SOUND_TYPES, VIDEO_TYPES, jobAssetHashes, thumbnailAssetHashes } from '@ord/core';
import type { AssetInfo, AssetRef } from '@ord/core';
import { assetUses, styledClipsOf, timelineAssets } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { assetName, hasAsset, knownAssets } from '../../assets/asset-catalogue.ts';
import { plural } from '../../text-format.ts';
import { THUMBNAIL_PICTURE_TYPES } from '../../thumbnail/source-data.ts';
import type { StudioProject } from '../../project/project.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';

/** The parts of a project the Media tab reads (the cards name files by their options). */
export type MediaProject = Pick<StudioProject, 'timeline' | 'media'>;

/**
 * The files the element clips and the card clips name, then the files the time line's
 * sound clips play, in the order they come, each once. A file the library does not know is a
 * picture named by its hash (a sound clip's file: as the clip names it), so that it is listed as
 * missing.
 */
function usedFiles(
  timeline: Pick<EditTimeline, 'audio' | 'video'>,
  assets: ReadonlyMap<string, AssetInfo>,
  nameOf: (sha256: string) => string,
): AssetRef[] {
  const used: AssetRef[] = [];
  const seen = new Set<string>();
  const add = (ref: AssetRef): void => {
    if (seen.has(ref.sha256)) return;
    seen.add(ref.sha256);
    used.push(ref);
  };
  for (const clip of styledClipsOf(timeline)) {
    for (const sha256 of jobAssetHashes({ clips: [clip] }, currentStyles())) {
      const known = assets.get(sha256);
      add({ sha256, type: known?.type ?? 'png', name: known?.name ?? nameOf(sha256) });
    }
  }
  for (const sound of timelineAssets(timeline)) add(sound);
  return used;
}

/**
 * The files of the Media tab: the project's media list in its order, then the files the project
 * uses that it does not list. A listed file is shown by what the library knows of it (its kind,
 * its current name), else by what the list kept.
 */
export function mediaRows(
  project: MediaProject,
  assets: ReadonlyMap<string, AssetInfo>,
  nameOf: (sha256: string) => string,
): AssetRef[] {
  const rows = new Map<string, AssetRef>();
  for (const listed of project.media) {
    const known = assets.get(listed.sha256);
    rows.set(
      listed.sha256,
      known === undefined ? listed : { ...listed, type: known.type, name: known.name },
    );
  }
  for (const used of usedFiles(project.timeline, assets, nameOf)) {
    if (!rows.has(used.sha256)) rows.set(used.sha256, used);
  }
  return [...rows.values()];
}

/** What kind of file a file of `type` is, as the Media tab says it. */
export function mediaKind(type: AssetRef['type']): 'Picture' | 'Video' | 'Sound' {
  if ((SOUND_TYPES as readonly string[]).includes(type)) return 'Sound';
  return (VIDEO_TYPES as readonly string[]).includes(type) ? 'Video' : 'Picture';
}

/** How much of the project uses a file. */
export interface MediaUse {
  readonly clips: number;
  /** The card clips that have an option that names it. */
  readonly cards: number;
  /** The clips that show it as a picture of their player. */
  readonly pictures: number;
}

/** The clips and cards of `project` that use the file `sha256`. */
export function mediaUse(project: MediaProject, sha256: string): MediaUse {
  const { clips, cards, pictures } = assetUses(project.timeline, sha256, currentStyles());
  return { clips: clips.length, cards: cards.length, pictures: pictures.length };
}

/** "2 clips · 1 card"; "Not used yet" for a file nothing of the project uses. */
export function useText(use: MediaUse): string {
  const parts = [
    use.clips > 0 ? plural(use.clips, 'clip') : null,
    use.cards > 0 ? plural(use.cards, 'card') : null,
    use.pictures > 0 ? plural(use.pictures, 'player picture') : null,
  ].filter((part) => part !== null);
  return parts.length === 0 ? 'Not used yet' : parts.join(' · ');
}

/** The same with the thumbnail, which is no clip. */
export function projectUseText(
  project: MediaProject & Pick<StudioProject, 'thumbnail'>,
  sha256: string,
): string {
  const use = mediaUse(project, sha256);
  if (!thumbnailAssetHashes(project.thumbnail).has(sha256)) return useText(use);
  return use.clips + use.cards + use.pictures === 0 ? 'Thumbnail' : `${useText(use)} · Thumbnail`;
}

/** The pictures of the project a thumbnail can show, as the Media tab lists them. */
export function projectPictures(project: MediaProject): AssetRef[] {
  return mediaRows(project, knownAssets(), assetName).filter(
    ({ sha256, type }) =>
      hasAsset(sha256) && (THUMBNAIL_PICTURE_TYPES as readonly string[]).includes(type),
  );
}
