/** "Paste score link": the download under way is what the dialog shows until it ends. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { el } from '../src/dom.ts';
import type { ApiAccess } from '../src/shell/online/api-access.ts';
import { openScoreLinkDialog } from '../src/shell/online/score-link-dialog.ts';
import { until } from '../../../test-support/timing.ts';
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
let finishDownload: () => void;

beforeEach(() => {
  lookUps = [];
  installFakeDom();
  parts.body = el('div');
  parts.footer = el('div');
  vi.stubGlobal('window', {
    ord: {
      on: () => () => {},
      invoke: async (channel: string, request: { link: string }) => {
        if (channel === 'osuApi.scoreLink') {
          lookUps.push(request.link);
          return { ok: true, value: preview(lookUps.length) };
        }
        await new Promise<void>((resolve) => (finishDownload = resolve));
        return { ok: true, value: { ok: true, id: 'r1', change: 'added' } };
      },
    },
  });
});
afterEach(() => vi.unstubAllGlobals());

it('takes no other link while a replay is downloaded, and then shows that download', async () => {
  openScoreLinkDialog({
    api: { usable: true, state: 'connected' } as ApiAccess,
    reveal: async () => null,
    play: () => {},
  });
  const body = parts.body as FakeElement;
  const input = body.querySelector('#score-link-input') as FakeElement & { value: string };
  const lookUp = body.querySelector('[data-action="score-look-up"]')!;
  const result = body.querySelector('#score-link-result')!;
  const enter = (link: string): void => {
    input.value = link;
    input.dispatch('keydown', { key: 'Enter' });
  };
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
