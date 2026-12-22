/**
 * What the user does with a file the library points to instead of holding: relink it when it is
 * not where it was (the places it may be, or another file chosen; the other files that moved
 * with it are offered at once), use the changed file, copy it into the library, remove the link,
 * show it in the file manager. The main process does the work (and never writes to the
 * original); this asks, tells the user and has the library listed again.
 */

import type { MediaStatus, RelinkCandidate } from '@ord/core';
import {
  forgetAsset,
  knownAssets,
  linkStatus,
  refreshAssets,
} from '../../assets/asset-catalogue.ts';
import { el } from '../../dom.ts';
import { call } from '../../ipc.ts';
import { describeError } from '../../messages.ts';
import type { ToastKind } from '../../messages.ts';
import { openDialog } from '../../ui/dialog.ts';
import { showToast } from '../../ui/toast.ts';
import { trackImport } from '../../assets/import-jobs.ts';
import { askRemoval } from './library-removal.ts';
import type { RemovalProject } from './library-removal.ts';

/** What the actions need of the studio. */
export interface LinkActionsHost {
  toast(message: string, kind?: ToastKind): void;
}

/** Tells the user why a call failed. */
function failed(host: LinkActionsHost, error: unknown): void {
  host.toast(describeError(error), 'error');
}

/** Reads the library and the state of the linked files again (what the actions changed). */
async function refresh(): Promise<void> {
  await refreshAssets();
}

/** "Use the changed file": the file at the original's place is the linked file from now on. */
export async function useChangedFile(
  host: LinkActionsHost,
  key: string,
  name: string,
): Promise<void> {
  try {
    await call('media.acceptChange', { key });
    await refresh();
    host.toast(`${name} is used as it is now.`, 'success');
  } catch (error) {
    failed(host, error);
  }
}

/** "Copy into library": a copy of the original, which the link reads from then on (a job: it can take a while). */
export async function copyIntoLibrary(
  host: LinkActionsHost,
  key: string,
  name: string,
): Promise<void> {
  try {
    const { jobId } = await call('media.copyLinked', { key });
    trackImport({ jobId, name, kind: 'copy', copyOf: key, label: null }, (end) => {
      void refresh();
      if (end.error === null) host.toast(`${name} was copied into the library.`, 'success');
      else if (end.error.code === 'CANCELLED')
        host.toast(`The copy of ${name} was cancelled.`, 'info');
      else host.toast(`${name} could not be copied. ${end.error.message}`, 'error');
    });
  } catch (error) {
    failed(host, error);
  }
}

/** Forgets the links of `files` (each that fails is told); the keys of those removed. */
export async function forgetLinks(
  host: LinkActionsHost,
  files: readonly { key: string; name: string }[],
): Promise<string[]> {
  const removed: string[] = [];
  for (const file of files) {
    try {
      await call('media.removeLink', { key: file.key });
      forgetAsset(file.key);
      removed.push(file.key);
    } catch (error) {
      host.toast(`The link to ${file.name} could not be removed. ${describeError(error)}`, 'error');
    }
  }
  await refresh();
  return removed;
}

/**
 * "Remove link": forgets the registration after the confirmation every removal from the library
 * shares (the original is not touched; `project` is the open project it can also be taken out of).
 */
export async function removeLink(
  host: LinkActionsHost,
  project: RemovalProject | null,
  key: string,
  name: string,
): Promise<void> {
  const known = knownAssets().get(key);
  const copied = known?.copied === true;
  const answer = await askRemoval(
    'unlink',
    [{ sha256: key, name, linked: true, copied, onDisk: copied ? (known?.bytes ?? 0) : 0 }],
    project,
  );
  if (answer.status === 'failed') {
    host.toast(answer.message, 'error');
    return;
  }
  if (answer.status === 'cancelled') return;
  const { removed, problem } = await answer.carryOut(() => forgetLinks(host, [{ key, name }]));
  if (problem !== null) host.toast(problem, 'error');
  else if (removed.length === 1) host.toast(`The link to ${name} was removed.`, 'success');
}

/** Shows the file in the system's file manager. */
export async function showFile(host: LinkActionsHost, key: string): Promise<void> {
  try {
    await call('media.showFile', { key });
  } catch (error) {
    failed(host, error);
  }
}

/** The linked files that are offline now, other than `except`. */
function otherOffline(except: string): string[] {
  return [...knownAssets().values()]
    .filter((asset) => asset.linked === true && asset.sha256 !== except)
    .filter((asset) => linkStatus(asset.sha256)?.state === 'offline')
    .map((asset) => asset.sha256);
}

/** Relinks each of `found` (each that fails is told), then says how many were. Never rejects. */
export async function relinkAll(
  host: LinkActionsHost,
  found: readonly { key: string; token: string }[],
): Promise<void> {
  let relinked = 0;
  for (const { key, token } of found) {
    try {
      await call('media.relink', { key, token });
      relinked++;
    } catch (error) {
      const name = knownAssets().get(key)?.name ?? 'A file';
      host.toast(`${name} could not be relinked. ${describeError(error)}`, 'error');
    }
  }
  await refresh().catch((error: unknown) => failed(host, error));
  if (relinked > 0) {
    host.toast(`${relinked === 1 ? '1 file' : `${relinked} files`} relinked.`, 'success');
  }
}

/** After a relink: the other offline files that are in the folder it went to are offered together. */
async function offerOthers(host: LinkActionsHost, key: string): Promise<void> {
  const found: { key: string; token: string }[] = [];
  for (const other of otherOffline(key)) {
    try {
      const same = (await call('media.relinkCandidates', { key: other })).find(
        (entry) => entry.same,
      );
      if (same !== undefined) found.push({ key: other, token: same.token });
    } catch {
      // Not offered: the user can relink it by hand.
    }
  }
  if (found.length === 0) return;
  const label =
    found.length === 1
      ? 'Relink 1 more file found in the same folder'
      : `Relink ${found.length} more files found in the same folder`;
  showToast(label, 'info', {
    durationMs: 15_000,
    action: {
      label: 'Relink',
      run: () => {
        void relinkAll(host, found);
      },
    },
  });
}

/** One candidate's row of the relink dialog: where it is, whether it is the same file, and the button. */
function candidateRow(
  candidate: RelinkCandidate,
  relink: (candidate: RelinkCandidate) => void,
): HTMLElement {
  const button = el('button', {
    class: candidate.same ? 'btn btn--sm btn--primary' : 'btn btn--sm btn--danger',
    text: candidate.same ? 'Relink' : 'Relink anyway',
    attrs: { type: 'button', 'data-action': 'relink-to' },
  });
  button.addEventListener('click', () => relink(candidate));
  return el(
    'div',
    {
      class: `studio-relink__row${candidate.same ? '' : ' studio-relink__row--other'}`,
      attrs: { 'data-candidate': candidate.same ? 'same' : 'other' },
    },
    [
      el('div', {}, [
        el('div', { class: 'studio-relink__path', text: candidate.displayPath }),
        el('div', { class: 'studio-relink__note', text: candidate.note }),
      ]),
      button,
    ],
  );
}

/**
 * The relink dialog for the linked file `key`: the places it may be (each compared with the file
 * linked: the same file, or only like it) and "Choose another file…". Resolves when it closes.
 */
export async function relink(host: LinkActionsHost, key: string, name: string): Promise<void> {
  let candidates: RelinkCandidate[] = [];
  try {
    candidates = await call('media.relinkCandidates', { key });
  } catch (error) {
    failed(host, error);
    return;
  }
  const { body, footer, close } = openDialog({
    title: `Relink ${name}`,
    name: 'relink',
    size: 'md',
  });
  const status: MediaStatus | null = linkStatus(key);
  const done = async (candidate: RelinkCandidate): Promise<void> => {
    try {
      await call('media.relink', { key, token: candidate.token });
      close();
      await refresh();
      host.toast(`${name} is linked to ${candidate.displayPath}.`, 'success');
      await offerOthers(host, key);
    } catch (error) {
      failed(host, error);
    }
  };
  const list = el('div', { class: 'studio-relink', attrs: { 'data-part': 'candidates' } });
  const draw = (): void => {
    list.replaceChildren(
      ...(candidates.length === 0
        ? [
            el('p', {
              class: 'faint',
              text: 'The file was not found in the places it may have moved to. Choose where it is.',
            }),
          ]
        : candidates.map((candidate) => candidateRow(candidate, (chosen) => void done(chosen)))),
    );
  };
  draw();
  body.append(el('p', { text: status?.note ?? 'The original is not where it was linked.' }));
  if (status?.displayPath != null) {
    body.append(
      el('p', { class: 'studio-relink__path faint', text: `It was at ${status.displayPath}` }),
    );
  }
  body.append(list);
  const choose = el('button', {
    class: 'btn',
    text: 'Choose another file…',
    attrs: { type: 'button', 'data-action': 'choose-file' },
  });
  choose.addEventListener('click', () => {
    void (async () => {
      try {
        const picked = await call('dialog.pickRelink', { key });
        if (picked === null) return;
        candidates = [
          picked,
          ...candidates.filter((entry) => entry.displayPath !== picked.displayPath),
        ];
        draw();
      } catch (error) {
        failed(host, error);
      }
    })();
  });
  const cancel = el('button', {
    class: 'btn',
    text: 'Close',
    attrs: { type: 'button', 'data-action': 'cancel' },
  });
  cancel.addEventListener('click', close);
  footer.append(choose, cancel);
}
