/**
 * Who may call what over IPC, and the security settings of the app's windows. Only the app's own
 * top-level page in one of its two windows may call at all: the main window may call every
 * channel but the render window's (`exportWorker.*`), and the render window only its own and
 * what an export reads. The channels that take the paths of dropped files are called only by the
 * main window's preload, over their own IPC channel. Electron is reached only through structural types, so this is tested
 * without it.
 */
import { DROP_CHANNELS } from '@ord/core';
import type { IpcChannel } from '@ord/core';
import type { WebPreferences } from 'electron';

/** Which of the app's windows sent a call. */
export type CallerWindow = 'main' | 'render';

/** The channels besides `exportWorker.*` the render window may call: what an export reads. */
export const RENDER_WINDOW_READS: ReadonlySet<string> = new Set<IpcChannel>([
  'app.info',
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
  'osuApi.avatar',
  // The names of the pictures a job made in the render window lists.
  'assets.list',
]);

/** Whether `channel` is one of the render window's own (`exportWorker.*`), which only it may call. */
export function isWorkerChannel(channel: unknown): boolean {
  return typeof channel === 'string' && channel.startsWith('exportWorker.');
}

/** Whether `channel` takes the paths of dropped files, which only the preload sends. */
function isDropChannel(channel: unknown): boolean {
  return (DROP_CHANNELS as readonly unknown[]).includes(channel);
}

/**
 * Whether a call of `channel` from `from` (null: not one of the app's pages) is allowed over the
 * channel of `window.ord.invoke`.
 */
export function channelAllowed(from: CallerWindow | null, channel: unknown): boolean {
  if (isDropChannel(channel)) return false;
  if (from === 'main') return !isWorkerChannel(channel);
  if (from === 'render') {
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

/** What `senderWindow` reads of an IPC event (Electron's `IpcMainInvokeEvent`). */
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

/**
 * The web preferences of every window of the app (see
 * https://www.electronjs.org/docs/latest/tutorial/security): sandboxed, isolated from the
 * preload script's context, no Node.js anywhere, web security on. `extra` adds settings that do
 * not touch those.
 */
export function secureWebPreferences(
  preload: string,
  extra: Pick<WebPreferences, 'backgroundThrottling'> = {},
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
