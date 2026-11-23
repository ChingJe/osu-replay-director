// The model of element clips that own their look: the edits that change it (setLook, addElement,
// split), its keys and resolving, saving and laying the clips that are seen only at times, and
// what a project changed of the layout preset it was made from.
import { describe, expect, it } from 'vitest';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import type { EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import { elementClipsOf, elementLookKey } from '../src/edit/element-look.ts';
import {
  layLayoutPresetTracks,
  withoutLayoutPresetTracks,
} from '../src/edit/preset-tracks-place.ts';
import { everythingSelected, layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { resolveElementClips } from '../src/edit/resolve-element-clips.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import {
  BUILTIN_LAYOUT_PRESETS,
  DEFAULT_PRESET_TRACKS,
} from '../src/layout-preset/builtin-layout-presets.ts';
import { layoutPresetChanges } from '../src/layout-preset/layout-preset-changes.ts';
import { BUILTIN_STYLES } from '../src/style-pack/builtin-styles.ts';
import { timelineStructure } from '../src/edit/preset-tracks.ts';
import type { LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import { CTX, ok, refused, scenario } from './edit-ops-fixtures.ts';
import { element, FACTS, facts, media, audioTrack, videoTrack } from './edit-fixtures.ts';
import { BARE_TRACKS, projectOf } from './project-fixtures.ts';

const clip = (timeline: EditTimeline, id: string): ElementClip =>
  elementClipsOf(timeline).find((entry) => entry.id === id)!;

describe('elementLookKey', () => {
  it('does not depend on the order the options were written in, and tells looks apart', () => {
    const a = element('a', 'text', 0, 1000, { options: { size: 10, text: 'x' } });
    const b = element('b', 'text', 0, 1000, { options: { text: 'x', size: 10 } });
    expect(elementLookKey(a)).toBe(elementLookKey(b));
    expect(elementLookKey(a)).not.toBe(
      elementLookKey(element('c', 'text', 0, 1000, { options: { size: 11, text: 'x' } })),
    );
    expect(elementLookKey(a)).not.toBe(
      elementLookKey(
        element('d', 'text', 0, 1000, { options: a.options, styleId: 'builtin:text.other' }),
      ),
    );
  });
});

describe('setLook', () => {
  it('sets the options of one clip only: another clip of the same look is left as it was', () => {
    const before = scenario();
    const { timeline } = ok(before, {
      op: 'setLook',
      clips: ['e1'],
      option: { key: 'size', value: 40 },
    });
    expect(clip(timeline, 'e1').options.size).toBe(40);
    expect(clip(timeline, 'e2').options).toEqual(clip(before, 'e2').options);
  });

  it('sets one option on every clip given, and a step is named after them', () => {
    const { timeline, label } = ok(scenario(), {
      op: 'setLook',
      clips: ['e1', 'e2'],
      option: { key: 'size', value: 40 },
    });
    expect([clip(timeline, 'e1').options.size, clip(timeline, 'e2').options.size]).toEqual([
      40, 40,
    ]);
    expect(label).toBe('Option of 2 clips');
  });

  it('refuses an option the style does not have and a value it does not take', () => {
    expect(
      refused(scenario(), { op: 'setLook', clips: ['e1'], option: { key: 'nope', value: 1 } }),
    ).toMatch(/no option nope/);
    expect(
      refused(scenario(), { op: 'setLook', clips: ['e1'], option: { key: 'size', value: 'big' } }),
    ).toMatch(/not a value/);
  });

  it('draws clips in another style of their type, back at its default options', () => {
    const before = scenario();
    const withSize = ok(before, {
      op: 'setLook',
      clips: ['e1'],
      option: { key: 'size', value: 40 },
    });
    const { timeline } = ok(withSize.timeline, {
      op: 'setLook',
      clips: ['e1', 'e2'],
      styleId: 'builtin:text.plain',
    });
    // Choosing a style again starts from its defaults, for every clip given.
    const fallback = BUILTIN_STYLES.get('builtin:text.plain')!.options.find(
      (o) => o.key === 'size',
    )!.default;
    expect(clip(timeline, 'e1').options.size).toBe(fallback);
    expect(clip(timeline, 'e2').options.size).toBe(fallback);
    expect(fallback).not.toBe(77);
  });

  it('refuses a style of another type, changing nothing', () => {
    expect(
      refused(scenario(), { op: 'setLook', clips: ['e1', 'e2'], styleId: 'builtin:pp.classic' }),
    ).toMatch(/not one of a text/);
  });

  it('puts the options back to the defaults', () => {
    const edited = ok(scenario(), {
      op: 'setLook',
      clips: ['e1'],
      option: { key: 'size', value: 40 },
    });
    const { timeline, label } = ok(edited.timeline, {
      op: 'setLook',
      clips: ['e1'],
      resetOptions: true,
    });
    expect(clip(timeline, 'e1').options.size).toBe(
      BUILTIN_STYLES.get('builtin:text.plain')!.options.find((o) => o.key === 'size')!.default,
    );
    expect(label).toBe('Reset options of Text');
  });

  it('keeps a leaderboard’s order when its options are reset', () => {
    const board = element('lb', 'leaderboard', 0, 5000, {
      styleId: 'builtin:leaderboard.classic',
      options: { order: 'pp' },
    });
    const base = scenario();
    base.video.push(videoTrack('board', [board]));
    const { timeline } = ok(base, { op: 'setLook', clips: ['lb'], resetOptions: true });
    expect(clip(timeline, 'lb').options.order).toBe('pp');
  });

  it('sets the Loop of the sounds linked to a video that play its file, and no other sound', () => {
    const base = scenario();
    // A second, unlinked sound of the same file is none of the video's.
    base.audio.push(audioTrack('other', [media('m2', 31_000, 2000)]));
    const { timeline } = ok(base, {
      op: 'setLook',
      clips: ['v1'],
      option: { key: 'loop', value: true },
    });
    expect(clip(timeline, 'v1').options.loop).toBe(true);
    const sounds = Object.fromEntries(
      timeline.audio.flatMap((track) => track.clips.map((entry) => [entry.id, entry])),
    );
    expect((sounds.m1 as { loop: boolean }).loop).toBe(true);
    expect((sounds.m2 as { loop: boolean }).loop).toBe(false);
  });
});

describe('splitting an element clip', () => {
  it('gives both halves the whole look, and changing one half leaves the other', () => {
    const base = scenario();
    const withLook = ok(base, { op: 'setLook', clips: ['e1'], option: { key: 'size', value: 40 } });
    const split = ok(withLook.timeline, { op: 'split', clips: ['e1'], at: 6500, alone: false });
    const halves = elementClipsOf(split.timeline).filter(
      (entry) => entry.start < 8000 && entry.id !== 'e2',
    );
    expect(halves).toHaveLength(2);
    const [left, right] = halves;
    expect(elementLookKey(left!)).toBe(elementLookKey(right!));
    expect(left!.options.size).toBe(40);
    const changed = ok(split.timeline, {
      op: 'setLook',
      clips: [right!.id],
      option: { key: 'size', value: 12 },
    });
    expect(clip(changed.timeline, left!.id).options.size).toBe(40);
    expect(clip(changed.timeline, right!.id).options.size).toBe(12);
    // Objects are not shared either.
    expect(left!.options).not.toBe(right!.options);
    expect(left!.transform).not.toBe(right!.transform);
  });
});

describe('addElement', () => {
  const play = (timeline: EditTimeline) =>
    timeline.video.flatMap((track) => track.clips).find((c) => c.kind === 'playfield')!;

  it('adds a track named after the type with a clip over the play, in the default style and place', () => {
    const base = projectOf(BARE_TRACKS);
    const { timeline, select } = ok(
      base,
      { op: 'addElement', type: 'pp', at: 5000 },
      { ...CTX, facts: FACTS },
    );
    const added = clip(timeline, select![0]!);
    const track = timeline.video.find((entry) => entry.clips.includes(added))!;
    expect(track.id).toBe('pp');
    expect(track.name).toBe('pp counter');
    expect(added.styleId).toBe('builtin:pp.classic');
    expect(added.transform.rect).toBeNull();
    const playClip = play(timeline) as { start: number; inPoint: number };
    expect(added.start).toBe(playClip.start);
    expect(added.replay).toEqual({ inPoint: playClip.inPoint });
  });

  it('numbers the id of a second track of a type, and names a camelCase type in kebab-case', () => {
    const base = ok(
      projectOf(BARE_TRACKS),
      { op: 'addElement', type: 'hitError', at: 5000 },
      { ...CTX, facts: FACTS },
    );
    expect(base.timeline.video.some((track) => track.id === 'hit-error')).toBe(true);
    const again = ok(
      base.timeline,
      { op: 'addElement', type: 'hitError', at: 5000 },
      { ...CTX, facts: FACTS },
    );
    expect(again.timeline.video.some((track) => track.id === 'hit-error-2')).toBe(true);
  });

  it('starts a text at the playhead and refuses an element when there is no playfield', () => {
    const { timeline, select } = ok(
      projectOf(BARE_TRACKS),
      { op: 'addElement', type: 'text', at: 12_340 },
      { ...CTX, facts: FACTS },
    );
    expect(clip(timeline, select![0]!).start).toBe(12_340);
    const noPlay = { ...scenario(), video: [] };
    expect(refused(noPlay, { op: 'addElement', type: 'pp', at: 0 })).toMatch(/playfield/);
  });

  it('cuts a skip button to the times the play shows it', () => {
    const f = facts({}, { appears: { skip: [{ start: 2000, end: 6000 }] } });
    const { timeline, select } = ok(
      projectOf(BARE_TRACKS, { facts: f }),
      { op: 'addElement', type: 'skip', at: 5000 },
      { ...CTX, facts: f },
    );
    const added = clip(timeline, select![0]!);
    const playClip = play(timeline) as { start: number; inPoint: number };
    expect(added.start).toBe(playClip.start + 1000);
    expect(added.duration).toBe(4000);
  });
});

describe('resolveElementClips', () => {
  it('draws an unknown style in the type’s default, completes options and reports each look once', () => {
    const timeline = scenario();
    for (const id of ['e1', 'e2']) {
      const c = clip(timeline, id) as { styleId: string; options: Record<string, unknown> };
      c.styleId = 'builtin:text.gone';
      c.options = { stale: 1 };
    }
    const { timeline: resolved, warnings } = resolveElementClips(timeline, BUILTIN_STYLES);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]!.style?.problem).toBe('unknown');
    for (const id of ['e1', 'e2']) {
      const c = clip(resolved, id);
      expect(c.styleId).toBe('builtin:text.plain');
      expect(c.options.stale).toBeUndefined();
      expect(c.options.size).toBeDefined();
    }
    // The input is left as it was.
    expect(clip(timeline, 'e1').styleId).toBe('builtin:text.gone');
  });
});

/** A play of 60 s that has one skip stretch (the first 4 s of the replay) and a failed variant. */
const SKIP_FACTS = facts({}, { appears: { skip: [{ start: 1000, end: 5000 }] } });

describe('what is seen only at times', () => {
  const skipTracks = (builtin: Readonly<LayoutPresetTracks> = DEFAULT_PRESET_TRACKS) => {
    const timeline = projectOf(builtin, { facts: SKIP_FACTS });
    return layoutPresetTracksOf({
      timeline,
      selection: everythingSelected(timeline),
      keepKeyframes: true,
      context: { frameMs: 20 },
    }).tracks;
  };

  it('is saved as one clip over the whole play, even when the project has it in pieces', () => {
    const timeline = projectOf(DEFAULT_PRESET_TRACKS, { facts: SKIP_FACTS });
    expect(elementClipsOf(timeline).filter((c) => c.type === 'skip')).toHaveLength(1);
    const split = ok(timeline, {
      op: 'split',
      clips: [elementClipsOf(timeline).find((c) => c.type === 'skip')!.id],
      at: elementClipsOf(timeline).find((c) => c.type === 'skip')!.start + 2000,
      alone: true,
    });
    const saved = layoutPresetTracksOf({
      timeline: split.timeline,
      selection: everythingSelected(split.timeline),
      keepKeyframes: true,
      context: { frameMs: 20 },
    }).tracks;
    const skip = saved.video.find((entry) => 'clips' in entry && entry.clips[0]?.type === 'skip');
    expect(skip && 'clips' in skip ? skip.clips : []).toHaveLength(1);
    const only = (skip as { clips: { timing: unknown }[] }).clips[0]!;
    expect(only.timing).toEqual({
      start: { to: 'gameplayStart', offset: 0 },
      end: { to: 'playEnd', offset: 0 },
    });
  });

  it('is laid cut to the times the play shows it, and not made where the play never shows it', () => {
    const base = buildEditTimeline({
      rules: DEFAULT_TIMELINE_RULES,
      tracks: BARE_TRACKS,
      facts: SKIP_FACTS,
    });
    const laid = layLayoutPresetTracks(base, skipTracks(), SKIP_FACTS.appears).timeline;
    const skips = elementClipsOf(laid).filter((c) => c.type === 'skip');
    expect(skips).toHaveLength(1);
    expect(skips[0]!.duration).toBe(4000);
    const never = layLayoutPresetTracks(base, skipTracks(), { skip: [], countdown: [] }).timeline;
    expect(elementClipsOf(never).some((c) => c.type === 'skip')).toBe(false);
    expect(never.video.some((track) => track.id === 'skip')).toBe(false);
  });
});

describe('layoutPresetChanges of tracks', () => {
  const context = (timeline: EditTimeline) => ({
    structure: timelineStructure(timeline),
    frameMs: 20,
  });
  const now = (timeline: EditTimeline) =>
    layoutPresetTracksOf({
      timeline,
      selection: everythingSelected(timeline),
      keepKeyframes: true,
      context: { frameMs: 20 },
    }).tracks;
  const changes = (saved: LayoutPresetTracks, timeline: EditTimeline) =>
    layoutPresetChanges({ tracks: saved }, { tracks: now(timeline) }, context(timeline));

  it('finds nothing changed in a project made from each built-in preset or the default look', () => {
    for (const [name, tracks] of [
      ['default', DEFAULT_PRESET_TRACKS],
      ...BUILTIN_LAYOUT_PRESETS.map((p) => [p.id, p.parts.tracks] as const),
    ] as const) {
      for (const play of [SKIP_FACTS, facts({}, { appears: { skip: [], countdown: [] } })]) {
        const timeline = projectOf(tracks, { facts: play });
        expect(changes(tracks, timeline), name).toEqual([]);
      }
    }
  });

  it('counts one clip’s option changed as one track changed', () => {
    const timeline = projectOf(DEFAULT_PRESET_TRACKS);
    const pp = elementClipsOf(timeline).find((c) => c.type === 'pp')!;
    const edited = ok(timeline, {
      op: 'setLook',
      clips: [pp.id],
      option: { key: 'showFc', value: false },
    });
    const found = changes(DEFAULT_PRESET_TRACKS, edited.timeline);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      part: 'tracks',
      label: 'Elements & tracks',
      to: '1 track changed',
    });
  });

  it('counts a razor cut of a HUD clip as a change', () => {
    const timeline = projectOf(DEFAULT_PRESET_TRACKS);
    const pp = elementClipsOf(timeline).find((c) => c.type === 'pp')!;
    const cut = ok(timeline, { op: 'split', clips: [pp.id], at: pp.start + 10_000, alone: true });
    expect(changes(DEFAULT_PRESET_TRACKS, cut.timeline)).toHaveLength(1);
  });
});

describe('replacing the tracks of a layout preset', () => {
  it('keeps the audio tracks of the user’s own sound files', () => {
    const kept = withoutLayoutPresetTracks(scenario());
    expect(kept.audio.map((track) => track.id)).toContain('voice');
    expect(kept.video.map((track) => track.id)).not.toContain('over');
    expect(kept.video.map((track) => track.id)).not.toContain('cam');
  });
});
