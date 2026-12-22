/** The Queue rows of Settings › Video export: three switches, each of its own preference. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { helpTopic } from '../src/help/topics.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { SETTING_ROWS } from '../src/settings/setting-rows.ts';
import { BUILDERS } from '../src/settings/settings-builders.ts';
import type { SettingsContext } from '../src/settings/settings-context.ts';
import { type FakeElement, installFakeDom } from './fake-dom.ts';

beforeEach(() => installFakeDom());
afterEach(() => vi.unstubAllGlobals());

const ROWS = [
  ['taskbar-progress', 'Taskbar progress', 'taskbarProgress'],
  ['flash-when-finished', 'Flash when finished', 'flashWhenFinished'],
  ['keep-awake', 'Keep the computer awake', 'keepAwake'],
] as const;

describe('the Queue settings', () => {
  it('are a group of their own at the end of Video export, each with its help', () => {
    const video = SETTING_ROWS.filter((row) => row.category === 'video').slice(-3);
    expect(video.map((row) => [row.id, row.label, row.group])).toEqual([
      ['taskbar-progress', 'Taskbar progress', 'Queue'],
      ['flash-when-finished', 'Flash when finished', undefined],
      ['keep-awake', 'Keep the computer awake', undefined],
    ]);
    for (const row of video) expect(helpTopic(row.help!)?.title).toBe(row.label);
  });

  it('tell when the computer stays awake', () => {
    expect(helpTopic('settings-keep-awake')!.body).toEqual([
      'The computer does not go to sleep while a video is being exported. The screen can still turn off. When the queue is paused, the video that is being exported is finished first.',
    ]);
  });

  it.each(ROWS)('%s turns its own preference off and on', (id, label, key) => {
    let prefs: Prefs = DEFAULT_PREFS;
    const ctx = {
      prefs: () => prefs,
      update: (patch: Partial<Prefs>) => {
        prefs = { ...prefs, ...patch };
      },
    } as unknown as SettingsContext;
    const row = BUILDERS[id]!.build(ctx) as unknown as FakeElement;
    const control = row.querySelector('[role="switch"]')!;
    expect(control.getAttribute('aria-label')).toBe(label);
    expect(control.getAttribute('aria-checked')).toBe('true');
    expect(row.textContent).toBe('On');
    control.click();
    expect(prefs.exportNotices).toEqual({ ...DEFAULT_PREFS.exportNotices, [key]: false });
    expect(row.textContent).toBe('Off');
    control.click();
    expect(prefs.exportNotices).toEqual(DEFAULT_PREFS.exportNotices);
  });
});
