import { describe, expect, it } from 'vitest';
import { TARGETS } from '../src/tutorial/targets.ts';
import type { Facts } from '../src/tutorial/tour.ts';
import { TOURS } from '../src/tutorial/tours.ts';
import { FIRST_VIDEO } from '../src/tutorial/first-video.ts';

const library = (more: object = {}): Facts =>
  ({
    screen: 'library',
    ready: true,
    tab: 'beatmaps',
    choices: 0,
    dialog: null,
    exports: 0,
    ...more,
  }) as Facts;
const play = (more: object = {}): Facts =>
  ({
    screen: 'studio',
    ready: true,
    layout: null,
    playing: false,
    dialog: null,
    exports: 0,
    ...more,
  }) as Facts;

/** How many steps in a row `now` has done, from the step `id` on. */
function doneFrom(id: string, now: Facts, then: Facts): number {
  const from = FIRST_VIDEO.steps.findIndex((step) => step.id === id);
  let done = 0;
  while (FIRST_VIDEO.steps[from + done]?.done(now, then) === true) done++;
  return done;
}

describe('the targets', () => {
  it('are found by ids, roles, data attributes and names, not by classes or words', () => {
    for (const selector of Object.values(TARGETS)) {
      expect(selector).toMatch(
        /^(?:(?:dialog\[open\]|#[\w-]+|\[(?:data-[\w-]+|role|aria-label|aria-pressed)(?:="[\w-]+")?\])+\s?)+$/i,
      );
    }
  });
});

describe.each(TOURS)('the tutorial $name', ({ steps }) => {
  it('names each step once and has a line for each', () => {
    expect(new Set(steps.map((step) => step.id)).size).toBe(steps.length);
    for (const step of steps) expect(step.line).toMatch(/^[A-Z].*[^.]$/);
  });

  it('closes every name it opens', () => {
    const facts = [library(), library({ tab: 'replays' }), library({ tab: 'projects' }), play()];
    for (const step of steps) {
      for (const now of facts) {
        for (const shown of [true, false]) {
          const { text } = step.card(now, () => shown);
          expect(text.split('`').length % 2, text).toBe(1);
        }
      }
    }
  });
});

describe('what counts as done in the first video', () => {
  it('a beatmap or a replay the user picked, also the one picked already', () => {
    expect(doneFrom('pick', library(), library())).toBe(0);
    expect(doneFrom('pick', library({ choices: 1 }), library())).toBe(1);
    expect(doneFrom('pick', library({ tab: 'replays' }), library())).toBe(0);
  });

  it('a play opened from the library, whichever way', () => {
    expect(doneFrom('pick', play({ screen: 'player' }), library())).toBe(2);
    expect(doneFrom('pick', play(), library())).toBe(3);
  });

  it('a layout of the project, and the picture playing', () => {
    expect(doneFrom('layout', play(), play())).toBe(0);
    expect(doneFrom('layout', play({ layout: 'arc' }), play())).toBe(1);
    expect(doneFrom('watch', play({ screen: 'player', playing: true }), play())).toBe(0);
    expect(doneFrom('watch', play({ playing: true }), play())).toBe(1);
  });

  it('the export window, then its Export', () => {
    const open = play({ dialog: 'export' });
    expect(doneFrom('export-window', play({ dialog: 'help' }), play())).toBe(0);
    expect(doneFrom('export-window', open, play())).toBe(1);
    expect(doneFrom('export', play({ exports: 1 }), open)).toBe(1);
    expect(doneFrom('export', open, play({ exports: 1 }))).toBe(0);
  });

  it('the step of a closed tab points at the tab first', () => {
    const layout = FIRST_VIDEO.steps.find((step) => step.id === 'layout')!;
    expect(layout.card(play(), () => false).target).toBe('layouts-tab');
    expect(layout.card(play(), () => true).target).toBe('layouts');
  });
});
