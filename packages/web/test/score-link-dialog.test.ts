/** "Paste score link": the dialog shows what its field asked for last, or the download under way. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { el } from '../src/dom.ts';
import type { ApiAccess } from '../src/shell/online/api-access.ts';
import { openScoreLinkDialog } from '../src/shell/online/score-link-dialog.ts';
import { quietFor, until } from '../../../test-support/timing.ts';
import { installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

const parts = vi.hoisted(() => ({ body: null as unknown, footer: null as unknown }));
vi.mock('../src/ui/dialog.ts', () => ({ openDialog: () => ({ ...parts, close: () => {} }) }));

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

let lookUps: string[];
/** What a look-up waits for before it answers. */
let website: Promise<void>;
let finishDownload: () => void;

beforeEach(() => {
  lookUps = [];
  website = Promise.resolve();
  installFakeDom();
  parts.body = el('div');
  parts.footer = el('div');
  vi.stubGlobal('window', {
    ord: {
      on: () => () => {},
      invoke: async (channel: string, request: { link: string }) => {
        if (channel === 'osuApi.scoreLink') {
          const number = lookUps.push(request.link);
          await website;
          return { ok: true, value: preview(number) };
        }
        await new Promise<void>((resolve) => (finishDownload = resolve));
        return { ok: true, value: { ok: true, id: 'r1', change: 'added' } };
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

function open() {
  openScoreLinkDialog({
    api: { usable: true, state: 'connected' } as ApiAccess,
    reveal: async () => null,
    play: () => {},
  });
  const body = parts.body as FakeElement;
  const input = body.querySelector('#score-link-input') as FakeElement & { value: string };
  return {
    input,
    lookUp: body.querySelector('[data-action="score-look-up"]')!,
    result: body.querySelector('#score-link-result')!,
    enter: (link: string): void => {
      input.value = link;
      input.dispatch('keydown', { key: 'Enter' });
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
  await until(() => finishDownload !== undefined);
  finishDownload();
  await until(() => result.dataset.state === 'done');
  expect(result.querySelector('[data-score="1"]')).not.toBeNull();
  expect([input.disabled, lookUp.disabled]).toEqual([false, false]);
});
