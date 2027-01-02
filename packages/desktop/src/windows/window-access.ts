// Who may call what over IPC, and the security settings of the app's windows. Only the app's own
// top-level page in one of its two windows may call at all.
import { DROP_CHANNELS } from '@ord/core';
import type { IpcChannel } from '@ord/core';
import type { WebPreferences } from 'electron';

export type CallerWindow = 'main' | 'render';

const RENDER_WINDOW_READS: ReadonlySet<string> = new Set<IpcChannel>([
  'app.info',
  // A page writes what went wrong in it to the log, the render window's too.
  'app.log',
  'library.listBeatmapSets',
  'library.listSkins',
  'library.beatmapSetManifest',
  'library.skinManifest',
  'library.listReplays',
  'pp.difficulty',
  'pp.play',
  'osuApi.status',
  'osuApi.beatmap',
  'osuApi.leaderboard',
  'osuApi.user',
  'osuApi.userBest',
  // The pictures of a job made in the render window, for a command line export.
  'osuApi.pictures',
  // The names of the pictures a job made in the render window lists.
  'assets.list',
  // The style packs installed, which a job made in the render window draws its project with
  // (only the list: installing and removing stay with the main window).
  'stylePacks.list',
  // The drafts of folders of styles that the project names, listed the same way (reads only).
  'styleFolders.drafts',
  // The settings and the stored project a job made in the render window starts from (the
  // newest version of the replay's projects).
  'settings.read',
  'projects.list',
  'projects.get',
  // The beatmap's video of a job made in the render window for a command line export: its file
  // in the beatmap's set (never any other file) is looked at, brought into the library and the
  // import can be cancelled.
  'media.inspectSetFile',
  'media.import',
  'media.cancelImport',
]);

/** Whether `channel` is one of the render window's own (`exportWorker.*`), which only it may call. */
export function isWorkerChannel(channel: unknown): boolean {
  return typeof channel === 'string' && channel.startsWith('exportWorker.');
}

/** Whether `channel` takes the paths of dropped files, which only the preload sends. */
function isDropChannel(channel: unknown): boolean {
  return (DROP_CHANNELS as readonly unknown[]).includes(channel);
}

/** Whether `request` is a read of a project that changes nothing (`projects.get` with `peek`). */
function isPeek(request: unknown): boolean {
  return (
    typeof request === 'object' && request !== null && (request as { peek?: unknown }).peek === true
  );
}

function importsOnlyBeatmapVideos(request: unknown): boolean {
  if (typeof request !== 'object' || request === null) return false;
  const { items } = request as { items?: unknown };
  return (
    Array.isArray(items) &&
    items.every(
      (item: unknown) =>
        typeof item === 'object' &&
        item !== null &&
        (item as { beatmapVideo?: unknown }).beatmapVideo !== undefined,
    )
  );
}

/**
 * `from` is null for none of the app's pages. The render window only reads, besides bringing a
 * beatmap's video into the library: it may not make `projects.get` move a damaged file aside, so
 * it must say it only peeks.
 */
export function channelAllowed(
  from: CallerWindow | null,
  channel: unknown,
  request?: unknown,
): boolean {
  if (isDropChannel(channel)) return false;
  if (from === 'main') return !isWorkerChannel(channel);
  if (from === 'render') {
    if (channel === 'projects.get') return isPeek(request);
    if (channel === 'media.import') return importsOnlyBeatmapVideos(request);
    return (
      isWorkerChannel(channel) || (typeof channel === 'string' && RENDER_WINDOW_READS.has(channel))
    );
  }
  return false;
}

/** Whether a call of `channel` from `from` is allowed over the preload's channel of drops. */
export function dropAllowed(from: CallerWindow | null, channel: unknown): boolean {
  return from === 'main' && isDropChannel(channel);
}

export interface IpcSenderLike {
  readonly senderFrame: { readonly url: string } | null;
  readonly sender: { readonly mainFrame: unknown };
}

/** The app's windows, as `senderWindow` compares them (null when there is none). */
export interface AppWindowsLike {
  readonly main: { readonly webContents: unknown } | null;
  readonly render: { readonly webContents: unknown } | null;
}

/**
 * Which of the app's windows sent a call: only the app's own top-level page (`isAppUrl`) may
 * call IPC, never subframes or other pages.
 */
export function senderWindow(
  event: IpcSenderLike,
  windows: AppWindowsLike,
  isAppUrl: (url: string) => boolean,
): CallerWindow | null {
  const frame = event.senderFrame;
  if (frame === null || frame !== event.sender.mainFrame || !isAppUrl(frame.url)) return null;
  if (windows.main !== null && event.sender === windows.main.webContents) return 'main';
  if (windows.render !== null && event.sender === windows.render.webContents) return 'render';
  return null;
}

const GRANTED_PERMISSIONS: ReadonlySet<string> = new Set([
  'clipboard-sanitized-write',
  'pointerLock',
]);

export interface PermissionAsk {
  /** The asking page's contents (Electron's `WebContents`); null when it is not known. */
  readonly contents: unknown;
  readonly permission: string;
  /** The URL (or origin) of the asking frame; undefined when it is not known. */
  readonly url: string | undefined;
  readonly isMainFrame: boolean;
}

/**
 * The app needs two browser permissions: writing text to the clipboard for the Copy buttons, and
 * locking the pointer, which keeps a dragged number field from running into the edge of the screen.
 * Only the main window's own top-level page gets them; nothing ever reads the clipboard.
 */
export function permissionAllowed(
  ask: PermissionAsk,
  mainContents: unknown,
  isAppUrl: (url: string) => boolean,
): boolean {
  return (
    GRANTED_PERMISSIONS.has(ask.permission) &&
    ask.contents !== null &&
    ask.contents !== undefined &&
    ask.contents === mainContents &&
    ask.isMainFrame &&
    ask.url !== undefined &&
    isAppUrl(ask.url)
  );
}

// The render window's own session, whose `ord://` files stay the user's while the main window practises.
export const RENDER_PARTITION = 'render';

/**
 * The web preferences of every window of the app (see
 * https://www.electronjs.org/docs/latest/tutorial/security): sandboxed, isolated from the
 * preload script's context, no Node.js anywhere, web security on. `extra` adds settings that do
 * not touch those.
 */
export function secureWebPreferences(
  preload: string,
  extra: Pick<WebPreferences, 'backgroundThrottling' | 'devTools' | 'partition'> = {},
): WebPreferences {
  return {
    ...extra,
    preload,
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    webSecurity: true,
    allowRunningInsecureContent: false,
    webviewTag: false,
    spellcheck: false,
  };
}
