import { describe, expect, it } from 'vitest';
import { TARGETS } from '../src/tutorial/targets.ts';
import { VERTICAL_SHORT } from '../src/tutorial/vertical-short.ts';
import type { StudioFacts } from '../src/studio/studio-facts.ts';
import type { Facts } from '../src/tutorial/tour.ts';
import { TOURS } from '../src/tutorial/tours.ts';
import { CHANGE_THE_LOOK } from '../src/tutorial/change-the-look.ts';
import { TIMELINE_EDITING } from '../src/tutorial/timeline-editing.ts';
import { PLAYER_INFO } from '../src/tutorial/player-info.ts';
import { FIRST_VIDEO } from '../src/tutorial/first-video.ts';

const library = (more: object = {}): Facts =>
  ({
    screen: 'library',
    ready: true,
    tab: 'beatmaps',
    choices: 0,
    dialog: null,
    exports: 0,
    list: null,
    choosingFile: false,
    ...more,
  }) as Facts;
const play = (more: object = {}): Facts =>
  ({
    screen: 'studio',
    ready: true,
    layout: null,
    playing: false,
    studio: null,
    dialog: null,
    exports: 0,
    list: null,
    choosingFile: false,
    ...more,
  }) as Facts;
const SHOWN: StudioFacts = {
  shape: 'vertical',
  platforms: 'off',
  playhead: 0,
  canStart: false,
  canEnd: false,
  play: { start: 0, end: 30_000, from: 0, length: 30_000 },
  razor: false,
  pieces: [],
  cuts: 0,
  elements: [],
  selected: [],
};
const studio = (more: Partial<StudioFacts> = {}, outside: object = {}): Facts =>
  play({ studio: { ...SHOWN, ...more }, ...outside });

/** How many steps in a row `now` has done, from the step `id` on. */
function doneFrom(id: string, now: Facts, then: Facts, { steps } = FIRST_VIDEO): number {
  const from = steps.findIndex((step) => step.id === id);
  let done = 0;
  while (steps[from + done]?.done(now, then) === true) done++;
  return done;
}

describe('the targets', () => {
  it('are found by ids, roles, data attributes and names, not by classes or words', () => {
    for (const selector of Object.values(TARGETS)) {
      expect(selector).toMatch(
        /^(?:(?:dialog\[open\]|#[\w-]+|\[(?:data-[\w-]+|role|aria-label|aria-pressed|aria-expanded)(?:="[\w:-]+")?\])+(?::enabled)?\s?)+$/i,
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
    const facts = [
      library(),
      library({ tab: 'replays' }),
      library({ tab: 'projects' }),
      play(),
      studio(),
    ];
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

describe('what counts as done in the vertical short', () => {
  const done = (id: string, now: Facts, then: Facts): number =>
    doneFrom(id, now, then, VERTICAL_SHORT);

  it('the other shape, the list of the platforms and one of them', () => {
    expect(done('shape', studio({ shape: 'horizontal' }), studio())).toBe(0);
    expect(done('shape', studio(), studio())).toBe(1);
    expect(done('areas', studio({}, { list: 'platform-areas' }), studio())).toBe(1);
    expect(done('areas', studio({}, { list: 'zoom' }), studio())).toBe(0);
    expect(done('platform', studio({ platforms: 'tiktok' }), studio())).toBe(1);
  });

  it('a playhead put where the video can start, not one that passes while it plays', () => {
    const there = { playhead: 8000, canStart: true };
    expect(done('seek-start', studio(there), studio())).toBe(1);
    expect(done('seek-start', studio(there, { playing: true }), studio())).toBe(0);
    expect(done('seek-start', studio(there), studio(there))).toBe(0);
    expect(done('seek-start', studio({ playhead: 31_000 }), studio())).toBe(0);
  });

  it('an end that leaves some of the play', () => {
    expect(done('seek-end', studio({ playhead: 900, canEnd: true }), studio())).toBe(0);
    expect(done('seek-end', studio({ playhead: 9000, canEnd: true }), studio())).toBe(1);
  });

  it('a video that starts later in the play, then one with less of it', () => {
    const late = { start: 0, end: 22_000, from: 8000, length: 22_000 };
    expect(done('start', studio({ play: late }), studio())).toBe(1);
    expect(done('start', studio(), studio())).toBe(0);
    expect(done('end', studio({ play: { ...late, length: 9000 } }), studio({ play: late }))).toBe(
      1,
    );
  });

  it('a tool the bar has no room for is pointed at where it is', () => {
    const step = VERTICAL_SHORT.steps.find(({ id }) => id === 'start')!;
    const at = (...shown: string[]): string =>
      step.card(studio({ canStart: true }), (name) => shown.includes(name)).target;
    expect(at('start-here', 'more-tools')).toBe('start-here');
    expect(at('more-tools')).toBe('more-tools');
    expect(at('more-tools', 'start-here-item')).toBe('start-here-item');
    expect(step.card(studio(), () => true).target).toBe('ruler');
  });
});

describe('what counts as done in the change of the look', () => {
  const looks = (...changes: object[]): StudioFacts['elements'] =>
    ['combo', 'pp'].map((id, i) => ({
      id,
      style: 'arc',
      position: '[0,0]',
      accent: '#4aa3df',
      player: null,
      ...changes[i],
    }));
  const then = studio({ elements: looks() });
  const done = (id: string, now: Partial<StudioFacts>, outside: object = {}): number =>
    doneFrom(id, studio({ elements: looks(), ...now }, outside), then, CHANGE_THE_LOOK);

  it('one element selected, not another clip nor several', () => {
    expect(done('element', { selected: ['pp'] })).toBe(1);
    expect(done('element', { selected: ['playfield'] })).toBe(0);
    expect(done('element', { selected: ['pp', 'combo'] })).toBe(0);
  });

  it('each change of an element, and only that one', () => {
    for (const [step, change] of [
      ['style', { style: 'block' }],
      ['move', { position: '[9,0]' }],
      ['accent', { accent: '#ff66aa' }],
    ] as const) {
      expect(done(step, { elements: looks({}, change) }), step).toBe(1);
      expect(done(step, {}), step).toBe(0);
      for (const other of ['style', 'move', 'accent'].filter((one) => one !== step)) {
        expect(done(other, { elements: looks({}, change) }), `${other} by ${step}`).toBe(0);
      }
    }
  });

  it('every element selected, with whatever else is', () => {
    expect(done('all', { selected: ['pp'] })).toBe(0);
    expect(done('all', { selected: ['playfield', 'pp', 'combo'] })).toBe(1);
  });

  it('the preset saved, not its window closed', () => {
    expect(done('save', {}, { dialog: 'layout-preset-save' })).toBe(1);
    expect(done('name', {}, { dialog: null })).toBe(0);
    expect(done('name', {}, { layout: 'layoutPreset:1' })).toBe(1);
  });

  it('a step whose selection is gone asks for it again', () => {
    const card = (id: string, now: Partial<StudioFacts>): string =>
      CHANGE_THE_LOOK.steps
        .find((step) => step.id === id)!
        .card(studio({ elements: looks(), ...now }), () => true).target;
    expect(card('style', { selected: [] })).toBe('monitor');
    expect(card('style', { selected: ['pp'] })).toBe('style-fold');
    expect(card('accent', { selected: ['pp'] })).toBe('timeline');
    expect(card('accent', { selected: ['pp', 'combo'] })).toBe('theme-accent');
  });
});

describe('what counts as done in the player information', () => {
  type Shown = NonNullable<StudioFacts['elements'][number]['player']>;
  const OWN: Shown = { name: null, picture: null, place: null, zoom: null };
  const cards = (player: Partial<Shown> = {}): StudioFacts['elements'] =>
    [{ ...OWN, ...player }, { ...OWN, ...player }, null].map((shows, i) => ({
      id: `card-${i}`,
      style: 'arc',
      position: '[0,0]',
      accent: '#4aa3df',
      player: shows,
    }));
  const then = studio({ elements: cards() });
  const done = (id: string, now: Partial<StudioFacts>, outside: object = {}): number =>
    doneFrom(id, studio({ elements: cards(), ...now }, outside), then, PLAYER_INFO);

  it('a clip that shows the player, also with the clips linked to it', () => {
    expect(done('card', { selected: ['card-0', 'background'] })).toBe(1);
    expect(done('card', { selected: ['card-2'] })).toBe(0);
  });

  it('every clip that shows the player, without those that do not', () => {
    expect(done('select', { selected: ['card-0'] })).toBe(0);
    expect(done('select', { selected: ['card-0', 'card-1'] })).toBe(1);
  });

  it('the list open, then a player filled in', () => {
    expect(done('list', {}, { list: 'player-fill' })).toBe(1);
    expect(done('fill', {}, { list: 'player-fill' })).toBe(0);
    expect(done('fill', { elements: cards({ name: 'Sample Player' }) })).toBeGreaterThan(0);
  });

  it('the file window open, and only a picture chosen after it', () => {
    expect(done('choose', {}, { choosingFile: true })).toBe(1);
    expect(done('picture', {}, { choosingFile: true })).toBe(0);
    expect(done('picture', { elements: cards({ picture: 'a' }) })).toBe(1);
  });

  it('the picture moved, and zoomed', () => {
    expect(done('frame', { elements: cards({ place: '0.5,0' }) })).toBe(1);
    expect(done('frame', { elements: cards({ zoom: 2 }) })).toBe(0);
    expect(done('zoom', { elements: cards({ zoom: 2 }) })).toBe(1);
  });
});

describe('what counts as done in the timeline editing', () => {
  const pieces = (...times: [start: number, end: number][]): StudioFacts['pieces'] =>
    times.map(([start, end], i) => ({ id: `p${i}`, start, end }));
  const ends = (end: number): Partial<StudioFacts> => ({
    play: { start: 0, end, from: 0, length: 1 },
  });
  const CUT = pieces([0, 10_000], [10_000, 20_000], [20_000, 30_000]);
  const then = studio({ pieces: CUT, cuts: 2 });
  const done = (id: string, now: Partial<StudioFacts>): boolean =>
    doneFrom(id, studio({ pieces: CUT, cuts: 2, ...now }), then, TIMELINE_EDITING) > 0;
  const says = (id: string, now: Partial<StudioFacts>, menu = false): string =>
    TIMELINE_EDITING.steps
      .find((step) => step.id === id)!
      .card(studio({ pieces: CUT, cuts: 2, ...now }), () => menu).text;

  it('a cut through every track, not through one', () => {
    expect(done('cut-end', { cuts: 3 })).toBe(true);
    expect(done('cut-end', { pieces: [...CUT, ...CUT] })).toBe(false);
    expect(says('cut-end', { razor: true, cuts: 1 })).toContain('one track only');
    expect(says('cut-end', { razor: false })).toContain('Razor');
  });

  it('the middle part selected, not another', () => {
    expect(done('middle', { selected: ['p1', 'sound'] })).toBe(true);
    expect(done('middle', { selected: ['p0'] })).toBe(false);
    expect(done('middle', { selected: ['p0', 'p1'] })).toBe(false);
    expect(says('middle', { selected: ['p0'] })).toContain('another clip');
  });

  it('the part taken out with its gap, and had back', () => {
    expect(done('ripple', ends(20_000))).toBe(true);
    expect(done('ripple', ends(30_000))).toBe(false);
    expect(says('ripple', { pieces: [CUT[0]!, CUT[2]!] })).toContain('left a gap');
    expect(says('ripple', {}, true)).toContain('Ripple delete');
    expect(done('undo', ends(40_000))).toBe(true);
  });

  it('two parts selected, and both trimmed', () => {
    expect(done('two', { selected: ['p0'] })).toBe(false);
    expect(done('two', { selected: ['p0', 'p1'] })).toBe(true);
    expect(done('trim', { pieces: pieces([0, 9000], [10_000, 20_000], [20_000, 30_000]) })).toBe(
      false,
    );
    expect(done('trim', { pieces: pieces([0, 9000], [10_000, 19_000], [20_000, 30_000]) })).toBe(
      true,
    );
  });
});
