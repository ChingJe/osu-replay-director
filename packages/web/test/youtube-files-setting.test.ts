import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { helpTopic } from '../src/help/topics.ts';
import { parseExportPrefs, withExportChoice } from '../src/prefs/export-prefs.ts';
import { DEFAULT_PREFS, parsePrefs } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { changedHalves, joinPrefs } from '../src/prefs/prefs-split.ts';
import { SETTING_ROWS } from '../src/settings/setting-rows.ts';
import { BUILDERS } from '../src/settings/settings-builders.ts';
import type { SettingsContext } from '../src/settings/settings-context.ts';
import { type FakeElement, installFakeDom } from './fake-dom.ts';

beforeEach(() => installFakeDom());
afterEach(() => vi.unstubAllGlobals());

it('is off until it is turned on, and is kept', () => {
  expect(DEFAULT_PREFS.export.youtubeFiles).toBe(false);
  expect(parseExportPrefs({ youtubeFiles: 'yes' }).youtubeFiles).toBe(false);
  const on: Prefs = { ...DEFAULT_PREFS, export: { ...DEFAULT_PREFS.export, youtubeFiles: true } };
  const { portable, machine } = changedHalves(on);
  expect(portable).toEqual({ export: { youtubeFiles: true } });
  expect(parsePrefs(joinPrefs(portable, machine)).export.youtubeFiles).toBe(true);
});

it('is what the export dialog was queued with', () => {
  const { video, output } = DEFAULT_PREFS.export;
  const kept = withExportChoice(DEFAULT_PREFS, { video, output, youtubeFiles: true });
  expect(kept.export).toEqual({ ...DEFAULT_PREFS.export, youtubeFiles: true });
});

it('has a row at the end of Output, with its help', () => {
  const rows = SETTING_ROWS.filter((row) => row.category === 'video');
  const at = rows.findIndex((row) => row.id === 'youtube-files');
  expect(rows[at - 1]!.id).toBe('file-name');
  expect(rows[at]).toMatchObject({ label: 'YouTube files' });
  expect(rows[at]!.group).toBeUndefined();
  expect(helpTopic(rows[at]!.help!)).toMatchObject({
    title: 'YouTube files',
    body: [
      'Saves two more files beside the video, with the video’s name: the thumbnail (PNG, 1280 × 720) and a text file with the YouTube title on its first line and the description below it. Both come from the project’s Thumbnail workspace. Nothing is uploaded.',
    ],
  });
  let prefs: Prefs = DEFAULT_PREFS;
  const ctx = {
    prefs: () => prefs,
    update: (patch: Partial<Prefs>) => {
      prefs = { ...prefs, ...patch };
    },
  } as unknown as SettingsContext;
  const row = BUILDERS['youtube-files']!.build(ctx) as unknown as FakeElement;
  expect(row.textContent).toBe('Off');
  row.querySelector('[role="switch"]')!.click();
  expect(row.textContent).toBe('On');
  expect(prefs.export).toEqual({ ...DEFAULT_PREFS.export, youtubeFiles: true });
});
