// What the new-look dialog does when a start is chosen: only the answer to the latest choice is
// used, the edit in progress is taken back by closing, a failed answer is told, and nothing is
// said after the dialog closed.
import { describe, expect, it } from 'vitest';
import { nextTurn } from '../../../test-support/timing.ts';
import type { LayoutPresetParts } from '@ord/core';
import { StartChoice } from '../src/studio/layout-presets/look-start-choice.ts';
import type { StartChoiceHost } from '../src/studio/layout-presets/look-start-choice.ts';

const PARTS: LayoutPresetParts = {};

function rig() {
  const log: string[] = [];
  const pending = new Map<
    string,
    { resolve: (lines: string[]) => void; reject: (e: Error) => void }
  >();
  const host: StartChoiceHost = {
    parts: (value) => (value === 'now' ? null : PARTS),
    preview: () => log.push('preview'),
    cancelPreview: () => log.push('cancel'),
    ask: (value) =>
      new Promise((resolve, reject) => {
        pending.set(value, { resolve, reject });
      }),
    tell: (lines, failed) => log.push(`tell ${failed ? 'failed ' : ''}${lines.join('|')}`),
    ready: (ready) => log.push(`ready ${ready}`),
  };
  return { log, pending, choice: new StartChoice(host, 'now') };
}

describe('choosing what a look folder starts from', () => {
  it('uses only the answer to the latest choice, whatever the order they come in', async () => {
    const { log, pending, choice } = rig();
    choice.choose('a');
    choice.choose('b');
    pending.get('b')!.resolve(['b is not held']);
    await nextTurn();
    pending.get('a')!.resolve(['a is not held']);
    await nextTurn();
    expect(log.filter((line) => line.startsWith('tell') && line !== 'tell ')).toEqual([
      'tell b is not held',
    ]);
    expect(log.filter((line) => line === 'ready true')).toHaveLength(1);
    expect(choice.current).toBe('b');
  });

  it('is not ready until the answer for the choice shown has come', async () => {
    const { log, pending, choice } = rig();
    choice.choose('a');
    expect(log).toContain('ready false');
    expect(log).not.toContain('ready true');
    pending.get('a')!.resolve([]);
    await nextTurn();
    expect(log).toContain('ready true');
  });

  it('takes the edit in progress back when it closes, and says nothing of answers that come later', async () => {
    const { log, pending, choice } = rig();
    choice.choose('a');
    choice.close();
    expect(log.filter((line) => line === 'cancel')).toHaveLength(1);
    pending.get('a')!.resolve(['late']);
    await nextTurn();
    expect(log.some((line) => line.includes('late'))).toBe(false);
    expect(log).not.toContain('ready true');
  });

  it('shows nothing and cancels nothing for the project as it is', async () => {
    const { log, choice } = rig();
    choice.choose('now');
    choice.close();
    expect(log).not.toContain('preview');
    expect(log).not.toContain('cancel');
  });

  it('takes the edit back once when a start gives way to the project', () => {
    const { log, choice } = rig();
    choice.choose('a');
    choice.choose('now');
    choice.close();
    expect(log.filter((line) => line === 'cancel')).toHaveLength(1);
  });

  it('tells a start that cannot be drawn or asked about, and stays not ready', async () => {
    const { log, pending, choice } = rig();
    choice.choose('a');
    pending.get('a')!.reject(new Error('no answer'));
    await nextTurn();
    expect(log).toContain('tell failed no answer');
    expect(log).not.toContain('ready true');
  });
});
