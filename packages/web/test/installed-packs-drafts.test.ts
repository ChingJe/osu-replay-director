// The drafts of the style folders next to the installed packs: which a page holds the pictures
// of, and which the grid of packs may offer.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const retained: ReadonlySet<string>[] = [];
vi.mock('../src/render/pack/pack-resources.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/render/pack/pack-resources.ts')>()),
  retainPackResources: (shas: ReadonlySet<string>) => {
    retained.push(shas);
  },
}));

const {
  addDraftPacks,
  currentStyles,
  holdDrafts,
  installedPacks,
  isDraftStyle,
  setInstalledPacks,
} = await import('../src/render/pack/installed-packs.ts');
const { draftPack } = await import('./style-folder-fixtures.ts');

// Drafts stay for as long as the page runs, so each test has drafts of its own.
const draftOf = (n: number): string => `draft-${String(n).repeat(16)}:combo.mine`;
const INSTALLED = 'mine:combo.mine';

beforeEach(() => {
  retained.length = 0;
  holdDrafts(new Set());
  setInstalledPacks([]);
});
afterEach(() => setInstalledPacks([]));

describe('the drafts of the style folders', () => {
  it('keep the pictures of the versions the folders show, and let go of the others', () => {
    const [SHOWN, OLD] = [draftOf(1), draftOf(2)] as [string, string];
    holdDrafts(new Set([SHOWN]));
    setInstalledPacks([draftPack(INSTALLED, '9')]);
    addDraftPacks([draftPack(SHOWN, '1'), draftPack(OLD, '2')]);
    const last = retained.at(-1)!;
    expect(last.has('1'.repeat(64))).toBe(true);
    expect(last.has('2'.repeat(64))).toBe(false);
    // An installed pack's are always kept.
    expect(last.has('9'.repeat(64))).toBe(true);
  });

  it('are drawn like installed packs, and told from them', () => {
    const SHOWN = draftOf(3);
    setInstalledPacks([draftPack(INSTALLED, '9')]);
    addDraftPacks([draftPack(SHOWN, '3')]);
    expect(currentStyles().get(SHOWN)).toBeDefined();
    expect(installedPacks().map((pack) => pack.manifest.id)).toContain(SHOWN);
    expect(installedPacks()[0]!.manifest.id).toBe(INSTALLED);
    expect(isDraftStyle(SHOWN)).toBe(true);
    expect(isDraftStyle(INSTALLED)).toBe(false);
  });

  it('are added once, and an installed pack of the same id wins', () => {
    const SHOWN = draftOf(4);
    const count = (): number =>
      installedPacks().filter((pack) => pack.manifest.id === SHOWN).length;
    addDraftPacks([draftPack(SHOWN, '4')]);
    addDraftPacks([draftPack(SHOWN, '4')]);
    expect(count()).toBe(1);
    setInstalledPacks([draftPack(SHOWN, '7')]);
    expect(isDraftStyle(SHOWN)).toBe(false);
    expect(count()).toBe(1);
    expect(installedPacks().find((pack) => pack.manifest.id === SHOWN)!.sha256).toBe(
      '7'.repeat(64),
    );
  });
});

describe('the follower of the style folders', () => {
  it('holds the pictures of the versions the folders show and no others', async () => {
    const { StyleLinks } = await import('../src/project/style-links.ts');
    const { settle, stateWithClip } = await import('./style-folder-fixtures.ts');
    const { until } = await import('../../../test-support/timing.ts');
    const [first, second] = [draftOf(7), draftOf(8)] as [string, string];
    const link = 'd'.repeat(32);
    const shown = {
      link,
      name: 'my-combo',
      kind: 'style' as const,
      type: 'combo' as const,
      revision: 1,
      versions: [
        { number: 1, styles: { '': first } },
        { number: 2, styles: { '': second } },
      ],
      shown: 2,
      families: { '': [first, second] },
      problems: [],
      omitted: 0,
      shownLayout: null,
      applied: null,
    };
    const links = new StyleLinks(() => 'p1', {
      follow: async () => [shown],
      drafts: async () => [draftPack(first, '7'), draftPack(second, '8')],
      show: async () => shown,
      useVersion: async () => ({ status: 'done', state: shown }),
      stop: async () => {},
      onChanged: () => () => {},
    });
    const { state } = stateWithClip();
    links.attach(state);
    links.sync(false);
    await until(() => links.states().length === 1);
    await settle();
    const last = retained.at(-1)!;
    expect(last.has('8'.repeat(64))).toBe(true);
    expect(last.has('7'.repeat(64))).toBe(false);
    links.dispose();
  });
});
