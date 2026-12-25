/** Ctrl+Alt+Shift+D of test builds says why nothing was saved, whatever failed. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { untilTurns } from '../../../test-support/timing.ts';

beforeEach(() => {
  vi.resetModules();
  vi.stubGlobal('__ORD_TEST_HOOKS__', true);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function pressed(save: () => Promise<string>): Promise<[string, string]> {
  const { installCaptureShortcut } = await import('../src/audio/capture/capture-shortcut.ts');
  let listener!: (event: unknown) => void;
  const target = {
    addEventListener: (_type: string, added: (event: unknown) => void) => {
      listener = added;
    },
    removeEventListener: () => {},
  };
  const said: [string, string][] = [];
  installCaptureShortcut(target as unknown as Window, {
    save,
    say: (message, kind) => said.push([message, kind]),
  });
  listener({
    ctrlKey: true,
    altKey: true,
    shiftKey: true,
    code: 'KeyD',
    preventDefault: () => {},
    stopPropagation: () => {},
  });
  await untilTurns(() => said.length > 0, { what: 'A message' });
  return said[0]!;
}

describe('the capture shortcut', () => {
  it('says so when the files cannot be made', async () => {
    const { audioCapture } = await import('../src/audio/capture/audio-capture.ts');
    vi.spyOn(audioCapture!, 'files').mockImplementation(() => {
      throw new RangeError('Invalid array length');
    });
    expect(await pressed(async () => 'folder')).toEqual([
      'The audio capture could not be saved: RangeError: Invalid array length',
      'error',
    ]);
  });

  it('says so when they cannot be saved, and where they are when they can', async () => {
    expect(await pressed(() => Promise.reject(new Error('no room')))).toEqual([
      'The audio capture could not be saved: Error: no room',
      'error',
    ]);
    expect(await pressed(async () => 'folder')).toEqual(['Audio capture saved to folder', 'info']);
  });
});
