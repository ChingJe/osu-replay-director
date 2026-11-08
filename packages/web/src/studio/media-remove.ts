/**
 * Taking a file out of the project from the Media tab: the elements that name it and the clips
 * that use it go with it (see `removeAssetUses`), after the user has been told which, as one step
 * of the history that also drops the file from the media list. The file stays in the library and
 * in the other projects.
 */

import { removeAssetUses } from '@ord/core/edit';
import type { AssetClipUse, AssetUses } from '@ord/core/edit';
import type { AssetRef } from '@ord/core';
import { el } from '../dom.ts';
import { openDialog } from '../ui/dialog.ts';
import { showToast } from '../ui/toast.ts';
import { withoutMedia } from './media-list.ts';
import { useText } from './media-rows.ts';
import type { StudioProject } from './project.ts';
import type { StudioState } from './studio-state.ts';
import { formatSeconds } from './timeline/labels.ts';

/** How long the toast that offers to undo a removal stays, ms. */
const UNDO_TOAST_MS = 6000;

/** The project with the file `sha256` taken out of it, and what that took along. */
export type ProjectWithout =
  | {
      readonly ok: true;
      readonly change: Pick<StudioProject, 'layout' | 'timeline' | 'media'>;
      readonly uses: AssetUses;
      /** Whether the layout changed (an element went): the look is then edited. */
      readonly layoutChanged: boolean;
    }
  | { readonly ok: false; readonly reason: string };

/** `project` without the file `sha256`: its uses (see `removeAssetUses`) and its place in the media list. */
export function projectWithout(
  project: Pick<StudioProject, 'layout' | 'timeline' | 'media'>,
  sha256: string,
): ProjectWithout {
  const removal = removeAssetUses(project.layout, project.timeline, sha256);
  if (!removal.ok) return removal;
  return {
    ok: true,
    change: {
      layout: removal.layout,
      timeline: removal.timeline,
      media: withoutMedia(project.media, sha256),
    },
    uses: removal.uses,
    layoutChanged: removal.layout !== project.layout,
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
  ]);
}

/** Tells what removing `asset` takes along; resolves to whether the user agreed. */
function confirmRemoval(asset: AssetRef, uses: AssetUses, thumbnail: boolean): Promise<boolean> {
  return new Promise((resolve) => {
    let agreed = false;
    const dialog = openDialog({
      title: `Remove “${asset.name}” from this project?`,
      name: 'media-remove',
      size: 'md',
      onClose: () => resolve(agreed),
    });
    const items = uses.clips.length + uses.elements.length;
    const note = thumbnail
      ? el('p', { class: 'faint', text: 'The thumbnail still uses it.' })
      : null;
    dialog.body.append(
      el('p', {}, [
        'This also removes ',
        el('b', { text: useText({ clips: uses.clips.length, elements: uses.elements.length }) }),
        ' that use it:',
      ]),
      usesList(uses),
      ...(note === null ? [] : [note]),
      el('p', {
        class: 'faint',
        text: 'The file stays in your library and in other projects. You can undo this with Ctrl+Z.',
      }),
    );
    const cancel = el('button', {
      class: 'btn',
      text: 'Cancel',
      attrs: { type: 'button', 'data-action': 'cancel' },
    });
    const confirm = el('button', {
      class: 'btn btn--danger',
      text: `Remove and ${items} item${items === 1 ? '' : 's'}`,
      attrs: { type: 'button', 'data-action': 'confirm' },
    });
    cancel.addEventListener('click', () => dialog.close());
    confirm.addEventListener('click', () => {
      agreed = true;
      dialog.close();
    });
    dialog.footer.append(cancel, confirm);
    cancel.focus();
  });
}

/** Whether the project's thumbnail names the file (it keeps its own design: it is not changed). */
function thumbnailUses(project: StudioProject, sha256: string): boolean {
  return JSON.stringify(project.thumbnail).includes(sha256);
}

/** The step the removal of `asset` makes in the history. */
const removalLabel = (asset: AssetRef): string => `Remove ‘${asset.name}’ from the project`;

/**
 * Removes `asset` from the project as one step without asking (the caller has told the user what
 * goes along); null when it was, else why it was not (a locked track holds a clip to delete).
 */
export function commitRemoval(state: StudioState, asset: AssetRef): string | null {
  const now = projectWithout(state.committed, asset.sha256);
  if (!now.ok) return `${now.reason}: unlock it to remove “${asset.name}”.`;
  state.commit(now.change, removalLabel(asset), now.layoutChanged);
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
  if (uses.clips.length + uses.elements.length > 0) {
    if (!(await confirmRemoval(asset, uses, thumbnailUses(state.committed, asset.sha256)))) {
      return false;
    }
  }
  // What the project is now (it was not edited while the dialog was open, but it is read again).
  const problem = commitRemoval(state, asset);
  if (problem !== null) {
    showToast(problem, 'error');
    return false;
  }
  const label = removalLabel(asset);
  showToast(`Removed “${asset.name}” from the project`, 'info', {
    durationMs: UNDO_TOAST_MS,
    action: {
      label: 'Undo',
      // Only the step this made: after other edits Undo would take back something else.
      run: () => {
        if (state.undoLabel === label) state.undo();
      },
    },
  });
  return true;
}
