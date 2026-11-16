/** The removal confirmation asks again when who uses the files changed while it was open. */
import type { AssetUsage } from '@ord/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const usages: AssetUsage[][] = [];
const dialogs: { title: string; body: readonly (Node | string)[] }[] = [];
let reads = 0;

vi.mock('../src/project/asset-keep.ts', () => ({
  usageForRemoval: async () => {
    reads++;
    return { usage: usages[Math.min(reads, usages.length) - 1] ?? [], held: new Set<string>() };
  },
}));
// No DOM here: the dialog's elements are plain objects.
vi.mock('../src/dom.ts', () => ({ el: () => ({}) }));
vi.mock('../src/ui/confirm-dialog.ts', () => ({
  confirmDialog: async (options: { title: string; body: readonly (Node | string)[] }) => {
    dialogs.push(options);
    return true;
  },
}));

const { askRemoval } = await import('../src/studio/media/library-removal.ts');

const KEY = 'a'.repeat(64);
const FILE = { sha256: KEY, name: 'logo.png', linked: false, copied: false, onDisk: 10 };
const usage = (names: string[]): AssetUsage[] => [
  {
    sha256: KEY,
    projects: names.map((name, index) => ({ id: `p${index}`, name, places: [] })),
    layoutPresets: [],
    queuedJobs: 0,
    unreadable: 0,
  } as unknown as AssetUsage,
];

beforeEach(() => {
  usages.length = 0;
  dialogs.length = 0;
  reads = 0;
});

describe('askRemoval', () => {
  it('confirms at once when nothing changed while the dialog was open', async () => {
    usages.push(usage(['A']));
    const answer = await askRemoval('unlink', [FILE], null);
    expect(answer.status).toBe('confirmed');
    expect(dialogs).toHaveLength(1);
    expect(reads).toBe(2);
  });

  it('shows the dialog again with the new users when a project saved meanwhile uses the file', async () => {
    usages.push(usage(['A']), usage(['A', 'B']), usage(['A', 'B']));
    const answer = await askRemoval('unlink', [FILE], null);
    expect(dialogs).toHaveLength(2);
    expect(dialogs[1]!.body.length).toBeGreaterThanOrEqual(dialogs[0]!.body.length);
    expect(answer.status).toBe('confirmed');
  });
});
