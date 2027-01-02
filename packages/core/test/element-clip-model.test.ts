// The model of element clips that own their look: the edits that change it (setLook, addElement,
// split), its keys and resolving, saving and laying the clips that are seen only at times, and
// what a project changed of the layout preset it was made from.
import { onePlay } from '../src/edit/plays.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { describe, expect, it } from 'vitest';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import type { EditTimeline, ElementClip } from '../src/edit/edit-timeline.ts';
import { elementClipsOf } from '../src/edit/element-look.ts';
import { lookKey } from '../src/edit/clip-look.ts';
import { layLayoutPresetTracks } from '../src/edit/preset-tracks-place.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { resolveClipLooks } from '../src/edit/resolve-clip-looks.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import { layoutPresetChanges } from '../src/layout-presets/layout-preset-changes.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { createStyleRegistry } from '../src/styles/registry.ts';
import { moundBins } from '../src/style-packs/hit-bins-sample.ts';
import { VARIANT_MANIFESTS } from '../src/style-packs/builtin/sets/index.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';
import { ARC_THEME } from '../src/theme/theme.ts';
import { outline } from './set-pack-outline.ts';
import { state } from './set-pack-draw.ts';
import { frameIn } from './set-pack-states.ts';
import { timelineStructure } from '../src/edit/preset-tracks.ts';
import type { LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import { CTX, ok, refused, scenario } from './edit-ops-fixtures.ts';
import { element, FACTS, facts, media, audioTrack, timeline, videoTrack } from './edit-fixtures.ts';
import { BARE_TRACKS, projectOf } from './project-fixtures.ts';
import { shapeOf } from '../src/edit/frame-shape.ts';

const clip = (timeline: EditTimeline, id: string): ElementClip =>
  elementClipsOf(timeline).find((entry) => entry.id === id)!;

describe('lookKey', () => {
  it('does not depend on the order the options were written in, and tells looks apart', () => {
    const a = element('a', 'text', 0, 1000, { options: { size: 10, text: 'x' } });
    const b = element('b', 'text', 0, 1000, { options: { text: 'x', size: 10 } });
    expect(lookKey(a)).toBe(lookKey(b));
    expect(lookKey(a)).not.toBe(
      lookKey(element('c', 'text', 0, 1000, { options: { size: 11, text: 'x' } })),
    );
    expect(lookKey(a)).not.toBe(
      lookKey(element('d', 'text', 0, 1000, { options: a.options, styleId: 'builtin:text.other' })),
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

  it('keeps a histogram clip’s options and frame tree when another clip of the style changes its option or style', () => {
    const histogram = 'builtin:hitError.arc-histogram';
    const manifest = VARIANT_MANIFESTS.find((entry) => entry.id === histogram)!;
    const before = timeline({
      video: [
        videoTrack('hud', [
          element('h1', 'hitError', 0, 1000, { styleId: histogram, options: { meanLine: false } }),
        ]),
        videoTrack('hud2', [
          element('h2', 'hitError', 0, 1000, { styleId: histogram, options: {} }),
        ]),
      ],
    });
    const draw = (timeline: EditTimeline, id: string) =>
      outline(
        frameIn(
          manifest,
          state('normal', {
            values: { 'hitError.bins': moundBins() as unknown as Value, 'hitError.average': 12 },
            params: clip(timeline, id).options,
          }),
          ARC_THEME,
        ),
      );
    const second = { options: clip(before, 'h2').options, tree: draw(before, 'h2') };

    const option = ok(before, {
      op: 'setLook',
      clips: ['h1'],
      option: { key: 'meanLine', value: true },
    }).timeline;
    expect(clip(option, 'h1').options.meanLine).toBe(true);
    expect(draw(option, 'h1')).not.toBe(draw(before, 'h1'));
    const other = ok(option, {
      op: 'setLook',
      clips: ['h1'],
      styleId: 'builtin:hitError.arc',
    }).timeline;
    expect(clip(other, 'h1').styleId).toBe('builtin:hitError.arc');

    for (const changed of [option, other]) {
      expect(clip(changed, 'h2').styleId).toBe(histogram);
      expect(clip(changed, 'h2').options).toEqual(second.options);
      expect(draw(changed, 'h2')).toBe(second.tree);
    }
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
    expect(lookKey(left!)).toBe(lookKey(right!));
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
      { ...CTX, facts: onePlay(FACTS) },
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
      { ...CTX, facts: onePlay(FACTS) },
    );
    expect(base.timeline.video.some((track) => track.id === 'hit-error')).toBe(true);
    const again = ok(
      base.timeline,
      { op: 'addElement', type: 'hitError', at: 5000 },
      { ...CTX, facts: onePlay(FACTS) },
    );
    expect(again.timeline.video.some((track) => track.id === 'hit-error-2')).toBe(true);
  });

  it('starts a text at the playhead and refuses an element when there is no playfield', () => {
    const { timeline, select } = ok(
      projectOf(BARE_TRACKS),
      { op: 'addElement', type: 'text', at: 12_340 },
      { ...CTX, facts: onePlay(FACTS) },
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
      { ...CTX, facts: onePlay(f) },
    );
    const added = clip(timeline, select![0]!);
    const playClip = play(timeline) as { start: number; inPoint: number };
    expect(added.start).toBe(playClip.start + 1000);
    expect(added.duration).toBe(4000);
  });
});

describe('resolveClipLooks', () => {
  it('draws an unknown style in the type’s default, completes options and reports each look once', () => {
    const timeline = scenario();
    for (const id of ['e1', 'e2']) {
      const c = clip(timeline, id) as { styleId: string; options: Record<string, unknown> };
      c.styleId = 'builtin:text.gone';
      c.options = { stale: 1 };
    }
    const { timeline: resolved, warnings } = resolveClipLooks(timeline, BUILTIN_STYLES);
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

  it('draws a style the program does not know yet, as one of Arc’s optional styles is to an older one, in the default', () => {
    const optional = [
      'builtin:combo.arc-track',
      'builtin:leaderboard.arc-chase',
      'builtin:stars.arc-badge',
      'builtin:hitError.arc-histogram',
    ];
    const older = createStyleRegistry(
      BUILTIN_STYLES.styles.filter((style) => !optional.includes(style.id)),
    );
    const saved = timeline({
      video: [
        videoTrack('hud', [
          element('c1', 'combo', 0, 1000, { styleId: optional[0]!, options: { notch: false } }),
          element('l1', 'leaderboard', 0, 1000, { styleId: optional[1]!, options: { near: 3 } }),
          element('s1', 'stars', 0, 1000, {
            styleId: optional[2]!,
            options: { difficulty: false },
          }),
          element('h1', 'hitError', 0, 1000, {
            styleId: optional[3]!,
            options: { meanLine: false },
          }),
        ]),
      ],
    });
    const { timeline: resolved, warnings } = resolveClipLooks(saved, older);
    expect(warnings.map((warning) => warning.style?.problem)).toEqual([
      'unknown',
      'unknown',
      'unknown',
      'unknown',
    ]);
    for (const [id, type] of [
      ['c1', 'combo'],
      ['l1', 'leaderboard'],
      ['s1', 'stars'],
      ['h1', 'hitError'],
    ] as const) {
      const drawn = clip(resolved, id);
      expect(drawn.styleId, id).toBe(older.defaultOf(type)!.id);
      expect(
        Object.keys(drawn.options).some((key) =>
          ['notch', 'near', 'difficulty', 'meanLine'].includes(key),
        ),
        id,
      ).toBe(false);
    }
    // The program that knows them draws them as saved.
    const known = resolveClipLooks(saved, BUILTIN_STYLES);
    expect(known.warnings).toEqual([]);
    expect(clip(known.timeline, 'c1').styleId).toBe(optional[0]);
    expect(clip(known.timeline, 'c1').options.notch).toBe(false);
  });

  it.each([
    ['chase', 'leaderboard', 'near', 3, LOOK_IDS.length],
    ['track', 'combo', 'notch', false, LOOK_IDS.length],
    ['histogram', 'hitError', 'meanLine', false, LOOK_IDS.length],
    ['badge', 'stars', 'difficulty', false, LOOK_IDS.length - 1],
  ] as const)(
    'draws each look’s %s in the default in a program that knows no optional style, with a warning',
    (variant, type, option, value, count) => {
      const optional = VARIANT_MANIFESTS.map((manifest) => manifest.id);
      const older = createStyleRegistry(
        BUILTIN_STYLES.styles.filter((style) => !optional.includes(style.id)),
      );
      const styles = optional.filter((id) => id.endsWith(`-${variant}`));
      expect(styles).toHaveLength(count);
      for (const styleId of styles) {
        const saved = timeline({
          video: [
            videoTrack('hud', [
              element('e1', type, 0, 1000, { styleId, options: { [option]: value } }),
            ]),
          ],
        });
        const { timeline: resolved, warnings } = resolveClipLooks(saved, older);
        expect(
          warnings.map((warning) => warning.style?.problem),
          styleId,
        ).toEqual(['unknown']);
        expect(clip(resolved, 'e1').styleId, styleId).toBe(older.defaultOf(type)!.id);
        const known = resolveClipLooks(saved, BUILTIN_STYLES);
        expect(known.warnings, styleId).toEqual([]);
        expect(clip(known.timeline, 'e1').options[option], styleId).toBe(value);
      }
    },
  );
});

/** A play of 60 s that has one skip stretch (the first 4 s of the replay) and a failed variant. */
const SKIP_FACTS = facts({}, { appears: { skip: [{ start: 1000, end: 5000 }] } });

describe('what is seen only at times', () => {
  const skipTracks = (builtin: Readonly<LayoutPresetTracks> = DEFAULT_PRESET_TRACKS) => {
    const timeline = projectOf(builtin, { facts: SKIP_FACTS });
    return layoutPresetTracksOf(timeline, 20);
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
    const saved = layoutPresetTracksOf(split.timeline, 20);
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
      cards: builtinSceneChoices(),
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
    timeline,
    shape: shapeOf(timeline),
  });
  const now = (timeline: EditTimeline) => layoutPresetTracksOf(timeline, 20);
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
