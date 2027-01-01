/**
 * A list the user has open in a select of the inspector stays open when the panel is drawn again
 * (the playhead moved, files arrived, a skin loaded), on a stand-in document: the real inspector
 * with a clip panel that has one Select. It closes when the clip selected has no such select any
 * more, or its options changed. The panel is not drawn again while a press that began in it goes on.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onePlay, playfieldClipsOf } from '@ord/core/edit';
import type { Inspector as InspectorType } from '../src/studio/panel/inspector.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { FakeElement, allOf, documentListeners, installFakeDom } from './fake-dom.ts';
import { newState } from './project-fixtures.ts';
import { FAILED, wholeProject } from './skin-project.ts';

const SKINS = ['clean', 'flat', 'neon'].map((value) => ({ value, label: `Skin ${value}` }));

/** What the stand-in clip panel's select has, and what it was last asked to pick. */
const panel = vi.hoisted(() => ({
  options: [] as { value: string; label: string }[],
  withSelect: true,
  picked: [] as string[],
}));
vi.mock('../src/studio/panel/clip-panel.ts', async () => {
  const { Select } = await import('../src/ui/select.ts');
  return {
    clipPanel: (_ctx: PanelContext, _id: string) => {
      const row = document.createElement('div');
      if (panel.withSelect) {
        row.append(
          new Select<string>({
            label: 'Skin',
            name: 'clip-skin',
            options: panel.options,
            value: 'flat',
            onChange: (value) => panel.picked.push(value),
          }).element,
        );
      }
      return [row];
    },
  };
});

const { Inspector } = await import('../src/studio/panel/inspector.ts');

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720, addEventListener: () => {} });
  vi.stubGlobal('getComputedStyle', () => ({ paddingTop: '0', paddingBottom: '0' }));
  vi.stubGlobal('HTMLInputElement', class {});
  vi.stubGlobal('HTMLTextAreaElement', class {});
  panel.options = SKINS;
  panel.withSelect = true;
  panel.picked = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** An inspector over a project with a gameplay clip selected, and the playhead it reads (ms). */
function inspector() {
  const state = newState(wholeProject(), FAILED);
  const [playfield] = playfieldClipsOf(state.timeline);
  state.selectClip(playfield!.id);
  const clock = { playhead: 0 };
  const noRows: readonly unknown[] = [];
  const config = {
    state,
    seed: () => ({}),
    facts: () => onePlay(FAILED),
    frameMs: () => 10,
    files: {},
    styleFolds: {},
    replayMods: () => [],
    drawnMods: () => [],
    playNames: () => [],
    boardRows: () => null,
    boardOrder: () => null,
    playEndPlace: () => null,
    newRow: () => null,
    boardsVersion: () => 0,
    rowSelection: { subscribe: () => () => undefined, rowsFor: () => noRows },
    rowPictures: () => ({}),
    boxes: () => new Map(),
    secondSceneData: () => null,
    sceneData: () => null,
    scenesLoad: () => null,
    undrawnOf: () => undefined,
    playhead: () => clock.playhead,
    seek: () => undefined,
    play: () => undefined,
    keys: () => ({ selection: null }),
    reveal: () => undefined,
    refreshFiles: () => undefined,
    openMixer: () => undefined,
    website: { version: 0, hint: () => null, videoSections: () => [] },
    keeper: { face: '', on: false, available: false, loading: false, busy: null, dataOf: null },
  };
  const made = new Inspector(config as never) as InspectorType;
  made.update();
  return { made, state, clock, playfield: playfield! };
}

const body = (made: InspectorType): FakeElement =>
  (made.element as unknown as FakeElement).querySelector('[data-studio="inspector"]')!;
const select = (made: InspectorType): FakeElement | null =>
  allOf(body(made), '[data-select="clip-skin"]')[0] ?? null;
const list = (made: InspectorType): FakeElement => allOf(select(made)!, '[role="listbox"]')[0]!;
const isOpen = (made: InspectorType): boolean => list(made).classList.contains('is-open');
const option = (made: InspectorType, value: string): FakeElement =>
  allOf(select(made)!, '[role="option"]').find(
    (entry) => entry.getAttribute('data-value') === value,
  )!;

/** Opens the select's list, scrolled and on the item `neon`, as a user would have it. */
function openIt(made: InspectorType): void {
  allOf(select(made)!, '.select__btn')[0]!.click();
  list(made).scrollTop = 29;
  option(made, 'neon').focus();
}

describe('a select of the inspector whose panel is drawn again while its list is open', () => {
  it('is not drawn again as the playhead moves while its list is open, and is when it closes', () => {
    const { made, clock } = inspector();
    openIt(made);
    const before = select(made);
    for (const frame of [1, 2, 3]) {
      clock.playhead = frame * 100;
      made.update();
      // The very items a press began on are still on the page.
      expect(select(made), `frame ${frame}`).toBe(before);
      expect(isOpen(made), `frame ${frame}`).toBe(true);
      expect(list(made).scrollTop).toBe(29);
      expect(FakeElement.focused).toBe(option(made, 'neon'));
    }
    option(made, 'neon').click();
    expect(isOpen(made)).toBe(false);
    // The first update after it closes draws what was missed.
    made.update();
    expect(select(made)).not.toBe(before);
  });

  it('stays open when the panel is made to draw again (a skin loaded, files arrived)', () => {
    const { made } = inspector();
    openIt(made);
    made.redraw();
    expect(isOpen(made)).toBe(true);
    expect(FakeElement.focused).toBe(option(made, 'neon'));
    // A choice is the one of the panel drawn last.
    option(made, 'clean').click();
    expect(panel.picked).toEqual(['clean']);
    expect(isOpen(made)).toBe(false);
  });

  it('stays closed when it was closed', () => {
    const { made } = inspector();
    made.redraw();
    expect(isOpen(made)).toBe(false);
  });

  it('closes when the panel is drawn for something that has no such select, and lets go of the document', () => {
    const { made } = inspector();
    openIt(made);
    const opened = documentListeners.filter((entry) => entry.type === 'pointerdown');
    expect(opened).toHaveLength(1);
    panel.withSelect = false;
    made.redraw();
    expect(select(made)).toBeNull();
    expect(opened[0]!.signal!.aborted).toBe(true);
  });

  it('closes when the options of the select changed', () => {
    const { made } = inspector();
    openIt(made);
    const opened = documentListeners.find((entry) => entry.type === 'pointerdown')!;
    panel.options = SKINS.slice(0, 2);
    made.redraw();
    expect(opened.signal!.aborted).toBe(true);
    expect(select(made)).not.toBeNull();
    expect(isOpen(made)).toBe(false);
  });
});

describe('an inspector whose panel has a button pressed', () => {
  it('is not drawn again while the press goes on, so that the release lands on the same button', () => {
    const { made, clock } = inspector();
    const before = select(made);
    body(made).dispatch('pointerdown');
    expect(documentListeners.some((entry) => entry.type === 'pointerup')).toBe(true);
    clock.playhead = 300;
    made.update();
    made.redraw();
    expect(select(made)).toBe(before);
  });

  it('is drawn again once the press is let go and its click had its turn', () => {
    vi.useFakeTimers();
    try {
      const { made, clock } = inspector();
      const before = select(made);
      body(made).dispatch('pointerdown');
      clock.playhead = 300;
      made.update();
      expect(select(made)).toBe(before);
      for (const entry of documentListeners)
        if (entry.type === 'pointerup' && entry.signal?.aborted !== true)
          entry.listener({ buttons: 0 });
      // The release itself draws nothing: the click comes first.
      expect(select(made)).toBe(before);
      vi.runAllTimers();
      expect(select(made)).not.toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is not drawn again for a release when it is pressed again before that release’s click had its turn', () => {
    vi.useFakeTimers();
    try {
      const { made, clock } = inspector();
      const before = select(made);
      const release = (): void => {
        for (const entry of documentListeners)
          if (entry.type === 'pointerup' && entry.signal?.aborted !== true)
            entry.listener({ buttons: 0 });
      };
      body(made).dispatch('pointerdown');
      clock.playhead = 300;
      made.update();
      release();
      body(made).dispatch('pointerdown');
      vi.runAllTimers();
      expect(select(made)).toBe(before);
      // The second press is let go: the panel catches up once its click had its turn.
      release();
      vi.runAllTimers();
      expect(select(made)).not.toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is drawn again as the playhead moves when no press is going on', () => {
    const { made, clock } = inspector();
    const before = select(made);
    clock.playhead = 300;
    made.update();
    expect(select(made)).not.toBe(before);
  });
});
