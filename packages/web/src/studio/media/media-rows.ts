/**
 * What the Media tab lists: the project's media list, then the files the project uses without
 * having listed them (a picture a layout preset brought, a sound file on the time line), each
 * once, with how much of the project uses it.
 */

import { SOUND_TYPES, VIDEO_TYPES, jobAssetHashes } from '@ord/core';
import type { AssetInfo, AssetRef, VideoLayout } from '@ord/core';
import { assetUses, timelineAssets } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { countOf } from '../../messages.ts';
import type { StudioProject } from '../../project/project.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';

/** The parts of a project the Media tab reads (the scenes' cards name files by their options). */
export type MediaProject = Pick<StudioProject, 'layout' | 'timeline' | 'media'> &
  Partial<Pick<StudioProject, 'scenes'>>;

/**
 * The files the layout's elements and the scenes' cards name, then the files the time line's
 * sound clips play, in the order they come, each once. A file the library does not know is a
 * picture named by its hash (a sound clip's file: as the clip names it), so that it is listed as
 * missing.
 */
function usedFiles(
  layout: Readonly<VideoLayout>,
  scenes: NonNullable<MediaProject['scenes']> | undefined,
  timeline: Pick<EditTimeline, 'audio'>,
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
  const named = [
    ...layout.elements.map((element) => ({ layout: { elements: [element] } })),
    ...(scenes === undefined ? [] : [{ scenes }]),
  ];
  for (const users of named) {
    for (const sha256 of jobAssetHashes(users, currentStyles())) {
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
  for (const used of usedFiles(project.layout, project.scenes, project.timeline, assets, nameOf)) {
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
  readonly elements: number;
  /** The scenes whose cards have an option that names it. */
  readonly cards: number;
}

/** The clips, elements and cards of `project` that use the file `sha256`. */
export function mediaUse(project: MediaProject, sha256: string): MediaUse {
  const { clips, elements, scenes } = assetUses(
    project.layout,
    project.timeline,
    sha256,
    currentStyles(),
    project.scenes,
  );
  return { clips: clips.length, elements: elements.length, cards: scenes.length };
}

/** "2 clips · 1 element · 1 card"; "Not used yet" for a file nothing of the project uses. */
export function useText(use: MediaUse): string {
  const parts = [
    use.clips > 0 ? countOf(use.clips, 'clip') : null,
    use.elements > 0 ? countOf(use.elements, 'element') : null,
    use.cards > 0 ? countOf(use.cards, 'card') : null,
  ].filter((part) => part !== null);
  return parts.length === 0 ? 'Not used yet' : parts.join(' · ');
}
