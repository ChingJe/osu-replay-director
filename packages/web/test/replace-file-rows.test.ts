import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fileRows } from '../src/studio/panel/clip-media.ts';
import type { EditOutcome } from '../src/project/studio-state.ts';
import { until } from '../../../test-support/timing.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';

const toasts = vi.hoisted(() => [] as unknown[][]);
vi.mock('../src/ui/toast.ts', () => ({ showToast: (...said: unknown[]) => toasts.push(said) }));

beforeEach(() => {
  installFakeDom();
  toasts.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function panel(outcome: EditOutcome | null) {
  const state = { timeline: {} };
  const drawn: string[] = [];
  let applied = 0;
  const draw = (): FakeElement[] => {
    const rows = fileRows(
      {
        state,
        files: { pick: async () => 'b'.repeat(64), name: () => 'new.png' },
        refreshFiles: () => undefined,
      } as never,
      'clip',
      { sha256: 'a'.repeat(64), name: 'old.png', changed: false, offline: false } as never,
      {
        types: ['png'],
        apply: () => {
          applied++;
          if (outcome?.ok === true) state.timeline = {};
          // The project tells the panel, which is drawn again, before `apply` returns.
          draw();
          return outcome;
        },
      },
    ) as unknown as FakeElement[];
    drawn.push(rows.map((row) => row.textContent).join(' '));
    return rows;
  };
  const replace = async (): Promise<void> => {
    const rows = draw();
    rows.flatMap((row) => allOf(row, '[data-studio="replace-file"]'))[0]!.click();
    await until(() => applied === 1);
    draw();
  };
  const change = (): void => {
    state.timeline = {};
    draw();
  };
  return { drawn, replace, change };
}

describe('the file rows of a clip', () => {
  it('say that the file was replaced', async () => {
    const { drawn, replace } = panel({ ok: true, label: 'Replace' });
    await replace();
    expect(drawn[0]).not.toContain('Replaced');
    expect(drawn.at(-1)).toContain('Replaced old.png with new.png');
    expect(toasts).toEqual([]);
  });

  it('say why it was not, and never that it was, when the project refuses it', async () => {
    const { drawn, replace, change } = panel({ ok: false, reason: 'Too long.' });
    await replace();
    change();
    expect(drawn.join(' ')).not.toContain('Replaced');
    expect(toasts).toEqual([['Too long.', 'warning']]);
  });

  it('say nothing of it when there was nothing to replace, also after the next edit', async () => {
    const { drawn, replace, change } = panel(null);
    await replace();
    change();
    expect(drawn.join(' ')).not.toContain('Replaced');
    expect(toasts).toEqual([]);
  });
});
