import { beforeEach, describe, expect, it, vi } from 'vitest';

// The window's constructor options are what is checked: the constructor is a stand-in that keeps
// them, and the window it makes answers the few calls `createRenderWindow` makes.
const created = vi.hoisted(() => ({ options: [] as Record<string, unknown>[] }));

vi.mock('electron', () => ({
  BrowserWindow: class {
    webContents = {
      on: () => undefined,
      setWindowOpenHandler: () => undefined,
    };
    constructor(options: Record<string, unknown>) {
      created.options.push(options);
    }
    loadURL(): Promise<void> {
      return Promise.resolve();
    }
  },
}));

const { createRenderWindow } = await import('../src/windows/render-window.ts');

/** Runs `body` as if on `platform` (the helper reads `process.platform` when none is given). */
function onPlatform(platform: NodeJS.Platform, body: () => void): void {
  const original = Object.getOwnPropertyDescriptor(process, 'platform')!;
  Object.defineProperty(process, 'platform', { ...original, value: platform });
  try {
    body();
  } finally {
    Object.defineProperty(process, 'platform', original);
  }
}

describe('createRenderWindow', () => {
  beforeEach(() => {
    created.options.length = 0;
  });

  const request = { preload: 'preload.js', pageUrl: 'app://export.html' };

  it('is transparent and frameless, with the same content, in a background run on Windows', () => {
    onPlatform('win32', () => createRenderWindow({ ...request, background: true }));
    expect(created.options[0]).toMatchObject({
      show: false,
      opacity: 0,
      frame: false,
      thickFrame: false,
      width: 304,
      height: 141,
    });
  });

  it('is left as it is on Windows when no background run is asked for', () => {
    onPlatform('win32', () => {
      createRenderWindow(request);
      createRenderWindow({ ...request, background: false });
    });
    expect(created.options).toHaveLength(2);
    for (const options of created.options) {
      expect(options).toMatchObject({ show: false, width: 320, height: 180 });
      for (const name of ['opacity', 'frame', 'thickFrame'])
        expect(options).not.toHaveProperty(name);
    }
  });

  it('is left as it is elsewhere, where Electron has no window opacity', () => {
    onPlatform('linux', () => createRenderWindow({ ...request, background: true }));
    expect(created.options[0]).not.toHaveProperty('opacity');
  });
});
