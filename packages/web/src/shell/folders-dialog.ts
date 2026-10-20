/**
 * The osu! folders dialog: for osu! stable and osu! lazer, the folder the
 * app reads, whether it was found (or what is wrong), a button to choose
 * another folder, and the choice to detect it again or not read it at all.
 * When stable's Songs folder is missing, a row for choosing it. The dialog
 * follows the states while it is open.
 */

import type { IpcRequest, LocalSource, LocalSourceStatus } from '@ord/core';
import { el } from '../dom.ts';
import { call, onEvent } from '../library/ipc.ts';
import { openDialog } from '../ui/dialog.ts';
import { icon } from '../ui/icons.ts';
import { statusText } from './source-model.ts';

export interface FoldersDialogOptions {
  /** The states known when the dialog opens (it asks for them when null). */
  statuses: readonly LocalSourceStatus[] | null;
  onError(error: unknown): void;
}

function pathCode(path: string | null | undefined): HTMLElement {
  const text = path ?? '—';
  return el('code', { class: 'mono folder-row__path', text, attrs: { 'data-tip': text } });
}

/** Opens the dialog. */
export function openFoldersDialog(options: FoldersDialogOptions): void {
  let statuses: readonly LocalSourceStatus[] = options.statuses ?? [];
  const rows = el('div', { class: 'folder-rows' });
  const stop = onEvent(window.ord, 'sources.changed', ({ statuses: next }) => {
    statuses = next;
    render();
  });
  const { body, footer, close } = openDialog({
    title: 'osu! folder settings',
    name: 'osu-folders',
    onClose: stop,
  });
  const closeButton = el('button', { class: 'btn btn--primary', attrs: { type: 'button' } }, [
    'Close',
  ]);
  closeButton.addEventListener('click', close);
  footer.append(closeButton);
  body.append(
    rows,
    el('p', {
      class: 'folder-note',
      text: 'The app only reads these folders and never modifies their files.',
    }),
  );

  const configure = (request: IpcRequest<'sources.configure'>): void => {
    call('sources.configure', request)
      .then((status) => {
        statuses = statuses.map((entry) => (entry.source === status.source ? status : entry));
        render();
      })
      .catch(options.onError);
  };

  const pick = async (title: string): Promise<string | null> =>
    call('dialog.pickFolder', { title });

  function sourceRow(status: LocalSourceStatus): HTMLElement[] {
    const { source } = status;
    const change = el(
      'button',
      { class: 'btn btn--sm', attrs: { type: 'button', 'data-action': 'change' } },
      ['Change…'],
    );
    change.addEventListener('click', () => {
      void pick(`Choose the osu! ${source} folder`)
        .then((folder) => {
          if (folder !== null) configure({ source, mode: 'manual', path: folder });
        })
        .catch(options.onError);
    });
    const { text, ok } = statusText(status);
    const actions: HTMLElement[] = [];
    if (status.mode !== 'auto') {
      actions.push(
        linkButton('Detect automatically', 'auto', () => configure({ source, mode: 'auto' })),
      );
    }
    if (status.mode !== 'off') {
      actions.push(linkButton('Don’t read', 'off', () => configure({ source, mode: 'off' })));
    }
    const line = el('div', { class: `folder-row__status${ok ? ' is-ok' : ''}` }, [
      ok ? icon('check') : null,
      el('span', { text, attrs: { 'data-field': 'status' } }),
      ...actions,
    ]);
    const result: HTMLElement[] = [
      el('div', { class: 'folder-row', attrs: { 'data-folder': source } }, [
        el('b', { text: `osu! ${source}` }),
        pathCode(status.path),
        change,
      ]),
      line,
    ];
    if (source === 'stable' && (status.problem === 'songsMissing' || status.songsPath)) {
      result.push(songsRow(status));
    }
    return result;
  }

  function songsRow(status: LocalSourceStatus): HTMLElement {
    const change = el(
      'button',
      { class: 'btn btn--sm', attrs: { type: 'button', 'data-action': 'change-songs' } },
      ['Change…'],
    );
    change.addEventListener('click', () => {
      const root = status.path;
      if (root === null) return;
      void pick('Choose the Songs folder of osu! stable')
        .then((folder) => {
          if (folder !== null)
            configure({ source: 'stable', mode: 'manual', path: root, songsPath: folder });
        })
        .catch(options.onError);
    });
    change.disabled = status.path === null;
    return el('div', { class: 'folder-row', attrs: { 'data-folder': 'songs' } }, [
      el('b', { text: 'Songs' }),
      pathCode(status.songsPath ?? null),
      change,
    ]);
  }

  function render(): void {
    const order: LocalSource[] = ['stable', 'lazer'];
    rows.replaceChildren(
      ...order.flatMap((source) => {
        const status = statuses.find((entry) => entry.source === source);
        return status ? sourceRow(status) : [];
      }),
    );
  }

  render();
  if (options.statuses === null) {
    call('sources.status', {})
      .then((next) => {
        statuses = next;
        render();
      })
      .catch(options.onError);
  }
}

function linkButton(label: string, mode: string, onClick: () => void): HTMLElement {
  const button = el('button', {
    class: 'btn btn--ghost btn--sm',
    text: label,
    attrs: { type: 'button', 'data-mode': mode },
  });
  button.addEventListener('click', onClick);
  return button;
}
