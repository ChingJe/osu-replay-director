/** What the page writes while the main process changes its services over, for a practice and back. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const call = vi.hoisted(() => vi.fn());
vi.mock('../src/ipc.ts', () => ({
  call,
  IpcCallError: class extends Error {},
}));
vi.mock('../src/ui/toast.ts', () => ({ showToast: vi.fn() }));
const blocked = vi.hoisted(() => ({ now: false }));
vi.mock('../src/ui/block-input.ts', () => ({
  blockInput: () => {
    blocked.now = true;
    return () => {
      blocked.now = false;
    };
  },
}));

type Practice = typeof import('../src/shell/practice.ts');

let practice: Practice;
let savesHeld: () => boolean;
let heldDuringCall: boolean | null;
let reloads: number;

beforeEach(async () => {
  vi.resetModules();
  practice = await import('../src/shell/practice.ts');
  ({ savesHeld } = await import('../src/save-problems.ts'));
  heldDuringCall = null;
  reloads = 0;
  blocked.now = false;
  vi.stubGlobal('location', { reload: () => reloads++ });
  vi.stubGlobal('sessionStorage', { setItem: () => {}, getItem: () => null, removeItem: () => {} });
});

afterEach(() => {
  vi.unstubAllGlobals();
  call.mockReset();
});

function answering(answer: () => Promise<unknown>): void {
  call.mockImplementation(async () => {
    heldDuringCall = savesHeld();
    return answer();
  });
}

describe('practice saves', () => {
  it('writes nothing once the practice is asked for, until the page loads again', async () => {
    answering(async () => ({}));
    expect(await practice.startPractice(null)).toBeNull();
    expect(heldDuringCall).toBe(true);
    expect(savesHeld()).toBe(true);
    expect(reloads).toBe(1);
  });

  it('writes again when the practice is refused', async () => {
    answering(() => Promise.reject(new Error('The disk is full.')));
    expect(await practice.startPractice(null)).not.toBeNull();
    expect(heldDuringCall).toBe(true);
    expect(savesHeld()).toBe(false);
    expect(reloads).toBe(0);
  });

  it('writes nothing of the practice once it leaves, even when the writes did not settle', async () => {
    answering(async () => ({}));
    const settle = vi.fn(async () => {
      expect(blocked.now).toBe(true);
      return false;
    });
    await practice.leavePractice(settle);
    expect(settle).toHaveBeenCalledOnce();
    expect(heldDuringCall).toBe(true);
    expect(savesHeld()).toBe(true);
    expect(blocked.now).toBe(true);
    expect(reloads).toBe(1);
  });

  it('writes again when leaving the practice fails, as it is still practising', async () => {
    answering(() => Promise.reject(new Error('The disk is full.')));
    await expect(practice.leavePractice(async () => true)).rejects.toThrow('The disk is full.');
    expect(heldDuringCall).toBe(true);
    expect(savesHeld()).toBe(false);
    expect(blocked.now).toBe(false);
    expect(reloads).toBe(0);
  });
});
