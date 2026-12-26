/**
 * "Paste score link": the dialog shows what its field asked for last, or the download under way;
 * once closed, it tells how the download ended in a notice and leaves the library as it is.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { el } from '../src/dom.ts';
import { IpcCallError } from '../src/ipc.ts';
import { describeError } from '../src/messages.ts';
import { PendingReveal } from '../src/shell/online/library-online.ts';
import type { IndexedReplay } from '../src/library/library-index.ts';
import type { ApiAccess } from '../src/shell/online/api-access.ts';
import { openScoreLinkDialog } from '../src/shell/online/score-link-dialog.ts';
import { quietFor, until } from '../../../test-support/timing.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

const parts = vi.hoisted(() => ({ body: null as unknown, footer: null as unknown }));
vi.mock('../src/ui/dialog.ts', () => ({
  openDialog: (options: { onClose?: () => void }) => ({
    ...parts,
    close: () => options.onClose?.(),
  }),
}));
const notices = vi.hoisted(() => [] as { text: string; kind: string }[]);
vi.mock('../src/ui/toast.ts', () => ({
  showToast: (text: string, kind: string) => notices.push({ text, kind }),
}));

const preview = (scoreId: number) => ({
  link: { scoreId },
  score: {
    scoreId,
    hasReplay: true,
    rank: 'A',
    mods: [],
    user: { username: 'someone', countryCode: null },
    endedAt: '2020-01-01T00:00:00Z',
    accuracy: 0.9,
    maxCombo: 1,
    statistics: { miss: 0 },
    pp: null,
  },
  beatmap: { artist: 'a', title: 't', version: 'v', creator: 'c', status: 'ranked' },
  libraryBeatmap: null,
});

const UNREACHABLE = new IpcCallError('API_UNREACHABLE', 'The osu! website cannot be reached.');

let lookUps: string[];
/** What a look-up waits for before it answers. */
let website: Promise<void>;
/** Ends the download under way: with the replay imported, or with `error`. */
let finishDownload: ((error?: IpcCallError) => void) | null;

beforeEach(() => {
  lookUps = [];
  notices.length = 0;
  finishDownload = null;
  website = Promise.resolve();
  installFakeDom();
  parts.body = el('div');
  parts.footer = el('div');
  vi.stubGlobal('window', {
    setTimeout,
    clearTimeout,
    ord: {
      on: () => () => {},
      invoke: async (channel: string, request: { link: string }) => {
        if (channel === 'osuApi.scoreLink') {
          const number = lookUps.push(request.link);
          await website;
          return { ok: true, value: preview(number) };
        }
        const error = await new Promise<IpcCallError | undefined>(
          (resolve) => (finishDownload = resolve),
        );
        return error === undefined
          ? { ok: true, value: { ok: true, id: 'r1', change: 'added' } }
          : { ok: false, error: { code: error.code, message: error.message } };
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

/**
 * Opens the dialog over a library that lists the replays whose ids are in `listed`; `shown`
 * gets each replay the library is switched to and selects, as the library screen does.
 */
function open(listed: string[] = []) {
  const shown: string[] = [];
  const pending = new PendingReveal<IndexedReplay>(
    (id) => (listed.includes(id) ? ({ id, difficulty: null } as unknown as IndexedReplay) : null),
    (replay) => shown.push(replay.id),
  );
  /** The replays the dialog waited for in the library's list. */
  const revealed: string[] = [];
  openScoreLinkDialog({
    api: { usable: true, state: 'connected' } as ApiAccess,
    reveal: (id, closed) => {
      revealed.push(id);
      return pending.wait(id, closed);
    },
    play: () => {},
  });
  const body = parts.body as FakeElement;
  const footer = parts.footer as FakeElement;
  const input = body.querySelector('#score-link-input') as FakeElement & { value: string };
  const result = body.querySelector('#score-link-result')!;
  const enter = (link: string): void => {
    input.value = link;
    input.dispatch('keydown', { key: 'Enter' });
  };
  return {
    input,
    lookUp: body.querySelector('[data-action="score-look-up"]')!,
    result,
    enter,
    shown,
    revealed,
    /** The library lists the replays in `listed` again. */
    list: () => pending.listed(),
    close: () => (footer.querySelector('.btn:not([data-action])') as FakeElement).click(),
    /** Looks a score up and starts the download of its replay. */
    download: async (): Promise<void> => {
      enter('https://osu.ppy.sh/scores/1');
      await until(() => result.dataset.state === 'preview');
      footer.querySelector('[data-action="score-download"]')!.click();
      await until(() => finishDownload !== null);
    },
  };
}

it.each([
  ['a text that is no link', 'not a link', 'invalid'],
  ['an empty field', '', 'idle'],
])('keeps what it says of %s when an earlier look-up ends', async (_what, text, state) => {
  const { result, enter } = open();
  let answer = (): void => {};
  website = new Promise<void>((resolve) => (answer = resolve));
  enter('https://osu.ppy.sh/scores/1');
  expect(result.dataset.state).toBe('loading');
  enter(text);
  expect(result.dataset.state).toBe(state);
  answer();
  await quietFor(50);
  expect(result.dataset.state).toBe(state);
  enter('https://osu.ppy.sh/scores/1');
  await until(() => result.dataset.state === 'preview');
});

it('takes no other link while a replay is downloaded, and then shows that download', async () => {
  const { input, lookUp, result, enter } = open();
  enter('https://osu.ppy.sh/scores/1');
  await until(() => result.dataset.state === 'preview');
  (parts.footer as FakeElement).querySelector('[data-action="score-download"]')!.click();
  expect([input.disabled, lookUp.disabled]).toEqual([true, true]);
  enter('https://osu.ppy.sh/scores/2');
  expect(lookUps).toHaveLength(1);
  expect(result.dataset.state).toBe('downloading');
  await until(() => finishDownload !== null);
  finishDownload!();
  await until(() => result.dataset.state === 'done');
  expect(result.querySelector('[data-score="1"]')).not.toBeNull();
  expect([input.disabled, lookUp.disabled]).toEqual([false, false]);
});

describe('a download that ends after the dialog was closed', () => {
  it('leaves the library as it is and tells of the replay in one notice', async () => {
    const dialog = open(['r1']);
    await dialog.download();
    dialog.close();
    finishDownload!();
    await until(() => notices.length > 0);
    dialog.list();
    await quietFor(50);
    expect(notices).toEqual([{ text: 'Downloaded the replay of someone.', kind: 'success' }]);
    expect(dialog.shown).toEqual([]);
  });

  it('selects nothing once closed while it waits for the library to list the replay', async () => {
    const listed: string[] = [];
    const dialog = open(listed);
    await dialog.download();
    finishDownload!();
    await until(() => dialog.revealed.length > 0);
    dialog.close();
    listed.push('r1');
    dialog.list();
    await until(() => notices.length > 0);
    await quietFor(50);
    expect(notices).toEqual([{ text: 'Downloaded the replay of someone.', kind: 'success' }]);
    expect(dialog.shown).toEqual([]);
  });

  it('tells of a failure in one notice', async () => {
    const dialog = open(['r1']);
    await dialog.download();
    dialog.close();
    finishDownload!(UNREACHABLE);
    await until(() => notices.length > 0);
    await quietFor(50);
    expect(notices).toEqual([{ text: describeError(UNREACHABLE), kind: 'error' }]);
    expect(dialog.shown).toEqual([]);
  });
});

describe('a download that ends while the dialog is open', () => {
  it('selects the replay in the library and shows the result in the dialog alone', async () => {
    const dialog = open(['r1']);
    await dialog.download();
    finishDownload!();
    await until(() => dialog.result.dataset.state === 'done');
    expect(dialog.shown).toEqual(['r1']);
    // Closed afterwards, nothing more is told or selected.
    dialog.close();
    await quietFor(50);
    expect(notices).toEqual([]);
    expect(dialog.shown).toEqual(['r1']);
  });

  it('shows a failure in the dialog alone', async () => {
    const dialog = open(['r1']);
    await dialog.download();
    finishDownload!(UNREACHABLE);
    await until(() => dialog.result.dataset.state === 'failed');
    expect(dialog.result.textContent).toBe(describeError(UNREACHABLE));
    await quietFor(50);
    expect(notices).toEqual([]);
    expect(dialog.shown).toEqual([]);
  });
});
