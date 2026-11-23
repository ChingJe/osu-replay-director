/**
 * The studio's state: edits of the time line through `applyEdit`, a drag as one step, what a
 * refusal leaves, collapsing that is no step, and what an edit selects.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, builtinSceneChoices } from '@ord/core';
import { DEFAULT_TIMELINE_RULES, elementClipsOf } from '@ord/core/edit';
import type { TimelineEdit } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import { FACTS, newState, newTimeline, SKIN_LOOK } from './project-fixtures.ts';

function project(): StudioProject {
  return {
    theme: null,
    scenes: {} as StudioProject['scenes'],
    timeline: newTimeline(),
    inOut: { in: null, out: null },
    loudness: null,
    ...SKIN_LOOK,
    layoutPresetId: null,
    thumbnail: {} as StudioProject['thumbnail'],
    media: [],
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

  it('select what they made: tracks (a group’s too) or clips', () => {
    const state = newState(project());
    state.edit({ op: 'addTrack', kind: 'video', index: state.timeline.video.length, group: null });
    expect(state.selected.tracks).toHaveLength(1);
    expect(state.selected.clips).toHaveLength(0);
    state.edit({ op: 'addTrack', kind: 'video', index: state.timeline.video.length, group: null });
    const tracks = state.timeline.video.slice(-2).map((t) => t.id);
    state.edit({ op: 'group', tracks, name: 'Pair' });
    expect(state.selected.tracks).toEqual(tracks);
    expect(state.selected.clips).toHaveLength(0);
    state.edit({ op: 'split', clips: ['playfield-1'], at: 15_000, alone: false });
    expect(state.selected.clips.length).toBeGreaterThan(0);
    expect(state.selected.tracks).toEqual([]);
  });

  it('drop a gap selection when the time is filled', () => {
    const state = newState(project());
    state.edit({ op: 'delete', clips: ['playfield-1'], alone: false });
    const main = state.timeline.video.find((t) => t.id === 'playfield')!;
    state.select({ gap: { track: main.id, start: 5000, end: 17_000 } });
    expect(state.selected.gap).not.toBeNull();
    state.undo();
    expect(state.selected.gap).toBeNull();
  });
});

describe('the project of a replay', () => {
  const host = () =>
    new ProjectHost(
      { play: { kind: 'replay', hash: 'a'.repeat(32) } },
      builtinSceneChoices(),
      () => DEFAULT_TIMELINE_RULES,
      () => 1000 / 60,
      (opened) => Promise.resolve(opened),
      () => ({ title: 'Song', subtitle: 'Auto', beatmapMd5: null }),
    );
  const context = () => ({ mediaLengths: new Map(), resolvedRects: new Map() });

  it('makes the state when the play is known, from the rules', () => {
    const projects = host();
    expect(projects.state).toBeNull();
    expect(projects.video.timeline).toBeNull();
    const { state, origin } = projects.attach(FACTS, context, SKIN_LOOK);
    expect(origin).toBe('new');
    expect(projects.state).toBe(state);
    expect(state.timeline.video.some((t) => t.id === 'playfield')).toBe(true);
  });

  it('keeps the state for a reloaded playback and fits its time line to a longer play', () => {
    const projects = host();
    const first = projects.attach(FACTS, context, SKIN_LOOK).state;
    const longer = { ...FACTS, play: { ...FACTS.play, end: FACTS.play.end + 3000 } };
    const again = projects.attach(longer, context, SKIN_LOOK);
    expect(again.state).toBe(first);
    expect(again.origin).toBe('fitted');
    expect(projects.attach(longer, context, SKIN_LOOK).origin).toBe('kept');
  });

  it('keeps the history when a step of the look moves the play: one undo gives back both', () => {
    const projects = host();
    const { state } = projects.attach(FACTS, context, SKIN_LOOK);
    const before = JSON.stringify(state.committed.timeline);
    state.commit({ gameplay: { ...state.committed.gameplay, hideHit300: false } }, 'Show 300s');
    // Skip intro moves where the gameplay starts: the play is another when it loads again.
    const later = { ...FACTS, play: { ...FACTS.play, start: FACTS.play.start + 4000 } };
    state.commit({ gameplay: { ...state.committed.gameplay, skipIntro: false } }, 'Skip intro');
    const fitted = projects.attach(later, context, {
      ...SKIN_LOOK,
      gameplay: state.committed.gameplay,
    });
    expect(fitted.origin).toBe('fitted');
    const after = JSON.stringify(state.committed.timeline);
    expect(after).not.toBe(before);
    expect(state.undoLabel).toBe('Skip intro');
    expect(state.committed.gameplay.skipIntro).toBe(false);
    // The earlier step is still there too.
    expect(state.undo()).toBe('Skip intro');
    expect(state.committed.gameplay.skipIntro).toBe(true);
    expect(JSON.stringify(state.committed.timeline)).toBe(before);
    expect(projects.attach(FACTS, context, SKIN_LOOK).origin).toBe('kept');
    expect(state.redo()).toBe('Skip intro');
    expect(JSON.stringify(state.committed.timeline)).toBe(after);
    expect(state.undo()).toBe('Skip intro');
    expect(state.undo()).toBe('Show 300s');
  });

  it('compares the look a play was loaded with, not the look the project has when it attaches', () => {
    const projects = host();
    const first = SKIN_LOOK;
    const { state } = projects.attach(FACTS, context, first);
    // A step (Skip intro) while the next mount loads; that mount is replaced by another one, but
    // it still gets to attach the play it was loaded with: the old one.
    const gameplay = { ...state.committed.gameplay, skipIntro: false };
    state.commit({ gameplay }, 'Skip intro');
    expect(projects.attach(FACTS, context, first).origin).toBe('kept');
    // The mount that loaded with the new look: its play is another, and the step keeps the history.
    const later = { ...FACTS, play: { ...FACTS.play, start: FACTS.play.start + 4000 } };
    expect(projects.attach(later, context, { ...first, gameplay }).origin).toBe('fitted');
    expect(state.undoLabel).toBe('Skip intro');
  });

  it('starts the history anew when the play changes with no step of the look', () => {
    const projects = host();
    const { state } = projects.attach(FACTS, context, SKIN_LOOK);
    state.commit({ skinId: 'imported:other' }, 'Change skin');
    // The playback loaded again for the new skin; the play is the same.
    expect(projects.attach(FACTS, context, SKIN_LOOK).origin).toBe('kept');
    projects.attach(
      { ...FACTS, play: { ...FACTS.play, end: FACTS.play.end + 3000 } },
      context,
      SKIN_LOOK,
    );
    expect(state.undoLabel).toBeNull();
  });
});

describe('deselecting everything', () => {
  it('clears every kind of selection of the timeline, with one notice', () => {
    const state = newState(project());
    const main = state.timeline.video[0]!.id;
    const selections = [
      { tracks: [main] },
      { gap: { track: main, start: 100, end: 200 } },
      { transition: 'a-transition' },
      { clips: ['results'] },
    ];
    for (const selection of selections) {
      state.select(selection);
      const changes: string[] = [];
      const stop = state.subscribe((change) => changes.push(change));
      state.deselectAll();
      stop();
      expect(changes).toEqual(['selection']);
      expect(state.hasSelection).toBe(false);
    }
  });

  it('tells nobody when there was nothing selected', () => {
    const state = newState(project());
    const changes: string[] = [];
    state.subscribe((change) => changes.push(change));
    state.deselectAll();
    expect(changes).toEqual([]);
  });
});

describe('the card backgrounds of a commit', () => {
  it('sets the background clips under the cards from the scenes it is given, in the same step', () => {
    const state = newState(project());
    const scenes = builtinSceneChoices();
    const flat = { ...scenes, playerCard: { styleId: 'builtin:playerCard.block', options: {} } };
    state.commit({}, 'Apply', flat);
    const pictures = state.timeline.video.find((track) => track.id === 'background')!.clips;
    expect(pictures.find((clip) => clip.id === 'background-player-card')).toMatchObject({
      dim: 0.82,
      blur: 32,
    });
    // One step: an undo takes the card backgrounds back with the rest.
    state.undo();
    expect(
      state.timeline.video
        .find((track) => track.id === 'background')!
        .clips.find((clip) => clip.id === 'background-player-card'),
    ).toMatchObject({ dim: 0.7, blur: 28 });
  });
});

describe('an element clip of its own', () => {
  const elementsOf = (state: ReturnType<typeof newState>, type: string) =>
    elementClipsOf(state.timeline).filter((clip) => clip.type === type);

  it('splits into two halves whose looks are independent', () => {
    const state = newState(project());
    const [clip] = elementsOf(state, 'pp');
    // The play runs from video time 10,000 (after two cards of 5 s) for 10 s.
    const at = clip!.start + clip!.duration / 2;
    expect(state.edit({ op: 'split', clips: [clip!.id], at, alone: true }).ok).toBe(true);
    const [first, second] = elementsOf(state, 'pp');
    expect(first!.id).not.toBe(second!.id);
    expect(first!.styleId).toBe(second!.styleId);
    // Changing the look of one half leaves the other as it was.
    const styles = BUILTIN_STYLES.stylesOf('pp').filter((style) => style.id !== first!.styleId);
    state.edit({ op: 'setLook', clips: [first!.id], styleId: styles[0]!.id });
    const [changed, untouched] = elementsOf(state, 'pp');
    expect(changed!.styleId).toBe(styles[0]!.id);
    expect(untouched!.styleId).toBe(second!.styleId);
    state.edit({
      op: 'setLook',
      clips: [untouched!.id],
      option: { key: 'showFc', value: false },
    });
    const [again, other] = elementsOf(state, 'pp');
    expect(other!.options.showFc).toBe(false);
    expect(again!.options.showFc).not.toBe(false);
  });

  it('is deleted with the step of its own, and an undo brings it back', () => {
    const state = newState(project());
    const before = elementsOf(state, 'pp').map((clip) => clip.id);
    expect(before.length).toBeGreaterThan(0);
    state.edit({ op: 'delete', clips: before, alone: false });
    expect(elementsOf(state, 'pp')).toEqual([]);
    state.undo();
    expect(elementsOf(state, 'pp').map((clip) => clip.id)).toEqual(before);
  });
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
