import type { ElectronApplication } from 'playwright';
import { describe, expect, it, vi } from 'vitest';
import { closeOrKill } from '../../../test-support/close-app.ts';

function fakeApp(
  overrides: Partial<Record<'process' | 'close', () => unknown>>,
): ElectronApplication {
  return {
    process: () => ({ pid: undefined, kill: vi.fn() }),
    close: () => Promise.resolve(),
    ...overrides,
  } as unknown as ElectronApplication;
}

describe('closeOrKill', () => {
  it('does nothing for an app that has already closed (process() throws)', async () => {
    const close = vi.fn(() => Promise.resolve());
    const app = fakeApp({
      process: () => {
        throw new TypeError("Cannot read properties of undefined (reading '_object')");
      },
      close,
    });
    await expect(closeOrKill(app)).resolves.toBeUndefined();
    expect(close).not.toHaveBeenCalled();
  });

  it('closes a live app without killing it', async () => {
    const kill = vi.fn();
    const close = vi.fn(() => Promise.resolve());
    await closeOrKill(fakeApp({ process: () => ({ pid: undefined, kill }), close }));
    expect(close).toHaveBeenCalledOnce();
    expect(kill).not.toHaveBeenCalled();
  });
});
