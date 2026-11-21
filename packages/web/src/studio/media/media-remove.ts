/**
 * Taking a file out of the project from the Media tab: the elements that name it and the clips
 * that use it go with it (see `removeAssetUses`), after the user has been told which, as one step
 * of the history that also drops the file from the media list. The file stays in the library and
 * in the other projects.
 */

import { removeAssetUses } from '@ord/core/edit';
import type { AssetClipUse, AssetUses } from '@ord/core/edit';
import type { AssetRef } from '@ord/core';
import { knownAssets } from '../../assets/asset-catalogue.ts';
import { el } from '../../dom.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { confirmDialog } from '../../ui/confirm-dialog.ts';
import { UNDO_OFFER_MS, showToast } from '../../ui/toast.ts';
import { withoutMedia } from './media-list.ts';
import { useText } from './media-rows.ts';
import { BEATMAP_VIDEO_COMES_BACK } from './removal-model.ts';
import type { StudioProject } from '../../project/project.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { formatSeconds } from '../../ui/time-format.ts';
import { sceneName } from '../timeline/labels.ts';

/** The parts of a project a removal changes. */
type Removable = Pick<StudioProject, 'layout' | 'timeline' | 'media' | 'scenes'>;

/** The project with the file `sha256` taken out of it, and what that took along. */
export type ProjectWithout =
  | {
      readonly ok: true;
      readonly change: Removable;
      readonly uses: AssetUses;
      /** Whether the layout or a card changed (an element went, an option was emptied): the look is then edited. */
      readonly layoutChanged: boolean;
    }
  | { readonly ok: false; readonly reason: string };

/**
 * `project` without the file `sha256`: its uses (see `removeAssetUses`) and its place in the
 * media list.
 */
export function projectWithout(project: Removable, sha256: string): ProjectWithout {
  const removal = removeAssetUses(
    project.layout,
    project.timeline,
    sha256,
    currentStyles(),
    project.scenes,
  );
  if (!removal.ok) return removal;
  const scenes =
    removal.uses.scenes.length === 0 ? project.scenes : (removal.scenes as Removable['scenes']);
  return {
    ok: true,
    change: {
      layout: removal.layout,
      timeline: removal.timeline,
      scenes,
      media: withoutMedia(project.media, sha256),
    },
    uses: removal.uses,
    layoutChanged: removal.layout !== project.layout || scenes !== project.scenes,
  };
}

/** `0:12–0:20`. */
function range(use: AssetClipUse): string {
  return `${formatSeconds(use.start)}–${formatSeconds(use.end)}`;
}

/** The rows of what a removal takes along: each clip with its track and time, each element. */
function usesList(uses: AssetUses): HTMLElement {
  return el('ul', { class: 'studio-removal', attrs: { 'data-removal-list': '' } }, [
    ...uses.clips.map((use) =>
      el('li', {}, [
        el('b', { text: use.trackName === '' ? use.track : `${use.track} · ${use.trackName}` }),
        el('span', { text: `${use.kind === 'video' ? 'clip' : 'sound'} · ${range(use)}` }),
      ]),
    ),
    ...uses.elements.map((element) =>
      el('li', {}, [el('b', { text: element.name }), el('span', { text: 'element' })]),
    ),
    ...uses.scenes.map((use) =>
      el('li', {}, [
        el('b', { text: sceneName(use.kind) }),
        el('span', { text: 'card · the option is emptied' }),
      ]),
    ),
  ]);
}

/** Tells what removing `asset` takes along; resolves to whether the user agreed. */
function confirmRemoval(
  asset: AssetRef,
  uses: AssetUses,
  thumbnail: boolean,
  beatmapVideo: boolean,
): Promise<boolean> {
  const items = uses.clips.length + uses.elements.length + uses.scenes.length;
  const note = thumbnail ? el('p', { class: 'faint', text: 'The thumbnail still uses it.' }) : null;
  return confirmDialog({
    title: `Remove “${asset.name}” from this project?`,
    name: 'media-remove',
    size: 'md',
    body: [
      el('p', {}, [
        'This also removes ',
        el('b', {
          text: useText({
            clips: uses.clips.length,
            elements: uses.elements.length,
            cards: uses.scenes.length,
          }),
        }),
        ' that use it:',
      ]),
      usesList(uses),
      ...(note === null ? [] : [note]),
      ...(beatmapVideo ? [el('p', { class: 'faint', text: BEATMAP_VIDEO_COMES_BACK })] : []),
      el('p', {
        class: 'faint',
        text: 'The file stays in your library and in other projects. You can undo this with Ctrl+Z.',
      }),
    ],
    confirmLabel: `Remove and ${items} item${items === 1 ? '' : 's'}`,
  });
}

/** Whether the project's thumbnail names the file (it keeps its own design: it is not changed). */
function thumbnailUses(project: StudioProject, sha256: string): boolean {
  return JSON.stringify(project.thumbnail).includes(sha256);
}

/** What taking several files out of the project at once takes along, or why it cannot. */
export type ProjectWithoutAll =
  | {
      readonly ok: true;
      readonly change: Removable;
      /** How many clips, elements and cards use the files, over all of them. */
      readonly uses: { readonly clips: number; readonly elements: number; readonly cards: number };
      readonly layoutChanged: boolean;
    }
  | { readonly ok: false; readonly reason: string };

/** `project` without each of the files `keys`, as one change (see {@link projectWithout}). */
export function projectWithoutAll(project: Removable, keys: readonly string[]): ProjectWithoutAll {
  let now = project;
  let clips = 0;
  let elements = 0;
  let cards = 0;
  for (const key of keys) {
    const step = projectWithout(now, key);
    if (!step.ok) return step;
    now = step.change;
    clips += step.uses.clips.length;
    elements += step.uses.elements.length;
    cards += step.uses.scenes.length;
  }
  return {
    ok: true,
    change: now,
    uses: { clips, elements, cards },
    layoutChanged: now.layout !== project.layout || now.scenes !== project.scenes,
  };
}

/** The step the removal of `assets` makes in the history. */
const removalLabel = (assets: readonly Pick<AssetRef, 'sha256' | 'name'>[]): string =>
  assets.length === 1
    ? `Remove ‘${assets[0]!.name}’ from the project`
    : `Remove ${assets.length} files from the project`;

/**
 * Removes `assets` from the project as one step without asking (the caller has told the user
 * what goes along); null when they were, else why they were not (a locked track holds a clip to
 * delete). An empty list makes no step.
 */
export function commitRemoval(
  state: StudioState,
  assets: readonly Pick<AssetRef, 'sha256' | 'name'>[],
): string | null {
  // Nothing to take out (every file operation failed): no step, not an empty one in the history.
  if (assets.length === 0) return null;
  const now = projectWithoutAll(
    state.committed,
    assets.map((asset) => asset.sha256),
  );
  if (!now.ok) {
    return `${now.reason}: unlock it to remove ${assets.length === 1 ? `“${assets[0]!.name}”` : 'the files'}.`;
  }
  state.commit(now.change, removalLabel(assets), now.layoutChanged);
  return null;
}

/**
 * Removes `asset` from the project as one step (the elements and clips that use it, and its place
 * in the media list), after the user has been told what goes along when anything does. A refusal
 * (a locked track holds a clip to delete) is told. The toast it ends with offers to undo it.
 * Resolves to whether the file was removed; never rejects.
 */
export async function removeFromProject(state: StudioState, asset: AssetRef): Promise<boolean> {
  const first = projectWithout(state.committed, asset.sha256);
  if (!first.ok) {
    showToast(`${first.reason}: unlock it to remove “${asset.name}”.`, 'error');
    return false;
  }
  const { uses } = first;
  const beatmapVideo = knownAssets().get(asset.sha256)?.beatmapVideo !== undefined;
  if (uses.clips.length + uses.elements.length + uses.scenes.length > 0) {
    if (
      !(await confirmRemoval(
        asset,
        uses,
        thumbnailUses(state.committed, asset.sha256),
        beatmapVideo,
      ))
    ) {
      return false;
    }
  }
  // What the project is now (it was not edited while the dialog was open, but it is read again).
  const problem = commitRemoval(state, [asset]);
  if (problem !== null) {
    showToast(problem, 'error');
    return false;
  }
  const made = state.undoStep;
  showToast(
    `Removed “${asset.name}” from the project${beatmapVideo ? `. ${BEATMAP_VIDEO_COMES_BACK}` : ''}`,
    'info',
    {
      durationMs: UNDO_OFFER_MS,
      action: {
        label: 'Undo',
        // Only the step this made: after other edits Undo would take back something else.
        run: () => {
          if (state.undoStep === made) state.undo();
          else showToast('That step is not the last one any more, so Undo leaves it.', 'info');
        },
      },
    },
  );
  return true;
}
