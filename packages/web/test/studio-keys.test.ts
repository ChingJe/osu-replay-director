/**
 * The timeline's keys with Alt as the edit's modifier, what a timeline key cannot be bound to,
 * the studio's own timeline actions, and where a beatmap time is in the video.
 */
import { describe, expect, it } from 'vitest';
import { matchTimelineKey, setTimelineKeymap, shortcutKeyRefusal } from '../src/keys/shortcuts.ts';
import { runStudioAction } from '../src/studio/control/actions.ts';
import { videoTimeOfBeatmap } from '../src/studio/timeline/playhead.ts';
import { editContext, newState, newTimeline, FACTS } from './project-fixtures.ts';
import { applyEdit } from '@ord/core/edit';
import type { StudioProject } from '../src/project/project.ts';

const press = (
  code: string,
  extra: Partial<{ shiftKey: boolean; ctrlKey: boolean; altKey: boolean }> = {},
) => ({
  code,
  shiftKey: false,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  ...extra,
});

describe('the timeline keys', () => {
  it('take Alt as "only this side" unless the key itself uses it', () => {
    expect(matchTimelineKey(press('KeyK', { ctrlKey: true }))).toMatchObject({
      action: { type: 'split' },
      alone: false,
    });
    expect(matchTimelineKey(press('KeyK', { ctrlKey: true, altKey: true }))).toMatchObject({
      action: { type: 'split' },
      alone: true,
    });
    // Alt+← is the nudge itself, not an Alt-modified frame step.
    expect(matchTimelineKey(press('ArrowLeft', { altKey: true }))).toMatchObject({
      action: { type: 'nudge', frames: -1 },
      alone: false,
    });
    expect(matchTimelineKey(press('ArrowLeft'))).toMatchObject({ action: { type: 'frame' } });
    expect(matchTimelineKey(press('KeyQ'))).toBeNull();
  });

  it('save with Ctrl+S, deselect with Ctrl+Shift+A and go to the marks with Shift+I and Shift+O', () => {
    for (const preset of ['premiere', 'resolve'] as const) {
      setTimelineKeymap(preset);
      expect(matchTimelineKey(press('KeyS', { ctrlKey: true })), preset).toMatchObject({
        action: { type: 'save' },
      });
      expect(
        matchTimelineKey(press('KeyA', { ctrlKey: true, shiftKey: true })),
        preset,
      ).toMatchObject({ action: { type: 'deselect' } });
      expect(matchTimelineKey(press('KeyI', { shiftKey: true })), preset).toMatchObject({
        action: { type: 'goToMark', which: 'in' },
      });
      expect(matchTimelineKey(press('KeyO', { shiftKey: true })), preset).toMatchObject({
        action: { type: 'goToMark', which: 'out' },
      });
      // The plain keys are still the marks, and S alone is still not a save.
      expect(matchTimelineKey(press('KeyI')), preset).toMatchObject({
        action: { type: 'mark', which: 'in' },
      });
      expect(matchTimelineKey(press('KeyS')), preset).not.toMatchObject({
        action: { type: 'save' },
      });
    }
    setTimelineKeymap('premiere');
  });

  it('save as with Ctrl+Shift+S and rename with F2, in both key sets, apart from the plain save', () => {
    for (const preset of ['premiere', 'resolve'] as const) {
      setTimelineKeymap(preset);
      expect(
        matchTimelineKey(press('KeyS', { ctrlKey: true, shiftKey: true })),
        preset,
      ).toMatchObject({ action: { type: 'saveAs' } });
      expect(matchTimelineKey(press('F2')), preset).toMatchObject({
        action: { type: 'renameProject' },
      });
      expect(matchTimelineKey(press('KeyS', { ctrlKey: true })), preset).toMatchObject({
        action: { type: 'save' },
      });
    }
    setTimelineKeymap('premiere');
  });

  it('cannot be bound to what is the program’s', () => {
    const chord = (code: string, ctrl = false) => ({ code, shift: false, ctrl });
    // Ctrl+R reloads nothing now: it is free for a timeline key.
    expect(shortcutKeyRefusal('studio.split', chord('KeyR', true))).toBeNull();
    expect(shortcutKeyRefusal('studio.split', chord('KeyZ', true))).toContain('undo');
    expect(shortcutKeyRefusal('studio.split', chord('KeyE'))).toContain('E, H, P');
    expect(shortcutKeyRefusal('studio.split', chord('KeyJ', true))).toBeNull();
  });
});

describe('the studio’s timeline actions', () => {
  const project = (): StudioProject =>
    ({
      timeline: newTimeline(),
      inOut: { in: null, out: null },
    }) as StudioProject;

  function host(videoTime = 1000) {
    const state = newState(project());
    const seen: number[] = [];
    let playing = false;
    let loops = 0;
    let maximized = 0;
    let fitted = 0;
    let mixer = 0;
    let saves = 0;
    let saveAs = 0;
    let renames = 0;
    let frames = 0;
    const base = {
      state,
      controller: {
        pause: () => {
          playing = false;
        },
        playPause: () => {
          playing = !playing;
        },
        get playing() {
          return playing;
        },
      },
      frameMs: 20,
      videoTime,
      seek: (ms: number) => seen.push(ms),
      toggleLoop: () => loops++,
      maximize: () => maximized++,
      fitMonitor: () => fitted++,
      toggleMixer: () => mixer++,
      save: () => saves++,
      saveAs: () => saveAs++,
      renameProject: () => renames++,
      saveFrame: () => frames++,
    };
    return {
      base,
      saves: () => saves,
      saveAs: () => saveAs,
      renames: () => renames,
      frames: () => frames,
      seen,
      state,
      loops: () => loops,
      maximized: () => maximized,
      fitted: () => fitted,
      mixer: () => mixer,
      playing: () => playing,
    };
  }

  it('steps frames, sets and clears the marks, loops', () => {
    const { base, seen, state, loops } = host();
    expect(runStudioAction({ type: 'frame', frames: 1 }, base)).toBe(true);
    expect(seen).toEqual([1020]);
    runStudioAction({ type: 'mark', which: 'in' }, base);
    expect(state.project.inOut.in).toBe(1000);
    // Out before In is refused.
    runStudioAction({ type: 'mark', which: 'out' }, { ...base, videoTime: 500 });
    expect(state.project.inOut.out).toBeNull();
    expect(state.status).toContain('In point must come before');
    runStudioAction({ type: 'mark', which: 'out' }, { ...base, videoTime: 3000 });
    expect(state.project.inOut).toEqual({ in: 1000, out: 3000 });
    runStudioAction({ type: 'clearMark', which: 'in' }, base);
    expect(state.project.inOut).toEqual({ in: null, out: 3000 });
    runStudioAction({ type: 'clearMark', which: 'both' }, base);
    expect(state.project.inOut).toEqual({ in: null, out: null });
    runStudioAction({ type: 'loop' }, base);
    expect(loops()).toBe(1);
  });

  it('fits the monitor with its action', () => {
    const { base, fitted } = host();
    expect(runStudioAction({ type: 'monitorFit' }, base)).toBe(true);
    expect(fitted()).toBe(1);
  });

  it('switches the timeline panel between its tabs with the mixer action', () => {
    const { base, mixer } = host();
    expect(runStudioAction({ type: 'mixerTab' }, base)).toBe(true);
    expect(mixer()).toBe(1);
  });

  it('saves the project with the save action', () => {
    const { base, saves } = host();
    expect(runStudioAction({ type: 'save' }, base)).toBe(true);
    expect(saves()).toBe(1);
  });

  it('saves the frame with Ctrl+Shift+E in both key sets', () => {
    const keys = { shiftKey: true, ctrlKey: true };
    for (const preset of ['premiere', 'resolve'] as const) {
      setTimelineKeymap(preset);
      expect(matchTimelineKey(press('KeyE', keys)), preset).toMatchObject({
        action: { type: 'saveFrame' },
      });
      expect(matchTimelineKey(press('KeyE', { ctrlKey: true })), preset).toBeNull();
    }
    setTimelineKeymap('premiere');
    const { base, frames } = host();
    expect(runStudioAction({ type: 'saveFrame' }, base)).toBe(true);
    expect(frames()).toBe(1);
  });

  it('asks for a name with the save as and rename actions', () => {
    const { base, saveAs, renames, saves } = host();
    expect(runStudioAction({ type: 'saveAs' }, base)).toBe(true);
    expect(runStudioAction({ type: 'renameProject' }, base)).toBe(true);
    expect([saveAs(), renames(), saves()]).toEqual([1, 1, 0]);
  });

  it('goes to the In and Out points, and says when there is none', () => {
    const { base, seen, state } = host();
    runStudioAction({ type: 'goToMark', which: 'in' }, base);
    expect(seen).toEqual([]);
    expect(state.status).toBe('There is no In point');
    state.setInOut({ in: 400, out: 2400 });
    runStudioAction({ type: 'goToMark', which: 'in' }, base);
    runStudioAction({ type: 'goToMark', which: 'out' }, base);
    expect(seen).toEqual([400, 2400]);
  });

  it('deselects everything', () => {
    const { base, state } = host();
    state.select({ clips: ['results'] });
    runStudioAction({ type: 'deselect' }, base);
    expect(state.hasSelection).toBe(false);
  });

  it('maximizes the panel under the pointer', () => {
    const { base, maximized } = host();
    expect(runStudioAction({ type: 'maximize' }, base)).toBe(true);
    expect(maximized()).toBe(1);
  });

  it('plays and pauses; J steps one frame back and says it cannot play backward', () => {
    const { base, seen, state, playing } = host();
    runStudioAction({ type: 'shuttle', direction: 'forward' }, base);
    expect(playing()).toBe(true);
    runStudioAction({ type: 'shuttle', direction: 'pause' }, base);
    expect(playing()).toBe(false);
    runStudioAction({ type: 'shuttle', direction: 'reverse' }, base);
    expect(seen).toEqual([980]);
    expect(state.status).toContain('not available');
    expect(runStudioAction({ type: 'split' }, base)).toBe(false);
  });
});

describe('where a beatmap time is in the video', () => {
  it('counts the play’s rate, and finds nothing outside the plays', () => {
    const facts = { ...FACTS, play: { ...FACTS.play, clockRate: 1.5 } };
    const timeline = newTimeline(undefined, facts);
    const play = timeline.video.flatMap((t) => t.clips).find((c) => c.kind === 'playfield')!;
    if (play.kind !== 'playfield') throw new Error('no play');
    expect(videoTimeOfBeatmap(timeline, play.inPoint + 1500)).toBeCloseTo(play.start + 1000, 6);
    expect(videoTimeOfBeatmap(timeline, play.inPoint - 1)).toBeNull();
    expect(videoTimeOfBeatmap(timeline, play.outPoint + 1)).toBeNull();
  });

  it('skips a gap left by a cut, a disabled play and a play on a disabled track', () => {
    const timeline = newTimeline();
    const ctx = { ...editContext(), frameMs: 20 };
    const split = applyEdit(
      timeline,
      { op: 'split', clips: ['playfield-1'], at: 15_000, alone: false },
      ctx,
    );
    if (!split.ok) throw new Error(split.reason);
    const main = split.timeline.video.find((t) => t.id === 'playfield')!;
    const [a, b] = main.clips.filter((c) => c.kind === 'playfield');
    if (a?.kind !== 'playfield' || b?.kind !== 'playfield') throw new Error('no plays');
    const cut = applyEdit(split.timeline, { op: 'delete', clips: [b.id], alone: false }, ctx);
    if (!cut.ok) throw new Error(cut.reason);
    expect(videoTimeOfBeatmap(cut.timeline, b.inPoint + 100)).toBeNull();
    expect(videoTimeOfBeatmap(cut.timeline, a.inPoint + 100)).toBeCloseTo(a.start + 100, 6);
    const off = applyEdit(
      cut.timeline,
      { op: 'setTrack', track: 'playfield', patch: { disabled: true } },
      ctx,
    );
    if (!off.ok) throw new Error(off.reason);
    expect(videoTimeOfBeatmap(off.timeline, a.inPoint + 100)).toBeNull();
  });

  it('gives the out-point of a play to the play that goes on from there, else to its own end', () => {
    const facts = { ...FACTS, play: { ...FACTS.play, failTime: 5000 } };
    const timeline = newTimeline(undefined, facts);
    const split = applyEdit(
      timeline,
      {
        op: 'split',
        clips: ['playfield-1'],
        at: videoTimeOfBeatmap(timeline, 3000)!,
        alone: false,
      },
      { ...editContext(), frameMs: 20 },
    );
    if (!split.ok) throw new Error(split.reason);
    const main = split.timeline.video.find((t) => t.id === 'playfield')!;
    const [a, b] = main.clips.filter((c) => c.kind === 'playfield');
    if (a?.kind !== 'playfield' || b?.kind !== 'playfield') throw new Error('no plays');
    b.start += 700;
    expect(videoTimeOfBeatmap(split.timeline, a.outPoint)).toBe(b.start);
    expect(videoTimeOfBeatmap(split.timeline, b.outPoint)).toBe(b.start + b.outPoint - b.inPoint);
  });

  it('stops at the fail of a failed play', () => {
    const facts = { ...FACTS, play: { ...FACTS.play, failTime: 5000, end: 9000 } };
    const timeline = newTimeline(undefined, facts);
    expect(videoTimeOfBeatmap(timeline, 4000)).not.toBeNull();
    expect(videoTimeOfBeatmap(timeline, 6000)).toBeNull();
  });
});
