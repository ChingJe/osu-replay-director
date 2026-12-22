/**
 * The project's media list: the files the user put in the project (the Media tab's import, the
 * files added to the time line), in the order they came, each once. The list only names files
 * of the library; it does not copy them. What the project uses without having listed (a layout
 * preset's picture) shows in the Media tab as well (see `media-rows.ts`).
 */

import { MAX_ASSETS } from '@ord/core';
import type { AssetInfo, AssetRef } from '@ord/core';
import type { LaterEdit, LaterStatus } from './later-edit.ts';
import type { StudioState } from './studio-state.ts';
import type { ToastKind } from '../messages.ts';

/**
 * `media` with `added` after it (a file it has already stays where it is); null when the list
 * would hold more than {@link MAX_ASSETS} files.
 */
export function withMedia(
  media: readonly AssetRef[],
  added: readonly AssetRef[],
): AssetRef[] | null {
  const have = new Set(media.map((asset) => asset.sha256));
  const next = [...media];
  for (const asset of added) {
    if (have.has(asset.sha256)) continue;
    have.add(asset.sha256);
    next.push({ sha256: asset.sha256, type: asset.type, name: asset.name });
  }
  return next.length > MAX_ASSETS ? null : next;
}

/** `media` without the file `sha256`. */
export function withoutMedia(media: readonly AssetRef[], sha256: string): AssetRef[] {
  return media.filter((asset) => asset.sha256 !== sha256);
}

/** What is said when a file does not fit in the list. */
export const MEDIA_FULL = `A project lists at most ${MAX_ASSETS} files.`;

/**
 * Puts a file the library just got in the media list of the project `work` began for, once the
 * user's edit in progress has ended; tells where that project is: only `here` was it changed.
 */
export async function putInProjectLater(
  work: LaterEdit,
  asset: Readonly<AssetInfo>,
  toast: (message: string, kind?: ToastKind) => void,
): Promise<LaterStatus> {
  const ready = await work.ready();
  if (ready === 'here') putInProject(work.state, asset, toast);
  return ready;
}

/** Puts a file the library just got in the project's media list, as one step; `toast` tells when the list is full. */
export function putInProject(
  state: StudioState,
  asset: Readonly<AssetInfo>,
  toast: (message: string, kind?: ToastKind) => void,
): void {
  const base = state.committed;
  const media = withMedia(base.media, [
    { sha256: asset.sha256, type: asset.type, name: asset.name },
  ]);
  if (media === null) {
    toast(MEDIA_FULL, 'error');
    return;
  }
  if (media.length === base.media.length) return;
  state.commit({ media }, `Add ${asset.name} to the project`);
}
