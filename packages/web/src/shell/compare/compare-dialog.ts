import { clockRate } from '@ord/core';
import type { ReplayInfo } from '@ord/core';
import { el } from '../../dom.ts';
import { call, onLibraryChanged } from '../../ipc.ts';
import type { IndexedReplay } from '../../library/library-index.ts';
import { describeError } from '../../messages.ts';
import { openDialog } from '../../ui/dialog.ts';
import { rowKey } from '../../ui/list-keys.ts';
import { showToast } from '../../ui/toast.ts';
import { tellImported, videoQuestion } from '../import/import-files.ts';
import type { ImportSettings } from '../import/import-files.ts';
import { replayTable } from '../lists/replay-rows.ts';
import { ApiAccess } from '../online/api-access.ts';
import { openScoreLinkDialog } from '../online/score-link-dialog.ts';
import { hashOf, opponentsOf, speedText } from './opponents.ts';
import type { LibraryLists, Opponent } from './opponents.ts';

export interface CompareDialogOptions {
  readonly title: string;
  /** What the button that takes the chosen replay says, and what it says while that goes on. */
  readonly action: string;
  readonly working: string;
  /** The play the other is compared with. */
  readonly first: ReplayInfo;
  /** The replay it is compared with now; absent: with none yet. */
  readonly current?: ReplayInfo | undefined;
  /** The library as it is listed already; absent: the dialog asks for it. */
  readonly lists?: LibraryLists | undefined;
  readonly importSettings: ImportSettings;
  /**
   * Does what the dialog is for with the chosen replay and gives what to go on with once that
   * closes the dialog, which is left out when the user closed it meanwhile; null when `closed`
   * aborted before anything was done. What it throws is told, and the dialog stays.
   */
  take(replay: ReplayInfo, closed: AbortSignal): Promise<(() => void) | null>;
}

/** The dialog that picks the replay another one is compared with. */
export function openCompareDialog(options: CompareDialogOptions): void {
  const { first } = options;
  const closed = new AbortController();
  const api = new ApiAccess(() => {});
  const { body, footer, close } = openDialog({
    title: options.title,
    name: 'compare',
    size: 'lg',
    onClose: () => {
      closed.abort();
      stopListening();
      api.dispose();
    },
  });
  const current = options.current === undefined ? undefined : hashOf(options.current.id);
  let opponents: Opponent[] = [];
  let chosen = current;
  /** The replays imported from here, until one of them can be chosen. */
  let imported: readonly (string | undefined)[] = [];
  let listed = false;
  let busy = false;

  const button = (label: string, name: string, kind: string): HTMLButtonElement =>
    el('button', {
      class: `btn ${kind}`,
      text: label,
      attrs: { type: 'button', 'data-action': name },
    });
  const files = button('Choose files…', 'compare-files', 'btn--sm btn--ghost');
  const link = button('Paste score link…', 'compare-link', 'btn--sm btn--ghost');
  const cancel = button('Cancel', 'compare-cancel', '');
  const take = button(options.action, 'compare-take', 'btn--primary');
  body.classList.add('compare');
  footer.classList.add('compare__foot');
  footer.append(files, link, cancel, take);

  const report = (error: unknown): void => {
    console.error(error);
    showToast(describeError(error), 'error');
  };
  const usable = (): Opponent[] => opponents.filter(({ why }) => why === null);
  const picked = (): IndexedReplay | undefined =>
    usable().find(({ replay }) => hashOf(replay.id) === chosen)?.replay;
  const rows = (): HTMLElement[] => [...body.querySelectorAll<HTMLElement>('[role="option"]')];

  const showChosen = (): void => {
    const id = picked()?.id;
    const own = rows().filter((row) => row.getAttribute('aria-disabled') !== 'true');
    for (const row of own) {
      const on = row.dataset.replay === id;
      row.setAttribute('aria-selected', String(on));
      row.tabIndex = on || (id === undefined && row === own[0]) ? 0 : -1;
    }
    take.disabled = busy || id === undefined || chosen === current;
  };
  const setBusy = (on: boolean): void => {
    busy = on;
    files.disabled = link.disabled = on;
    take.replaceChildren(
      ...(on ? [el('span', { class: 'spinner' }), options.working] : [options.action]),
    );
    showChosen();
  };
  const choose = (replay: IndexedReplay): void => {
    if (busy) return;
    chosen = hashOf(replay.id);
    showChosen();
  };
  const confirm = async (): Promise<void> => {
    const replay = picked();
    if (replay === undefined || take.disabled) return;
    setBusy(true);
    try {
      const goOn = await options.take(replay.info, closed.signal);
      if (closed.signal.aborted) return;
      close();
      try {
        goOn?.();
      } catch (error) {
        report(error);
      }
    } catch (error) {
      if (!closed.signal.aborted) report(error);
    } finally {
      setBusy(false);
    }
  };

  const finishRow = (row: HTMLElement, replay: IndexedReplay, why: string | null): void => {
    row.setAttribute('role', 'option');
    if (why !== null) {
      row.setAttribute('aria-disabled', 'true');
      row.append(el('span', { class: 'compare__why', text: why }));
      return;
    }
    row.addEventListener('click', () => choose(replay));
    row.addEventListener('dblclick', () => void confirm());
    row.addEventListener('keydown', (event) =>
      rowKey(event, row, {
        rows: () => rows().filter((one) => one.getAttribute('aria-disabled') !== 'true'),
        choose: ({ key, repeat }) => {
          choose(replay);
          if (key === 'Enter' && !repeat) void confirm();
        },
        arrive: (next) => {
          const to = opponents.find((one) => one.replay.id === next.dataset.replay);
          if (to !== undefined) choose(to.replay);
        },
      }),
    );
  };

  const render = (): void => {
    const focused = rows().find((row) => row === document.activeElement)?.dataset.replay;
    const { scrollTop } = body;
    const reasons = new Map(opponents.map(({ replay, why }) => [replay.id, why]));
    const table = replayTable(
      opponents.map(({ replay }) => replay),
      () => [],
      (row, replay) => finishRow(row, replay, reasons.get(replay.id) ?? null),
    );
    table.setAttribute('role', 'listbox');
    table.setAttribute('aria-label', options.title);
    const none = listed && usable().length === 0;
    body.replaceChildren(
      ...(none
        ? [
            el('p', { class: 'compare__none' }, [
              el('b', { text: 'No replay to compare with' }),
              el('span', {
                text: `Import another replay of this difficulty, at ${speedText(clockRate(first.mods))}.`,
              }),
            ]),
          ]
        : []),
      ...(opponents.length === 0 ? [] : [table]),
    );
    take.hidden = none;
    body.scrollTop = scrollTop;
    showChosen();
    if (focused !== undefined)
      rows()
        .find((row) => row.dataset.replay === focused)
        ?.focus();
  };

  const show = (lists: LibraryLists): void => {
    const opening = !listed;
    listed = true;
    opponents = opponentsOf(first, lists);
    const arrived = usable().find(({ replay }) => imported.includes(hashOf(replay.id)));
    if (arrived !== undefined) {
      chosen = hashOf(arrived.replay.id);
      imported = [];
    }
    if (picked() === undefined) chosen = hashOf(usable()[0]?.replay.id ?? '');
    render();
    const row = rows().find(({ tabIndex }) => tabIndex === 0);
    if (arrived !== undefined) row?.scrollIntoView({ block: 'nearest' });
    if (opening) (row ?? files).focus();
  };

  let asked = 0;
  const read = async (): Promise<void> => {
    const number = ++asked;
    const [sets, replays] = await Promise.all([
      call('library.listBeatmapSets', {}),
      call('library.listReplays', {}),
    ]);
    if (number === asked && !closed.signal.aborted) show({ sets, replays });
  };
  const bring = (ids: readonly string[]): Promise<void> => {
    imported = ids.map(hashOf);
    return read();
  };

  const keepsVideos = videoQuestion(options.importSettings);
  const importFiles = async (): Promise<void> => {
    const tokens = await call('dialog.openImportFiles', {});
    if (tokens.length === 0) return;
    const videos = await keepsVideos(tokens);
    if (videos === null) return;
    const results = await call('library.import', { tokens, videos });
    tellImported(results);
    await bring(results.flatMap((one) => (one.ok && one.type === 'replay' ? [one.id] : [])));
  };

  files.addEventListener('click', () => void importFiles().catch(report));
  link.addEventListener('click', () =>
    openScoreLinkDialog({ api, take: (id) => void bring([id]).catch(report) }),
  );
  cancel.addEventListener('click', close);
  take.addEventListener('click', () => void confirm());
  const stopListening = onLibraryChanged(window.ord, () => void read().catch(report));
  if (options.lists === undefined) void read().catch(report);
  else show(options.lists);
}
