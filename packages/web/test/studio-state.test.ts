/**
 * The studio's state: edits of the time line through `applyEdit`, a drag as one step, what a
 * refusal leaves, collapsing that is no step, and what an edit selects.
 */
import { describe, expect, it } from 'vitest';
import { defaultLayout } from '@ord/core';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { TimelineEdit } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import { FACTS, newState, newTimeline } from './project-fixtures.ts';

function project(): StudioProject {
  return {
    layout: defaultLayout(),
    theme: null,
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    layoutPresetId: null,
    edited: false,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
    thumbnailSource: { kind: 'project' },
    youtube: {} as StudioProject['youtube'],
  };
}

// The last clip of the main track is the one that moves later without running into another.
const playStart = (state: ReturnType<typeof newState>): number =>
  state.timeline.video.flatMap((t) => t.clips).find((c) => c.id === 'results')!.start;

describe('the edits of the time line', () => {
  it('leave the project and the draft as they were when refused, and say why', () => {
    const state = newState(project());
    const outcome = state.edit({
      op: 'move',
      clips: ['results'],
      delta: -1_000_000,
      alone: false,
    });
    expect(outcome.ok).toBe(false);
    expect(state.status).toBe((outcome as { reason: string }).reason);
    expect(state.undoLabel).toBeNull();
    // A refusal in the middle of a drag keeps what the drag showed.
    state.previewEdit({ op: 'move', clips: ['results'], delta: 100, alone: false });
    const shown = playStart(state);
    state.edit({ op: 'move', clips: ['results'], delta: -1_000_000, alone: false });
    expect(state.dragging).toBe(true);
    expect(playStart(state)).toBe(shown);
  });

  it('tell the panels to show what the project has when refused, or when a drag ends with nothing', () => {
    const state = newState(project());
    const heard: string[] = [];
    state.subscribe((change) => heard.push(change));
    const before = state.settled;
    // A refusal says why, and is told even when the same reason is said again.
    state.edit({ op: 'move', clips: ['results'], delta: -1_000_000, alone: false });
    const first = state.settled;
    expect(first).toBeGreaterThan(before);
    expect(heard).toContain('status');
    heard.length = 0;
    state.edit({ op: 'move', clips: ['results'], delta: -1_000_000, alone: false });
    expect(state.settled).toBeGreaterThan(first);
    expect(heard).toContain('status');
    // A drag whose every edit was refused leaves no draft: finishing it still tells.
    heard.length = 0;
    const ended = state.settled;
    state.previewEdit({ op: 'move', clips: ['results'], delta: -1_000_000, alone: false });
    state.finish('Move');
    expect(state.dragging).toBe(false);
    expect(state.settled).toBeGreaterThan(ended);
    expect(heard).toContain('status');
  });

  it('say why a drag is refused without telling the panels to draw again at every move', () => {
    const state = newState(project());
    const heard: string[] = [];
    state.subscribe((change) => heard.push(change));
    const before = state.settled;
    for (let move = 0; move < 5; move++) {
      state.previewEdit({ op: 'move', clips: ['results'], delta: -1_000_000 - move, alone: false });
    }
    expect(state.status).not.toBeNull();
    expect(state.settled).toBe(before);
    expect(heard).not.toContain('status');
    // The same reason is said once.
    expect(heard.filter((change) => change === 'message')).toHaveLength(1);
    // The drag ends: the panels show what the project has.
    state.finish('Move');
    expect(state.settled).toBeGreaterThan(before);
    expect(heard).toContain('status');
  });

  it('make a drag one step, and a refused step keeps the last accepted one', () => {
    const state = newState(project());
    const before = playStart(state);
    for (const delta of [200, 400, 600]) {
      state.previewEdit({ op: 'move', clips: ['results'], delta, alone: false });
    }
    // Refused (earlier than 0): the last accepted result stays.
    expect(
      state.previewEdit({ op: 'move', clips: ['results'], delta: -1_000_000, alone: false }).ok,
    ).toBe(false);
    expect(playStart(state)).toBeCloseTo(before + 600, 3);
    expect(state.undoLabel).toBeNull();
    state.finish('Move clips');
    expect(state.undoLabel).not.toBeNull();
    state.undo();
    expect(state.undoLabel).toBeNull();
    expect(playStart(state)).toBe(before);
  });

  it('can be several edits that make one step, and a refusal of any refuses them all', () => {
    const state = newState(project());
    const before = playStart(state);
    const move = (delta: number): TimelineEdit => ({
      op: 'move',
      clips: ['results'],
      delta,
      alone: false,
    });
    // Each edit works on what the one before made: 200 ms and then 300 ms.
    expect(state.edit([move(200), move(300)]).ok).toBe(true);
    expect(playStart(state)).toBeCloseTo(before + 500, 3);
    expect(state.undoLabel).toContain('Move');
    state.undo();
    expect(playStart(state)).toBe(before);
    expect(state.undoLabel).toBeNull();
    // The second is refused (earlier than 0): nothing of the first stays.
    const refused = state.edit([move(200), move(-1_000_000)]);
    expect(refused.ok).toBe(false);
    expect(playStart(state)).toBe(before);
    expect(state.undoLabel).toBeNull();
    // A drag of several edits shows live and is one step too.
    state.previewEdit([move(100), move(100)]);
    expect(playStart(state)).toBeCloseTo(before + 200, 3);
    state.finish('Move clips');
    expect(state.undoLabel).toContain('Move');
    expect(state.edit([]).ok).toBe(false);
  });

  it('are taken back by cancel', () => {
    const state = newState(project());
    state.previewEdit({ op: 'move', clips: ['results'], delta: 200, alone: false });
    expect(state.cancel()).toBe(true);
    expect(state.dragging).toBe(false);
    expect(state.undoLabel).toBeNull();
  });

  it('collapse a group without a step, and undo keeps it collapsed', () => {
    const state = newState(project());
    const group = state.timeline.groups.find((g) => g.kind === 'video' && g.collapsed)!;
    state.edit({ op: 'move', clips: ['results'], delta: 200, alone: false });
    const result = state.edit({ op: 'setGroup', group: group.id, patch: { collapsed: false } });
    expect(result.ok).toBe(true);
    expect(state.undoLabel).toContain('Move');
    expect(state.timeline.groups.find((g) => g.id === group.id)!.collapsed).toBe(false);
    state.undo();
    expect(state.timeline.groups.find((g) => g.id === group.id)!.collapsed).toBe(false);
    state.redo();
    expect(state.timeline.groups.find((g) => g.id === group.id)!.collapsed).toBe(false);
  });

  it('select what they made: a group, tracks or clips', () => {
    const state = newState(project());
    state.edit({ op: 'addTrack', kind: 'video', index: state.timeline.video.length, group: null });
    expect(state.selected.tracks).toHaveLength(1);
    expect(state.selected.clips).toHaveLength(0);
    state.edit({ op: 'addTrack', kind: 'video', index: state.timeline.video.length, group: null });
    const tracks = state.timeline.video.slice(-2).map((t) => t.id);
    state.edit({ op: 'group', tracks, name: 'Pair' });
    expect(state.selected.groups).toEqual([state.timeline.groups.at(-1)!.id]);
    expect(state.selected.clips).toHaveLength(0);
    state.edit({ op: 'split', clips: ['gameplay-1'], at: 15_000, alone: false });
    expect(state.selected.clips.length).toBeGreaterThan(0);
    expect(state.selected.groups).toEqual([]);
  });

  it('drop a gap selection when the time is filled', () => {
    const state = newState(project());
    state.edit({ op: 'delete', clips: ['gameplay-1'], alone: false });
    const main = state.timeline.video.find((t) => t.id === 'main')!;
    state.select({ gap: { track: main.id, start: 5000, end: 17_000 } });
    expect(state.selected.gap).not.toBeNull();
    state.undo();
    expect(state.selected.gap).toBeNull();
  });
});

describe('the project of a replay', () => {
  const host = (fade: boolean) =>
    new ProjectHost(
      { play: { kind: 'replay', hash: 'a'.repeat(32) } },
      {} as never,
      () => ({
        ...DEFAULT_TIMELINE_RULES,
        transition: fade
          ? { kind: 'fade', durationMs: 600, align: 'center', fadeGameplaySound: false }
          : { kind: 'cut' },
      }),
      () => 1000 / 60,
      (opened) => Promise.resolve(opened),
      () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
    );
  const context = () => ({ mediaLengths: new Map(), resolvedRects: new Map() });

  it('makes the state when the play is known, from the rules', () => {
    const projects = host(false);
    expect(projects.state).toBeNull();
    expect(projects.video.timeline).toBeNull();
    const { state, origin } = projects.attach(FACTS, context);
    expect(origin).toBe('new');
    expect(projects.state).toBe(state);
    expect(state.timeline.video.some((t) => t.id === 'main')).toBe(true);
  });

  it('gives a new join the default transition of the rules', () => {
    const { state } = host(true).attach(FACTS, context);
    state.edit({ op: 'split', clips: ['gameplay-1'], at: 15_000, alone: false });
    const second = (): unknown =>
      state.timeline.video
        .find((t) => t.id === 'main')!
        .clips.filter((c) => c.kind === 'gameplay')[1];
    // A split keeps its cut; a join made again later gets the rules' default.
    expect(second()).toMatchObject({ transitionIn: { kind: 'cut' } });
    const first = state.timeline.video
      .find((t) => t.id === 'main')!
      .clips.find((c) => c.kind === 'gameplay')!;
    state.edit({
      op: 'trim',
      clips: [first.id],
      edge: 'end',
      to: 14_000,
      push: false,
      alone: false,
    });
    expect(second()).toMatchObject({ transitionIn: null });
    state.edit({
      op: 'trim',
      clips: [first.id],
      edge: 'end',
      to: 15_000,
      push: false,
      alone: false,
    });
    expect(second()).toMatchObject({ transitionIn: { kind: 'fade' } });
  });

  it('keeps the state for a reloaded playback and fits its time line to a longer play', () => {
    const projects = host(false);
    const first = projects.attach(FACTS, context).state;
    const longer = { ...FACTS, play: { ...FACTS.play, end: FACTS.play.end + 3000 } };
    const again = projects.attach(longer, context);
    expect(again.state).toBe(first);
    expect(again.origin).toBe('fitted');
    expect(projects.attach(longer, context).origin).toBe('kept');
  });
});

describe('what Delete acts on', () => {
  it('is the timeline once anything of it is selected after an element', () => {
    const state = newState(project());
    const main = state.timeline.video[0]!.id;
    const selections = [
      { tracks: [main] },
      { groups: [state.timeline.groups[0]!.id] },
      { gap: { track: main, start: 100, end: 200 } },
      { unit: ['results'] },
      { clips: ['results'] },
    ];
    for (const selection of selections) {
      state.select({});
      state.selectElement('element-2');
      expect(state.lastSelected).toBe('element');
      state.select(selection);
      expect(state.lastSelected).toBe('clip');
    }
    // Picking an element again hands Delete back to it.
    state.selectElement('element-2');
    expect(state.lastSelected).toBe('element');
  });
});

describe('deselecting everything', () => {
  it('clears the element and every kind of selection of the timeline, with one notice', () => {
    const state = newState(project());
    const main = state.timeline.video[0]!.id;
    const selections = [
      { tracks: [main] },
      { groups: [state.timeline.groups[0]!.id] },
      { gap: { track: main, start: 100, end: 200 } },
      { unit: ['results'], group: state.timeline.groups[0]!.id },
      { clips: ['results'] },
    ];
    for (const selection of selections) {
      state.selectElement('element-2');
      state.select(selection);
      const changes: string[] = [];
      const stop = state.subscribe((change) => changes.push(change));
      state.deselectAll();
      stop();
      expect(changes).toEqual(['selection']);
      expect(state.element).toBeNull();
      expect(state.hasSelection).toBe(false);
      expect(state.lastSelected).toBeNull();
    }
  });

  it('tells nobody when there was nothing selected, and clears an element alone', () => {
    const state = newState(project());
    const changes: string[] = [];
    state.subscribe((change) => changes.push(change));
    state.deselectAll();
    expect(changes).toEqual([]);
    state.selectElement('element-2');
    changes.length = 0;
    state.deselectAll();
    expect(changes).toEqual(['selection']);
    expect(state.element).toBeNull();
  });
});

describe('the note on keyframed values', () => {
  it('says which clips keep a keyframed turn the layout did not reach', () => {
    const base = project();
    const timeline = base.timeline;
    const track = timeline.video.find((t) => t.clips.some((c) => c.kind === 'element'))!;
    const clip = track.clips.find((c) => c.kind === 'element')!;
    if (clip.kind !== 'element') throw new Error('no element clip');
    clip.transform.rotation.keys = [{ time: 0, value: 10 } as never];
    const state = newState(base);
    const layout = state.layout;
    const elements = layout.elements.map((element) =>
      element.id === clip.elementId ? { ...element, rotation: element.rotation + 15 } : element,
    );
    state.commit({ layout: { ...layout, elements } }, 'Rotate');
    expect(state.status).toContain('keyframed turn or opacity');
    expect(state.status).toMatch(/^1 clip keeps its/);
    // A layout change that reaches no keyed property says nothing.
    state.say(null);
    state.commit(
      { layout: { ...state.layout, elements: state.layout.elements.map((e) => ({ ...e })) } },
      'Same',
    );
    expect(state.status).toBeNull();
  });
});

describe('an element whose last clip is deleted', () => {
  const clipsOf = (state: ReturnType<typeof newState>, id: string): string[] =>
    state.timeline.video.flatMap((track) =>
      track.clips.flatMap((clip) =>
        clip.kind === 'element' && clip.elementId === id ? [clip.id] : [],
      ),
    );

  it('is hidden in the layout (a built-in one), with the same step, which an undo takes back', () => {
    const state = newState(project());
    const clips = clipsOf(state, 'pp');
    expect(clips.length).toBeGreaterThan(0);
    expect(state.layout.elements.find((element) => element.id === 'pp')!.visible).toBe(true);
    // Not the last one: the element stays as it was.
    if (clips.length > 1) {
      state.edit({ op: 'delete', clips: [clips[0]!], alone: false });
      expect(state.layout.elements.find((element) => element.id === 'pp')!.visible).toBe(true);
    }
    state.edit({ op: 'delete', clips: clipsOf(state, 'pp'), alone: false });
    expect(clipsOf(state, 'pp')).toEqual([]);
    expect(state.layout.elements.find((element) => element.id === 'pp')!.visible).toBe(false);
    state.undo();
    expect(state.layout.elements.find((element) => element.id === 'pp')!.visible).toBe(true);
    expect(clipsOf(state, 'pp').length).toBeGreaterThan(0);
  });

  describe('the loudness kept with the project', () => {
    const LOUDNESS = { key: 'd'.repeat(64), lufs: -18, peak: 0.6 };

    it('is no step of the history, and is in the project that is saved', () => {
      const state = newState(project());
      const changes: string[] = [];
      state.subscribe((change) => changes.push(change));
      state.setLoudness(LOUDNESS);
      expect(changes).toEqual(['stored']);
      expect(state.project.loudness).toEqual(LOUDNESS);
      expect(state.committed.loudness).toEqual(LOUDNESS);
      // An edit and its undo leave it as it is.
      state.edit({ op: 'setMaster', patch: { volumeDb: -3 } });
      expect(state.project.loudness).toEqual(LOUDNESS);
      state.undo();
      expect(state.project.loudness).toEqual(LOUDNESS);
      expect(state.undoLabel).toBeNull();
    });

    it('is taken from a project the state starts again from', () => {
      const state = newState(project());
      state.setLoudness(LOUDNESS);
      state.reset({ ...project(), loudness: null });
      expect(state.project.loudness).toBeNull();
    });
  });
});
