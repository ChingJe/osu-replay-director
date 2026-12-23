import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FakeElement, installFakeDom } from './fake-dom.ts';

vi.mock('../src/project/asset-keep.ts', () => ({ judgeLibrary: () => Promise.resolve(null) }));

const SHA = 'a'.repeat(64);
const ASSET = { sha256: SHA, type: 'wav', name: 'hit.wav', bytes: 1, addedAt: 0 };
const AWAY = {
  kind: 'folderAway',
  folder: '/library/assets',
  place: '/d',
  away: ['/library/assets'],
};
const NOTE = 'cannot be read while their folder is away';

let asked: string[];
let answerProblem: (problem: unknown) => void;

const list = (): FakeElement => FakeElement.body.querySelector('[data-library-list]')!;
const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

beforeEach(async () => {
  vi.resetModules();
  installFakeDom();
  asked = [];
  const problem = new Promise((resolve) => (answerProblem = resolve));
  const invoke = async (channel: string) => {
    asked.push(channel);
    if (channel === 'library.problem') return { ok: true, value: await problem };
    if (channel === 'assets.list') return { ok: true, value: [ASSET] };
    if (channel === 'assets.usage') {
      return { ok: true, value: [{ sha256: SHA, projects: ['One'], presets: [], queued: 0 }] };
    }
    return { ok: true, value: [] };
  };
  vi.stubGlobal('window', {
    ord: { invoke, on: () => () => {} },
    addEventListener: () => {},
    removeEventListener: () => {},
    setTimeout,
    clearTimeout,
    setInterval: () => 0,
    clearInterval: () => {},
  });
  const { openMediaLibrary } = await import('../src/studio/media-library/media-library-window.ts');
  openMediaLibrary({ project: null });
  await settle();
});

afterEach(() => vi.unstubAllGlobals());

it('reads who uses the files without waiting to hear whether their folder is away', () => {
  expect(asked).toContain('assets.usage');
  expect(list().textContent).toContain('1 project');
});

it('says that the folder is away once that is answered', async () => {
  const { forgetAsset } = await import('../src/assets/asset-catalogue.ts');
  forgetAsset(SHA);
  answerProblem(AWAY);
  await settle();
  expect(list().textContent).toContain(NOTE);
});

it('draws nothing for an answer that comes after the window is closed', async () => {
  const shown = list();
  const { forgetAsset } = await import('../src/assets/asset-catalogue.ts');
  forgetAsset(SHA);
  FakeElement.body.querySelector('[data-action="cancel"]')!.click();
  await settle();
  const before = shown.textContent;
  answerProblem(AWAY);
  await settle();
  expect(shown.textContent).toBe(before);
});
