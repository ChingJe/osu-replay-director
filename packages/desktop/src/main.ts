// Electron main process: creates the window, serves `ord://` files and answers
// the renderer's IPC calls.
//
// Security model (see https://www.electronjs.org/docs/latest/tutorial/security):
// the page runs sandboxed with context isolation and no Node integration, may
// only load the app itself, and talks to this process exclusively through the
// validated `window.ord.invoke` channel.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserWindow, app, dialog, ipcMain, protocol, session, shell } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { SKINS_DIR } from '@ord/builtin-skin/location';
import { DirectoryListings, dataPaths, openLibrary, resolveDataDir } from '@ord/server';
import type { LibraryService, OrdRoots } from '@ord/server';
import {
  PRODUCTION_APP_URL,
  isAppUrl,
  isExternalLinkAllowed,
  parseDevServerUrl,
} from './app-url.ts';
import { createDispatcher } from './dispatcher.ts';
import type { IpcHandlers } from './dispatcher.ts';
import { handleOrdRequest } from './protocol.ts';
import { INVOKE_CHANNEL } from './shared.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const packagesDir = path.resolve(here, '..', '..');

const devServer = parseDevServerUrl(process.env.ORD_DEV_SERVER_URL);

// Lets tests keep Chromium's profile (caches, local storage) out of the user's folders.
if (process.env.ORD_USER_DATA_DIR)
  app.setPath('userData', path.resolve(process.env.ORD_USER_DATA_DIR));

// One instance per profile (the lock is tied to the userData folder): two
// instances would share and overwrite each other's library state. A second
// launch hands over to the running instance, which brings its window forward.
const isPrimaryInstance = app.requestSingleInstanceLock();
if (!isPrimaryInstance) app.quit();
app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

// Recent Chromium versions no longer fall back to software WebGL by
// themselves when no usable GPU is found (virtual machines, WSL, test
// machines without a GPU), and the gameplay renderer needs WebGL 2. With this
// switch a hardware GPU is still used whenever one works; SwiftShader only
// stands in when none does. The page only ever loads the app's own content.
app.commandLine.appendSwitch('enable-unsafe-swiftshader');

// Automated runs (end-to-end tests, scripted checks) set ORD_MUTE_AUDIO=1:
// the audio still runs as usual, only nothing reaches the speakers.
if (process.env.ORD_MUTE_AUDIO === '1') app.commandLine.appendSwitch('mute-audio');

// Must run before the app is ready. `standard` and `secure` give ord:// URLs
// normal origins and a secure context; `supportFetchAPI` allows fetch();
// `stream` lets media elements play responses progressively; `corsEnabled`
// allows the cross-origin fetch() from the app's page (a different origin).
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'ord',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
    },
  },
]);

const dataDir = resolveDataDir();
const paths = dataPaths(dataDir);
const roots: OrdRoots = {
  songs: paths.songs,
  skins: paths.skins,
  builtinSkins: SKINS_DIR,
  app: devServer ? null : path.join(packagesDir, 'web', 'dist'),
};
/** Directory listings cached for ord:// lookups; dropped whenever an import changes the library. */
const listings = new DirectoryListings();
/** Opened once the app is ready; IPC is only answered after that. */
let library: LibraryService;

let mainWindow: BrowserWindow | null = null;

const handlers: IpcHandlers = {
  'app.info': async () => ({ version: app.getVersion(), platform: process.platform, dataDir }),
  'library.listBeatmapSets': () => library.listBeatmapSets(),
  'library.listSkins': () => library.listSkins(),
  'library.beatmapSetManifest': ({ id }) => library.beatmapSetManifest(id),
  'library.skinManifest': ({ id }) => library.skinManifest(id),
  'library.import': ({ paths: importPaths }) => library.importPaths(importPaths),
  'dialog.openImportFiles': async () => {
    const options: Electron.OpenDialogOptions = {
      title: 'Import beatmaps and skins',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'osu! beatmaps and skins', extensions: ['osz', 'osk'] },
        { name: 'All files', extensions: ['*'] },
      ],
    };
    const result = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);
    return result.canceled ? [] : result.filePaths;
  },
};

const dispatch = createDispatcher(handlers, (error) => console.error('IPC handler failed:', error));

/** Only the app's own top-level page may call IPC; never subframes or other pages. */
function isTrustedSender(event: IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame;
  return (
    frame !== null &&
    frame === event.sender.mainFrame &&
    mainWindow !== null &&
    event.sender === mainWindow.webContents &&
    isAppUrl(frame.url, devServer)
  );
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    show: false,
    title: 'osu-replay-director',
    backgroundColor: '#15151c',
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      spellcheck: false,
    },
  });
  window.once('ready-to-show', () => window.show());

  // Navigation away from the app is never allowed; https links open in the browser.
  window.webContents.on('will-navigate', (event, url) => {
    if (isAppUrl(url, devServer)) return;
    event.preventDefault();
    if (isExternalLinkAllowed(url)) void shell.openExternal(url);
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalLinkAllowed(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  void window.loadURL(devServer ? devServer.href : PRODUCTION_APP_URL);
  window.on('closed', () => {
    mainWindow = null;
  });
  return window;
}

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (event) => event.preventDefault());
});

app.on('window-all-closed', () => {
  app.quit();
});

app
  .whenReady()
  .then(async () => {
    if (!isPrimaryInstance) return;
    library = await openLibrary({
      paths,
      builtinSkins: roots.builtinSkins,
      onChange: () => listings.clear(),
    });

    // The app needs no browser permissions (camera, notifications, ...).
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) =>
      callback(false),
    );
    session.defaultSession.setPermissionCheckHandler(() => false);

    protocol.handle('ord', (request) =>
      handleOrdRequest(request, {
        roots,
        listings,
        onRejected: (url, reason) => console.warn(`Rejected ${url}: ${reason}`),
      }),
    );

    ipcMain.handle(INVOKE_CHANNEL, (event, channel: unknown, request: unknown) => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'BAD_REQUEST', message: 'Untrusted sender.' } };
      }
      return dispatch(channel, request);
    });

    mainWindow = createWindow();
  })
  .catch((error: unknown) => {
    console.error('Failed to start:', error);
    app.exit(1);
  });
