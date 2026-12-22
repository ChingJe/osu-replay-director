/** The removal confirmation asks again when who uses the files changed while it was open. */
import type { AssetUsage } from '@ord/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const usages: AssetUsage[][] = [];
const dialogs: { title: string; body: readonly (Node | string)[] }[] = [];
/** What the user does in the dialog about to be shown, by number of the dialog (from 0). */
let onDialog: (box: { checked: boolean } | null, shownCount: number) => void = () => {};
let reads = 0;

vi.mock('../src/project/asset-keep.ts', () => ({
  usageForRemoval: async () => {
    reads++;
    return { usage: usages[Math.min(reads, usages.length) - 1] ?? [], held: new Set<string>() };
  },
}));
/** Why the project would refuse to have the files taken out. */
let refusal: string | null = null;
const committed: (readonly { sha256: string }[])[] = [];
vi.mock('../src/studio/media/media-remove.ts', () => ({
  projectWithoutAll: () => ({
    ok: true,
    change: { media: [] },
    uses: { clips: 1, elements: 0 },
    layoutChanged: false,
  }),
  removalRefusal: () => refusal,
  commitRemoval: (_state: unknown, files: readonly { sha256: string }[]) => {
    committed.push(files);
    return null;
  },
}));
// No DOM here: the dialog's elements are plain objects (the check box is the label's first child).
vi.mock('../src/dom.ts', () => ({
  el: (tag: string, _props: unknown, children?: unknown[]) => ({
    tag,
    children: children ?? [],
    checked: false,
    disabled: false,
  }),
}));
vi.mock('../src/ui/confirm-dialog.ts', () => ({
  confirmDialog: async (options: { title: string; body: readonly (Node | string)[] }) => {
    dialogs.push(options);
    const label = options.body.find(
      (part) => typeof part === 'object' && (part as { tag?: string }).tag === 'label',
    ) as { children: { checked: boolean }[] } | undefined;
    onDialog(label?.children[0] ?? null, dialogs.length);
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
  committed.length = 0;
  refusal = null;
  onDialog = () => {};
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

  it('does not ask again when the same users come back in another order', async () => {
    const both = (names: string[]): AssetUsage[] => {
      const [entry] = usage(names);
      return [{ ...entry!, projects: [...entry!.projects].reverse() } as AssetUsage];
    };
    usages.push(usage(['A', 'B']), both(['A', 'B']));
    const answer = await askRemoval('unlink', [FILE], null);
    expect(dialogs).toHaveLength(1);
    expect(answer.status).toBe('confirmed');
  });

  it('asks again at most three times, then goes on with what was last shown', async () => {
    for (const names of [
      ['A'],
      ['A', 'B'],
      ['A', 'B', 'C'],
      ['A', 'B', 'C', 'D'],
      ['A', 'B', 'C', 'D', 'E'],
    ]) {
      usages.push(usage(names));
    }
    const answer = await askRemoval('unlink', [FILE], null);
    expect(dialogs).toHaveLength(4);
    expect(answer.status).toBe('confirmed');
  });

  it('keeps the project box ticked when the dialog is shown again', async () => {
    usages.push(usage(['A']), usage(['A', 'B']), usage(['A', 'B']));
    const seen: boolean[] = [];
    onDialog = (box, count) => {
      seen.push(box?.checked ?? false);
      if (count === 1 && box !== null) box.checked = true;
    };
    const project = { state: { committed: { media: [{}] } }, projectId: () => null };
    const answer = await askRemoval('unlink', [FILE], project as never);
    expect(seen).toEqual([false, true]);
    if (answer.status !== 'confirmed') throw new Error('not confirmed');
    expect(await answer.carryOut(async () => [KEY])).toEqual({ removed: [KEY], problem: null });
    expect(committed).toEqual([[FILE]]);
  });
});

describe('a confirmed removal', () => {
  const OTHER = { ...FILE, sha256: 'b'.repeat(64), name: 'intro.png' };
  const confirmed = async (ticked = true) => {
    usages.push([]);
    onDialog = (box) => {
      if (box !== null) box.checked = ticked;
    };
    const state = { committed: { media: [{}] }, lineage: {}, closed: false, dragging: false };
    const project = { state, projectId: () => null };
    const answer = await askRemoval('unlink', [FILE, OTHER], project as never);
    if (answer.status !== 'confirmed') throw new Error('not confirmed');
    return { state, answer };
  };

  it('takes only the files that left the library out of the project, after they did', async () => {
    const { answer } = await confirmed();
    const done = await answer.carryOut(async () => {
      expect(committed).toEqual([]);
      return [OTHER.sha256];
    });
    expect(done).toEqual({ removed: [OTHER.sha256], problem: null });
    expect(committed).toEqual([[OTHER]]);
  });

  it('leaves the project alone when no file went, and when the box was not ticked', async () => {
    const { answer } = await confirmed();
    await answer.carryOut(async () => []);
    const unticked = await confirmed(false);
    await unticked.answer.carryOut(async () => [KEY]);
    expect(committed).toEqual([]);
  });

  it('removes nothing from the library when the project would refuse it', async () => {
    const { answer } = await confirmed();
    refusal = 'Video 1 is locked';
    const remove = vi.fn(async () => [KEY]);
    expect(await answer.carryOut(remove)).toEqual({ removed: [], problem: 'Video 1 is locked' });
    expect(remove).not.toHaveBeenCalled();
  });

  it('does not change another version that was opened meanwhile', async () => {
    const { answer, state } = await confirmed();
    const done = await answer.carryOut(async () => {
      state.lineage = {};
      return [KEY];
    });
    expect(done.problem).toBe(
      '“logo.png” was not removed from the project: another version was opened.',
    );
    expect(committed).toEqual([]);
  });
});
