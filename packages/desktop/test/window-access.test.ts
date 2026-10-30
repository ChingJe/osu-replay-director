/**
 * Who may call what over IPC: only the app's top-level page in one of its windows, the main
 * window everything but the render window's channels, the render window only its own and the
 * reads an export needs; and the windows' security settings.
 */
import { describe, expect, it } from 'vitest';
import {
  channelAllowed,
  dropAllowed,
  isWorkerChannel,
  secureWebPreferences,
  senderWindow,
} from '../src/window-access.ts';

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

describe('channelAllowed', () => {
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
      'osuApi.avatar',
      'assets.list',
    ]) {
      expect(channelAllowed('render', channel)).toBe(true);
    }
    for (const channel of [
      'library.import',
      'library.dropFiles',
      'dialog.openImportFiles',
      'library.delete',
      'library.checkMove',
      'library.move',
      'sources.configure',
      'ffmpeg.configure',
      'dialog.pickExecutable',
      'profiles.dropFile',
      'export.enqueue',
      'export.cancel',
      'osuApi.connect',
      'osuApi.downloadReplay',
      'dialog.pickFolder',
      'dialog.pickAsset',
      'assets.removeUnused',
      'shell.openFolder',
      'window.setFullScreen',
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
    for (const channel of ['library.dropFiles', 'profiles.dropFile']) {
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
});
