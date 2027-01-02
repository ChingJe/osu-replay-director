/**
 * Who may call what over IPC: only the app's top-level page in one of its windows, the main
 * window everything but the render window's channels, the render window only its own and the
 * reads an export needs; the one browser permission the main window's page has; and the windows'
 * security settings.
 */
import { describe, expect, it } from 'vitest';
import {
  channelAllowed,
  dropAllowed,
  isWorkerChannel,
  permissionAllowed,
  secureWebPreferences,
  senderWindow,
} from '../src/windows/window-access.ts';
import { isAppUrl as isProductionUrl } from '../src/app/app-url.ts';

const APP_URL = 'app://osu-replay-director/index.html';
const isAppUrl = (url: string) => url.startsWith('app://osu-replay-director/');

/** A window's contents with its top-level frame at `url`. */
function contents(url: string) {
  return { mainFrame: { url } };
}

describe('senderWindow', () => {
  const main = { webContents: contents(APP_URL) };
  const render = { webContents: contents(APP_URL) };
  const windows = { main, render };

  it('names the window whose top-level app page called', () => {
    const fromMain = { sender: main.webContents, senderFrame: main.webContents.mainFrame };
    const fromRender = { sender: render.webContents, senderFrame: render.webContents.mainFrame };
    expect(senderWindow(fromMain, windows, isAppUrl)).toBe('main');
    expect(senderWindow(fromRender, windows, isAppUrl)).toBe('render');
    expect(senderWindow(fromRender, { main, render: null }, isAppUrl)).toBeNull();
  });

  it('refuses subframes, other pages and unknown windows', () => {
    const subframe = { sender: main.webContents, senderFrame: { url: APP_URL } };
    expect(senderWindow(subframe, windows, isAppUrl)).toBeNull();
    const other = contents('https://example.com/');
    expect(senderWindow({ sender: other, senderFrame: other.mainFrame }, windows, isAppUrl)).toBe(
      null,
    );
    const stranger = contents(APP_URL);
    const fromStranger = { sender: stranger, senderFrame: stranger.mainFrame };
    expect(senderWindow(fromStranger, windows, isAppUrl)).toBeNull();
    expect(senderWindow({ sender: main.webContents, senderFrame: null }, windows, isAppUrl)).toBe(
      null,
    );
  });
});

describe('permissionAllowed', () => {
  const page = 'ord://app/index.html';
  const appUrl = (url: string) => isProductionUrl(url, null);
  const main = contents(page);
  const render = contents(page);
  const write = {
    contents: main as unknown,
    permission: 'clipboard-sanitized-write',
    url: page as string | undefined,
    isMainFrame: true,
  };
  const allowed = (change: Partial<typeof write>) =>
    permissionAllowed({ ...write, ...change }, main, appUrl);

  it('lets the main window’s own page write text to the clipboard', () => {
    expect(allowed({})).toBe(true);
    // A check names the page by its origin.
    expect(allowed({ url: 'ord://app' })).toBe(true);
  });

  it('refuses the render window, other pages, subframes and unknown askers', () => {
    expect(allowed({ contents: render })).toBe(false);
    expect(allowed({ contents: null })).toBe(false);
    expect(allowed({ contents: undefined })).toBe(false);
    expect(allowed({ url: 'https://example.com/' })).toBe(false);
    expect(allowed({ url: undefined })).toBe(false);
    expect(allowed({ isMainFrame: false })).toBe(false);
    // Without a main window, nobody.
    expect(permissionAllowed({ ...write, contents: undefined }, undefined, appUrl)).toBe(false);
    expect(permissionAllowed(write, null, appUrl)).toBe(false);
  });

  it('lets the main window’s own page lock the pointer, and nobody else', () => {
    expect(allowed({ permission: 'pointerLock' })).toBe(true);
    expect(allowed({ permission: 'pointerLock', contents: render })).toBe(false);
    expect(allowed({ permission: 'pointerLock', url: 'https://example.com/' })).toBe(false);
    expect(allowed({ permission: 'pointerLock', isMainFrame: false })).toBe(false);
    expect(allowed({ permission: 'pointerLock', contents: null })).toBe(false);
  });

  it('refuses every other permission, reading the clipboard among them', () => {
    for (const permission of [
      'clipboard-read',
      'deprecated-sync-clipboard-read',
      'media',
      'notifications',
      'fullscreen',
      'openExternal',
      'unknown',
    ]) {
      expect(allowed({ permission }), permission).toBe(false);
    }
  });
});

describe('channelAllowed', () => {
  it('lets the render window read a project only by peeking, so that it never moves a file aside', () => {
    const id = 'aaaaaaaaaaaa';
    expect(channelAllowed('render', 'projects.get', { id, peek: true })).toBe(true);
    for (const request of [
      { id },
      { id, peek: false },
      { id, peek: 'true' },
      null,
      'x',
      undefined,
    ]) {
      expect(channelAllowed('render', 'projects.get', request), JSON.stringify(request)).toBe(
        false,
      );
    }
    expect(channelAllowed('render', 'projects.get')).toBe(false);
    // The main window reads however it likes.
    expect(channelAllowed('main', 'projects.get', { id })).toBe(true);
  });

  it('lets the render window import only the videos of beatmaps', () => {
    const origin = { title: 'Artist - Title [Hard]', source: 'stable' };
    const item = { token: 't'.repeat(32), store: 'link', beatmapVideo: origin };
    expect(channelAllowed('render', 'media.import', { items: [item] })).toBe(true);
    const { beatmapVideo: _origin, ...other } = item;
    for (const request of [{ items: [other] }, { items: [item, other] }, {}, null, undefined]) {
      expect(channelAllowed('render', 'media.import', request), JSON.stringify(request)).toBe(
        false,
      );
      expect(channelAllowed('main', 'media.import', request)).toBe(true);
    }
  });

  it('lets the render window call its own channels and the reads an export needs, nothing else', () => {
    for (const channel of [
      'exportWorker.next',
      'exportWorker.writeFrames',
      'app.info',
      'library.listBeatmapSets',
      'library.beatmapSetManifest',
      'library.listReplays',
      'pp.play',
      'osuApi.user',
      'osuApi.pictures',
      'assets.list',
      'stylePacks.list',
      'styleFolders.drafts',
      'settings.read',
      'projects.list',
      'media.inspectSetFile',
      'media.cancelImport',
    ]) {
      expect(channelAllowed('render', channel)).toBe(true);
    }
    for (const channel of [
      'library.import',
      'library.listImportVideos',
      'library.dropFiles',
      'media.dropFiles',
      'dialog.openImportFiles',
      'library.delete',
      'library.checkMove',
      'library.move',
      'sources.configure',
      'ffmpeg.configure',
      'dialog.pickExecutable',
      'layoutPresets.dropFile',
      'projects.dropFile',
      'settings.writePortable',
      'settings.writeMachine',
      'projects.save',
      'projects.rename',
      'projects.duplicate',
      'projects.delete',
      'projects.keepPictures',
      'projects.pickExportFolder',
      'projects.exportInto',
      'export.enqueue',
      'export.cancel',
      'osuApi.connect',
      'osuApi.downloadReplay',
      'osuApi.knownPlayers',
      'osuApi.copyPlayer',
      'dialog.pickFolder',
      'dialog.pickAsset',
      'assets.removeUnused',
      'assets.unused',
      'assets.usage',
      'assets.trash',
      'stylePacks.pickFile',
      'stylePacks.previewInstall',
      'stylePacks.install',
      'stylePacks.remove',
      'styleFolders.create',
      'styleFolders.open',
      'styleFolders.follow',
      'styleFolders.show',
      'styleFolders.useVersion',
      'styleFolders.stop',
      'styleFolders.saveAs',
      'styleFolders.offer',
      'shell.openFolder',
      'window.setFullScreen',
      'window.closeAnswer',
      'window.runningWork',
      'window.setBackground',
      42,
    ]) {
      expect(channelAllowed('render', channel)).toBe(false);
    }
  });

  it('lets the main window call everything but the render window’s channels', () => {
    for (const channel of ['library.import', 'export.enqueue', 'osuApi.connect', 'app.info']) {
      expect(channelAllowed('main', channel)).toBe(true);
    }
    expect(channelAllowed('main', 'exportWorker.next')).toBe(false);
    expect(channelAllowed('main', 'exportWorker.finish')).toBe(false);
  });

  it('lets only the main window’s preload call the channels of dropped files, over their own', () => {
    for (const channel of ['library.dropFiles', 'media.dropFiles', 'layoutPresets.dropFile']) {
      for (const from of ['main', 'render', null] as const) {
        expect(channelAllowed(from, channel), `${from} ${channel}`).toBe(false);
      }
      expect(dropAllowed('main', channel)).toBe(true);
      expect(dropAllowed('render', channel)).toBe(false);
      expect(dropAllowed(null, channel)).toBe(false);
    }
    for (const channel of ['library.import', 'app.info', 'exportWorker.next', 42]) {
      expect(dropAllowed('main', channel)).toBe(false);
    }
  });

  it('lets nothing else call', () => {
    expect(channelAllowed(null, 'app.info')).toBe(false);
    expect(channelAllowed(null, 'exportWorker.next')).toBe(false);
  });

  it('tells the render window’s channels', () => {
    expect(isWorkerChannel('exportWorker.finish')).toBe(true);
    expect(isWorkerChannel('export.queue')).toBe(false);
    expect(isWorkerChannel(7)).toBe(false);
  });
});

describe('secureWebPreferences', () => {
  it('sandboxes every window and keeps Node.js out, whatever is added', () => {
    const secure = {
      preload: '/app/preload.cjs',
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
    };
    expect(secureWebPreferences('/app/preload.cjs')).toMatchObject(secure);
    expect(secureWebPreferences('/app/preload.cjs', { backgroundThrottling: false })).toMatchObject(
      { ...secure, backgroundThrottling: false },
    );
  });

  it('lets a window go without developer tools, and leaves them to Electron otherwise', () => {
    expect(secureWebPreferences('/app/preload.cjs', { devTools: false })).toMatchObject({
      devTools: false,
    });
    expect(secureWebPreferences('/app/preload.cjs')).not.toHaveProperty('devTools');
  });
});
