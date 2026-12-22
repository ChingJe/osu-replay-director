// What the new-look dialog does when a start is chosen: only the answer to the latest choice is
// used, the edit in progress is taken back by closing, a failed answer is told, and nothing is
// said after the dialog closed.
import { describe, expect, it } from 'vitest';
import { nextTurn } from '../../../test-support/timing.ts';
import type { LayoutPresetParts } from '@ord/core';
import { StartChoice } from '../src/studio/layout-presets/look-start-choice.ts';
import type { StartChoiceHost } from '../src/studio/layout-presets/look-start-choice.ts';

const PARTS: LayoutPresetParts = {};

type Found = { unheld: string[]; refusal: string | null };

function rig(start = 'now', fallback?: string, prepare?: StartChoiceHost['prepare']) {
  const log: string[] = [];
  /** The starts the project cannot be drawn in. */
  const cannotDraw = new Set<string>();
  let current = start;
  const pending = new Map<
    string,
    { resolve: (found: Found) => void; reject: (e: Error) => void }
  >();
  const host: StartChoiceHost = {
    ...(prepare === undefined ? {} : { prepare }),
    parts: (value) => {
      current = value;
      return value === 'now' ? null : PARTS;
    },
    preview: () => {
      if (cannotDraw.has(current)) throw new Error('cannot be drawn');
      log.push('preview');
    },
    cancelPreview: () => log.push('cancel'),
    check: (value) =>
      new Promise((resolve, reject) => {
        pending.set(value, { resolve, reject });
      }),
    tell: (told) =>
      log.push(
        told.kind === 'unheld'
          ? `tell ${told.lines.join('|')}`
          : told.kind === 'none'
            ? 'tell '
            : `tell ${told.kind} ${told.text}`,
      ),
    ready: (ready) => log.push(`ready ${ready}`),
    chosen: (value) => log.push(`chosen ${value}`),
  };
  const held = (...unheld: string[]): Found => ({ unheld, refusal: null });
  return { log, pending, held, cannotDraw, choice: new StartChoice(host, start, fallback) };
}

describe('choosing what a look folder starts from', () => {
  it('takes the start before back at once, and draws nothing until what it needs is read', async () => {
    const read = new Map<string, () => void>();
    const { log, pending, choice } = rig('now', undefined, (value) =>
      value === 'plain' ? null : new Promise<void>((resolve) => read.set(value, resolve)),
    );
    choice.choose('plain');
    log.length = 0;
    choice.choose('a');
    expect(log).toContain('cancel');
    choice.choose('b');
    log.length = 0;
    read.get('a')!();
    await nextTurn();
    expect(log).toEqual([]);
    expect([...pending.keys()]).toEqual(['plain']);
    read.get('b')!();
    await nextTurn();
    expect(log).toContain('preview');
    expect([...pending.keys()]).toEqual(['plain', 'b']);
    choice.choose('a');
    choice.close();
    log.length = 0;
    read.get('a')!();
    await nextTurn();
    expect(log).toEqual([]);
  });

  it('uses only the answer to the latest choice, whatever the order they come in', async () => {
    const { log, pending, held, choice } = rig();
    choice.choose('a');
    choice.choose('b');
    pending.get('b')!.resolve(held('b is not held'));
    await nextTurn();
    pending.get('a')!.resolve(held('a is not held'));
    await nextTurn();
    expect(log.filter((line) => line.startsWith('tell') && line !== 'tell ')).toEqual([
      'tell b is not held',
    ]);
    expect(log.filter((line) => line === 'ready true')).toHaveLength(1);
    expect(choice.current).toBe('b');
  });

  it('is not ready until the answer for the choice shown has come', async () => {
    const { log, pending, held, choice } = rig();
    choice.choose('a');
    expect(log).toContain('ready false');
    expect(log).not.toContain('ready true');
    pending.get('a')!.resolve(held());
    await nextTurn();
    expect(log).toContain('ready true');
  });

  it('takes the edit in progress back when it closes, and says nothing of answers that come later', async () => {
    const { log, pending, held, choice } = rig();
    choice.choose('a');
    choice.close();
    expect(log.filter((line) => line === 'cancel')).toHaveLength(1);
    pending.get('a')!.resolve(held('late'));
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

  it('takes back what an earlier start drew when the next one cannot be drawn', () => {
    const { log, cannotDraw, choice } = rig();
    cannotDraw.add('bad');
    choice.choose('a');
    choice.choose('bad');
    expect(log).toContain('tell refused cannot be drawn');
    expect(log.filter((line) => line === 'cancel')).toHaveLength(1);
    // Nothing is left to take back at the close.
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

  it('tells a step that would be refused, and stays not ready, before anything is written', async () => {
    const { log, pending, choice } = rig();
    choice.choose('a');
    pending.get('a')!.resolve({ unheld: [], refusal: 'A track of the look is locked' });
    await nextTurn();
    expect(log).toContain('tell refused A track of the look is locked');
    expect(log).not.toContain('ready true');
  });
});

describe('the start the dialog opens with', () => {
  it('stays on the layout preset the project is in when the folder holds all of it', async () => {
    const { log, pending, held, choice } = rig('mine', 'arc');
    choice.begin();
    pending.get('mine')!.resolve(held());
    await nextTurn();
    expect(choice.current).toBe('mine');
    expect(log.filter((line) => line.startsWith('chosen'))).toEqual([]);
    expect(log).toContain('ready true');
  });

  it('goes to the fallback when the folder does not hold all of it, once', async () => {
    const { log, pending, held, choice } = rig('mine', 'arc');
    choice.begin();
    pending.get('mine')!.resolve(held('the skin'));
    await nextTurn();
    expect(choice.current).toBe('arc');
    expect(log.filter((line) => line.startsWith('chosen'))).toEqual(['chosen arc']);
    // The fallback is asked about as any start is, and does not fall back again.
    pending.get('arc')!.resolve(held('the cursor'));
    await nextTurn();
    expect(choice.current).toBe('arc');
    expect(log).toContain('tell the cursor');
    expect(log).toContain('ready true');
  });

  it('does not go anywhere once the person chose', async () => {
    const { log, pending, held, choice } = rig('mine', 'arc');
    choice.begin();
    choice.choose('other');
    pending.get('mine')!.resolve(held('the skin'));
    pending.get('other')!.resolve(held('the skin'));
    await nextTurn();
    expect(choice.current).toBe('other');
    expect(log.filter((line) => line.startsWith('chosen'))).toEqual([]);
  });
});
