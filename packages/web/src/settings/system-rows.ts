/**
 * The rows of the General, osu! folders, Library and Privacy categories: the version, the
 * library and cache folders; each osu! installation's state with Browse…, Rescan, Open and the
 * choice to detect it or not read it; the library's location (moved through the move dialog)
 * and its disk usage; what the app does with the user's data.
 */

import { madeByNewer } from '@ord/core';
import type {
  IpcRequest,
  LibraryProblem,
  LocalSource,
  LocalSourceStatus,
  OpenableFolder,
  PickedFolder,
  StorageUsage,
} from '@ord/core';
import { el } from '../dom.ts';
import { IpcCallError, call } from '../ipc.ts';
import { MOVE_PROBLEM_TEXTS, describeError } from '../messages.ts';
import { formatBytes, plural } from '../text-format.ts';
import { canReset, libraryProblemWords } from '../library/library-problem.ts';
import { statusText } from '../library/source-model.ts';
import { icon } from '../ui/icons.ts';
import { showToast } from '../ui/toast.ts';
import { apiCacheCleared } from '../playback/api-cache.ts';
import {
  actionButton,
  failureNote,
  note,
  pathText,
  pending,
  statusBadge,
} from './settings-context.ts';
import type { SettingsContext, SettingsData } from './settings-context.ts';

// ---- General ------------------------------------------------------------------------------------

export function versionControl(ctx: SettingsContext): HTMLElement {
  const { app } = ctx.data;
  return el('span', { class: 'setting-value', attrs: { 'data-field': 'version' } }, [
    app === null ? pending(ctx, 'app') : `${app.version} · ${app.platform}`,
  ]);
}

export function dataFolderControl(ctx: SettingsContext): HTMLElement {
  return el('div', { class: 'setting-path-row' }, [
    pathText(ctx.data.location?.path ?? ctx.data.app?.dataDir ?? null),
    actionButton([icon('folder-open'), 'Open folder'], 'open-library-folder', () => {
      call('shell.openLibraryFolder', {}).catch((error: unknown) => ctx.report(error));
    }),
  ]);
}

const FOLDER_NAMES: Readonly<Record<OpenableFolder, string>> = {
  cache: 'The cache folder',
  logs: 'The log folder',
  stable: 'The osu! stable folder',
  lazer: 'The osu! lazer folder',
};

/** Opens a folder the main process knows by name; one that is not there yet is only noted. */
function openKnownFolder(ctx: SettingsContext, folder: OpenableFolder): void {
  call('shell.openFolder', { folder }).catch((error: unknown) => {
    if (error instanceof IpcCallError && error.code === 'NOT_FOUND') {
      showToast(
        `${FOLDER_NAMES[folder]} does not exist (yet), so there is nothing to open.`,
        'info',
      );
    } else {
      ctx.report(error);
    }
  });
}

export function cacheFolderControl(ctx: SettingsContext): HTMLElement {
  return el('div', { class: 'setting-path-row' }, [
    pathText(ctx.data.app?.cacheDir ?? null),
    actionButton([icon('folder-open'), 'Open folder'], 'open-cache-folder', () =>
      openKnownFolder(ctx, 'cache'),
    ),
  ]);
}

export function logsFolderControl(ctx: SettingsContext): HTMLElement {
  return el('div', { class: 'setting-path-row' }, [
    actionButton([icon('folder-open'), 'Open logs folder'], 'open-logs-folder', () =>
      openKnownFolder(ctx, 'logs'),
    ),
  ]);
}

// ---- osu! folders -------------------------------------------------------------------------------

function countsText(status: LocalSourceStatus): string {
  const { beatmapSets, replays } = status.counts;
  return `${plural(beatmapSets, 'beatmap set')} · ${plural(replays, 'replay')}`;
}

function sourceState(status: LocalSourceStatus): HTMLElement {
  if (status.state === 'scanning') return statusBadge('busy', 'Reading…');
  const { text, ok } = statusText(status);
  if (status.state === 'off') return statusBadge('off', text);
  return statusBadge(ok ? 'ok' : 'bad', ok ? `${text} · ${countsText(status)}` : text);
}

/** Changes how an installation is read and shows its new state. */
function configure(ctx: SettingsContext, request: IpcRequest<'sources.configure'>): void {
  call('sources.configure', request)
    .then((status) => {
      ctx.data.statuses = (ctx.data.statuses ?? []).map((entry) =>
        entry.source === status.source ? status : entry,
      );
      ctx.refreshRow(status.source);
      if (status.source !== 'stable') ctx.refreshRow('stable');
    })
    .catch((error: unknown) => ctx.report(error));
}

function pickFolder(
  ctx: SettingsContext,
  title: string,
  then: (folder: PickedFolder) => void,
): void {
  call('dialog.pickFolder', { title })
    .then((folder) => {
      if (folder !== null) then(folder);
    })
    .catch((error: unknown) => ctx.report(error));
}

function chooseAgainNote(source: LocalSource): HTMLElement {
  const songs =
    source === 'stable' ? ' If you had chosen its Songs folder by hand, choose that one too.' : '';
  const element = note('warning', [
    `The file with your choice was damaged. Choose again how this osu! is found, also if you do not have it.${songs} Until both are chosen, the library cannot be moved, or another one chosen, and new video folders are refused.`,
  ]);
  element.setAttribute('data-field', 'choose-again');
  return element;
}

function newerFileNote(): HTMLElement {
  const element = note('warning', [
    `${madeByNewer('The file with your osu! folders')} Until then both osu! are looked for automatically, this cannot be changed, the library cannot be moved, or another one chosen, and new video folders are refused.`,
  ]);
  element.setAttribute('data-field', 'newer-file');
  return element;
}

/** One osu! installation: state, folder, Browse…, Rescan, detect or don't read; stable's Songs. */
export function sourceControl(ctx: SettingsContext, source: LocalSource): HTMLElement {
  const status = ctx.data.statuses?.find((entry) => entry.source === source);
  if (status === undefined) {
    const failure = ctx.data.failures.get('sources');
    return el('div', { class: 'setting-card' }, [
      failure === undefined ? statusBadge('busy', 'Looking…') : failureNote(failure),
    ]);
  }
  const browse = actionButton('Browse…', 'browse', () =>
    pickFolder(ctx, `Choose the osu! ${source} folder`, (folder) =>
      configure(ctx, { source, mode: 'manual', folder: folder.token }),
    ),
  );
  const rescan = actionButton([icon('refresh-cw'), 'Rescan'], 'rescan', () => {
    call('sources.rescan', { sources: [source] })
      .then((statuses) => {
        ctx.data.statuses = statuses;
        ctx.refreshRow(source);
      })
      .catch((error: unknown) => ctx.report(error));
  });
  rescan.disabled = status.mode === 'off' || status.path === null || status.state === 'scanning';
  const open = actionButton([icon('folder-open'), 'Open'], 'open-folder', () =>
    openKnownFolder(ctx, source),
  );
  open.disabled = status.path === null;
  const actions: HTMLElement[] = [browse, rescan, open];
  if (status.mode !== 'auto' || status.chooseAgain) {
    actions.push(
      actionButton(
        'Detect automatically',
        'auto',
        () => configure(ctx, { source, mode: 'auto' }),
        'btn--ghost',
      ),
    );
  }
  if (status.mode !== 'off') {
    actions.push(
      actionButton(
        'Don’t read',
        'off',
        () => configure(ctx, { source, mode: 'off' }),
        'btn--ghost',
      ),
    );
  }
  const card = el('div', { class: 'setting-card', attrs: { 'data-folder': source } }, [
    el('div', { class: 'setting-card__head' }, [
      sourceState(status),
      el('span', { class: 'setting-card__spacer' }),
      el('span', { class: 'setting-lock faint' }, [icon('lock'), 'read-only']),
    ]),
    el('div', { class: 'setting-path-row' }, [
      pathText(status.path, 'No folder found in the usual places'),
    ]),
    el('div', { class: 'setting-actions' }, actions),
    ...(status.chooseAgain ? [chooseAgainNote(source)] : []),
    ...(status.newerFile ? [newerFileNote()] : []),
  ]);
  const toChoose = ctx.data.statuses?.some(({ chooseAgain }) => chooseAgain);
  const songsShown = status.problem === 'songsMissing' || status.songsPath || toChoose;
  if (source === 'stable' && songsShown) {
    const songs = actionButton('Choose…', 'change-songs', () => {
      if (status.path === null) return;
      // Without a folder, the installation's folder stays the one it reads now.
      pickFolder(ctx, 'Choose the Songs folder of osu! stable', (folder) =>
        configure(ctx, { source: 'stable', mode: 'manual', songsFolder: folder.token }),
      );
    });
    songs.disabled = status.path === null;
    card.append(
      el('div', { class: 'setting-path-row', attrs: { 'data-folder': 'songs' } }, [
        el('span', { class: 'setting-path-row__label', text: 'Songs' }),
        pathText(status.songsPath ?? null),
        songs,
      ]),
    );
  }
  return card;
}

// ---- Library ------------------------------------------------------------------------------------

/**
 * A failed move's problem that lasts, which the row keeps showing after
 * the dialog's toast is gone; null for any other outcome.
 */
export function lastingMoveProblem(error: unknown): SettingsData['moveProblem'] {
  if (!(error instanceof IpcCallError)) return null;
  const { code } = error;
  return code === 'RESTART_REQUIRED' || code === 'OLD_LIBRARY_LEFT'
    ? { code, text: describeError(error) }
    : null;
}

/** Opens the move dialog (to `target`, or back to the default folder with `reset`). */
function moveLibrary(
  ctx: SettingsContext,
  start: { target: PickedFolder } | { reset: true },
): void {
  ctx.host.moveLibrary(start, (location, error) => {
    if (location !== null) ctx.data.location = location;
    ctx.data.moveProblem = lastingMoveProblem(error);
    ctx.refreshRow('library-location');
    ctx.refreshRow('library-use');
    ctx.refreshRow('data-folder');
    refreshUsage(ctx);
  });
}

function moveProblemNote(problem: NonNullable<SettingsData['moveProblem']>): HTMLElement {
  const element = note('danger', [problem.text]);
  element.setAttribute('data-move-problem', problem.code);
  return element;
}

function problemNote(problem: LibraryProblem): HTMLElement {
  const { lead, path, settingsAdvice } = libraryProblemWords(problem);
  const element = note('warning', [
    el('span', {}, [`${lead} `, el('span', { class: 'mono', text: path }), `. ${settingsAdvice}`]),
  ]);
  element.setAttribute('data-library-problem', problem.kind);
  return element;
}

export function locationControl(ctx: SettingsContext): HTMLElement {
  const { location, moveProblem } = ctx.data;
  const locationError = ctx.data.failures.get('location') ?? null;
  const change = actionButton('Change…', 'change-library', () =>
    pickFolder(ctx, 'Choose the new library folder', (target) => moveLibrary(ctx, { target })),
  );
  const open = actionButton([icon('folder-open'), 'Open folder'], 'open-library-folder', () => {
    call('shell.openLibraryFolder', {}).catch((error: unknown) => ctx.report(error));
  });
  const reset = actionButton(
    'Reset to default',
    'reset-library',
    () => moveLibrary(ctx, { reset: true }),
    'btn--ghost',
  );
  // Nothing can be moved before the location is known, when it cannot be changed, or until a
  // restart after a move that left the library unusable.
  const fixed = location === null || location.fixed || moveProblem?.code === 'RESTART_REQUIRED';
  change.disabled = fixed;
  reset.disabled = fixed || !canReset(location);
  open.disabled = location === null && locationError !== null;
  let detail: HTMLElement;
  if (locationError !== null) {
    detail = note('danger', [`The library’s location cannot be read: ${locationError}`]);
  } else if (location === null) {
    detail = el('span', { class: 'spinner' });
  } else {
    const facts = `${plural(location.files, 'file')} · ${formatBytes(location.bytes)}`;
    detail = el('p', {
      class: 'setting-detail',
      attrs: { 'data-field': 'library-facts' },
      text: location.fixed
        ? `${facts} · ${MOVE_PROBLEM_TEXTS.fixed}`
        : `${facts}${location.isDefault ? ' · the default folder' : ''}`,
    });
  }
  return el('div', { class: 'setting-stack' }, [
    el('div', { class: 'setting-path-row' }, [
      pathText(location?.path ?? null),
      change,
      open,
      reset,
    ]),
    detail,
    ...(location === null || location.problem === null ? [] : [problemNote(location.problem)]),
    ...(moveProblem === null ? [] : [moveProblemNote(moveProblem)]),
  ]);
}

/** Reads the disk usage again. */
function refreshUsage(ctx: SettingsContext): void {
  call('storage.usage', {})
    .then((usage) => {
      ctx.data.usage = usage;
      ctx.refreshRow('disk-usage');
    })
    .catch((error: unknown) => ctx.report(error));
}

const USAGE_PARTS: readonly { key: keyof StorageUsage; label: string; colour: string }[] = [
  { key: 'songs', label: 'Beatmap sets', colour: 'var(--color-src-imported)' },
  { key: 'skins', label: 'Skins', colour: 'var(--color-src-lazer)' },
  { key: 'replays', label: 'Replays', colour: 'var(--color-src-stable)' },
  { key: 'apiCache', label: 'API cache', colour: 'var(--color-src-api)' },
  { key: 'exportTemp', label: 'Temporary export files', colour: 'var(--color-info)' },
];

/** `element` coloured `colour` (and `width` percent wide when given). */
function swatch(element: HTMLElement, colour: string, width?: number): HTMLElement {
  element.style.background = colour;
  if (width !== undefined) element.style.width = `${width}%`;
  return element;
}

export function usageControl(ctx: SettingsContext): HTMLElement {
  const { usage } = ctx.data;
  if (usage === null) return pending(ctx, 'usage');
  const total = USAGE_PARTS.reduce((sum, part) => sum + usage[part.key], 0);
  const bar = el(
    'div',
    {
      class: 'setting-usage__bar',
      attrs: { role: 'img', 'aria-label': `${formatBytes(total)} in all` },
    },
    USAGE_PARTS.filter((part) => usage[part.key] > 0).map((part) =>
      swatch(
        el('i', { attrs: { 'data-tip': part.label } }),
        part.colour,
        (usage[part.key] / total) * 100,
      ),
    ),
  );
  const legend = el('div', { class: 'setting-usage__legend' }, [
    ...USAGE_PARTS.map((part) =>
      el('span', { attrs: { 'data-usage': part.key } }, [
        swatch(el('i', { class: 'setting-usage__swatch' }), part.colour),
        `${part.label} `,
        el('b', { class: 'num', text: formatBytes(usage[part.key]) }),
      ]),
    ),
    el('span', { class: 'setting-usage__total' }, [
      'Total ',
      el('b', { class: 'num', text: formatBytes(total) }),
    ]),
  ]);
  const clear = (kind: 'apiCache' | 'exportTemp') => () => {
    call('storage.clear', { kind })
      .then((next) => {
        // The pictures went with the cache: a job of an open playback downloads them again.
        if (kind === 'apiCache') apiCacheCleared();
        ctx.data.usage = next;
        ctx.refreshRow('disk-usage');
      })
      .catch((error: unknown) => ctx.report(error));
  };
  const clearTemp = actionButton(
    `Clear temporary files (${formatBytes(usage.exportTemp)})`,
    'clear-export-temp',
    clear('exportTemp'),
  );
  clearTemp.disabled = usage.exportTemp === 0;
  const clearCache = actionButton('Clear API cache', 'clear-api-cache', clear('apiCache'));
  clearCache.disabled = usage.apiCache === 0;
  return el('div', { class: 'setting-usage' }, [
    total > 0 ? bar : el('div', { class: 'setting-usage__bar' }),
    legend,
    el('div', { class: 'setting-actions' }, [clearTemp, clearCache]),
  ]);
}

// ---- Privacy -----------------------------------------------------------------------------------

export function privacyControl(ctx: SettingsContext): HTMLElement {
  const item = (title: string, text: string): HTMLElement =>
    el('li', {}, [icon('check'), el('div', {}, [el('b', { text: title }), el('span', { text })])]);
  const api = ctx.data.api;
  const apiState =
    api?.state === 'connected'
      ? statusBadge('ok', 'Connected')
      : api === null || api.clientId === null
        ? statusBadge('off', 'Not set up')
        : statusBadge('bad', 'Set up, not connected');
  const updateOn = ctx.prefs().updateCheck;
  const updateState = statusBadge(updateOn ? 'ok' : 'off', updateOn ? 'On' : 'Off');
  return el('div', { class: 'setting-stack' }, [
    el('ul', { class: 'setting-privacy' }, [
      item(
        'No telemetry, no analytics, no tracking.',
        'The app keeps no usage statistics and has no crash reporter. There is nothing to opt out of.',
      ),
      item(
        'Your files are never uploaded.',
        'Replays, beatmaps, skins and the videos you make stay on this computer.',
      ),
      item('osu! folders are read-only.', 'Nothing in your osu! installations is changed.'),
    ]),
    el('div', { class: 'section-label', text: 'Connections this app can make' }),
    el('table', { class: 'setting-table' }, [
      el('thead', {}, [
        el('tr', {}, [
          el('th', { text: 'To' }),
          el('th', { text: 'When' }),
          el('th', { text: 'Status' }),
        ]),
      ]),
      el('tbody', {}, [
        el('tr', {}, [
          el('td', { text: 'osu.ppy.sh (osu! API)' }),
          el('td', {
            text: 'Only after you set up the API: online leaderboards, score links, and pictures of players and beatmaps (from a.ppy.sh and assets.ppy.sh).',
          }),
          el('td', {}, [apiState]),
        ]),
        el('tr', { attrs: { 'data-connection': 'updates' } }, [
          el('td', { text: 'api.github.com (project releases)' }),
          el('td', {
            text: 'When the app starts, at most once a day, and when you press “Check now”, while “Check for updates” is on. It only tells you about a newer version. GitHub sees your IP address, as any website you visit does.',
          }),
          el('td', {}, [updateState]),
        ]),
      ]),
    ]),
  ]);
}
