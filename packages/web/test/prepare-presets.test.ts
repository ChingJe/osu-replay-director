import { beforeEach, expect, it, vi } from 'vitest';

const made = vi.hoisted(() => [] as string[]);
vi.mock('@ord/core', () => ({
  BUILTIN_STYLES: {
    styles: ['a', 'b', 'c'].map((id) => ({
      get options() {
        made.push(id);
        return [];
      },
    })),
  },
  BUILTIN_LAYOUT_PRESETS: [
    {
      get parts() {
        made.push('preset');
        return {};
      },
    },
  ],
}));

import { prepareBuiltinPresets } from '../src/layout-presets/prepare-presets.ts';
import type { IdleWindow } from '../src/layout-presets/prepare-presets.ts';

type Work = Parameters<IdleWindow['requestIdleCallback']>[0];

/** A window whose idle times are given one by one: the time left at each look at the deadline, ms. */
function idleWindow() {
  const waiting: Work[] = [];
  const win: IdleWindow = { requestIdleCallback: (work) => waiting.push(work) };
  const idle = (...left: number[]): void => {
    waiting.shift()!({ timeRemaining: () => left.shift() ?? 0 });
  };
  return { win, waiting, idle };
}

beforeEach(() => void made.splice(0));

it('makes nothing until the page is idle, then the styles before the presets, over several idle times', () => {
  const { win, waiting, idle } = idleWindow();
  prepareBuiltinPresets(win);
  expect(made).toEqual([]);
  idle(50, 35);
  expect(made).toEqual(['a', 'b']);
  idle(50, 40, 30);
  expect(made).toEqual(['a', 'b', 'c', 'preset']);
  expect(waiting).toHaveLength(0);
});

it('leaves the short idle time between the frames of an animation alone', () => {
  const { win, waiting, idle } = idleWindow();
  prepareBuiltinPresets(win);
  idle(16);
  expect(made).toEqual([]);
  expect(waiting).toHaveLength(1);
});
