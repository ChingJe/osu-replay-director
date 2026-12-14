// What applying a layout preset gives one clip (`presetTracksLookOf`, `presetScenesLookOf`) is what
// applying the whole preset leaves that clip as.
import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { SCENE_KINDS } from '../src/scene-kinds.ts';
import type { SceneKind } from '../src/scene-kinds.ts';
import type { BackgroundLook } from '../src/edit/build-timeline.ts';
import type { EditTimeline, ElementClip, VideoClip } from '../src/edit/edit-timeline.ts';
import { applyLayoutPresetScenes, presetScenesLookOf } from '../src/edit/preset-scenes-apply.ts';
import { applyLayoutPresetTracks, presetTracksLookOf } from '../src/edit/preset-tracks-apply.ts';
import type { LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import type { SceneChoice } from '../src/style-packs/scene-styles.ts';
import { facts } from './edit-fixtures.ts';
import { PROJECT_TRACKS, projectOf } from './project-fixtures.ts';

const ALL: [string, Readonly<LayoutPresetTracks>][] = [
  ['default look', DEFAULT_PRESET_TRACKS],
  ['test project', PROJECT_TRACKS],
  ...BUILTIN_LAYOUT_PRESETS.map((preset): [string, Readonly<LayoutPresetTracks>] => [
    preset.id,
    preset.parts.tracks,
  ]),
];
const PLAYS = [facts({}), facts({ end: 41_000, failTime: 41_000 })];

/** Every clip of `timeline` with the id of its track. */
function clipsOf(timeline: Readonly<EditTimeline>): [VideoClip, string][] {
  return timeline.video.flatMap((track) =>
    track.clips.map((clip): [VideoClip, string] => [clip, track.id]),
  );
}

/** Each clip by id. */
const byId = (timeline: Readonly<EditTimeline>): Map<string, VideoClip> =>
  new Map(clipsOf(timeline).map(([clip]) => [clip.id, clip]));

/**
 * `timeline` with the user's own touches: the first element clip of each track cut into two, and an
 * opacity key on the second element clip it has, so that the look of a cut clip and a kept key are
 * told too.
 */
function touched(timeline: Readonly<EditTimeline>): EditTimeline {
  const copy = structuredClone(timeline) as EditTimeline;
  let keyed = 0;
  for (const track of copy.video) {
    const elements = track.clips.filter((clip): clip is ElementClip => clip.kind === 'element');
    const first = elements[0];
    if (first !== undefined && first.duration > 2_000) {
      const second = structuredClone(first);
      second.id = `${first.id}-cut`;
      first.duration = Math.floor(first.duration / 2);
      second.start = first.start + first.duration;
      second.duration -= first.duration;
      track.clips.push(second);
    }
    const playfield = track.clips.find((clip) => clip.kind === 'playfield');
    if (playfield?.kind === 'playfield') {
      playfield.transform.opacity = {
        value: playfield.transform.opacity.value,
        keys: [{ id: `${playfield.id}-k`, at: 0, value: 0.25, curve: [0, 0, 1, 1] }],
      };
    }
    const other = first ?? elements[1];
    if (other !== undefined && keyed++ < 3) {
      other.transform.opacity = {
        value: other.transform.opacity.value,
        keys: [{ id: `${other.id}-k`, at: 0, value: 0.5, curve: [0, 0, 1, 1] }],
      };
    }
  }
  return copy;
}

describe('the look applying the tracks gives one clip', () => {
  it('is the clip applying the whole layout preset leaves, for every built-in pair', () => {
    let told = 0;
    let keptInAll = 0;
    for (const [from, a] of ALL) {
      for (const play of PLAYS) {
        for (const timeline of [
          projectOf(a, { facts: play }),
          touched(projectOf(a, { facts: play })),
        ]) {
          for (const [to, b] of ALL) {
            const name = `${from} → ${to}`;
            const applied = applyLayoutPresetTracks(timeline, b, { appears: {} });
            const after = byId(applied.timeline);
            const lookOf = presetTracksLookOf(timeline, b, { appears: {} });
            let kept = 0;
            for (const [clip, track] of clipsOf(timeline)) {
              const look = lookOf(clip, track);
              const left = after.get(clip.id);
              if (look === null) {
                // A clip applying leaves alone stays as it was, or goes with its track.
                if (left !== undefined) expect(left, `${name}: ${clip.id}`).toEqual(clip);
                continue;
              }
              told++;
              if (look.keptKeyframes && left !== undefined) kept++;
              // The look of a clip of a removed track is told as if its track stayed.
              if (left !== undefined) expect(look.clip, `${name}: ${clip.id}`).toEqual(left);
            }
            expect(kept, name).toBe(applied.keptKeyframes);
            keptInAll += kept;
          }
        }
      }
    }
    expect(told).toBeGreaterThan(1000);
    // Keys the user set that stay theirs are told too.
    expect(keptInAll).toBeGreaterThan(0);
  });

  it('gives each clip of a project just made its own look, the playfield included', () => {
    for (const [name, tracks] of ALL) {
      const timeline = projectOf(tracks);
      const lookOf = presetTracksLookOf(timeline, tracks, { appears: {} });
      let elements = 0;
      for (const [clip, track] of clipsOf(timeline)) {
        const look = lookOf(clip, track);
        if (clip.kind === 'playfield') expect(look, `${name}: ${clip.id}`).not.toBeNull();
        if (look === null) continue;
        if (clip.kind === 'element') elements++;
        expect(look.clip, `${name}: ${clip.id}`).toEqual(clip);
        expect(look.keptKeyframes).toBe(false);
      }
      expect(elements, name).toBeGreaterThan(0);
    }
  });

  it('does not change the clip it is given', () => {
    const timeline = touched(projectOf(DEFAULT_PRESET_TRACKS));
    const before = structuredClone(timeline);
    const lookOf = presetTracksLookOf(timeline, BUILTIN_LAYOUT_PRESETS[1]!.parts.tracks, {
      appears: {},
    });
    for (const [clip, track] of clipsOf(timeline)) lookOf(clip, track);
    expect(timeline).toEqual(before);
  });

  it('is null for a clip of a track the layout preset has not', () => {
    const timeline = projectOf(PROJECT_TRACKS);
    const lookOf = presetTracksLookOf(timeline, PROJECT_TRACKS, { appears: {} });
    const element = clipsOf(timeline).find(([clip]) => clip.kind === 'element')!;
    expect(lookOf(element[0], 'no such track')).toBeNull();
    expect(lookOf(element[0], element[1])).not.toBeNull();
  });
});

describe('the look applying the cards gives one clip', () => {
  // A background for each style, the test's own: a different one for each style id.
  const backgroundOf = (_scene: SceneKind, choice: Readonly<SceneChoice>): BackgroundLook => {
    let hash = 0;
    for (const char of choice.styleId) hash = (hash * 31 + char.charCodeAt(0)) % 1000;
    return { dim: hash / 1000, blur: hash % 40, colour: `#${String(hash).padStart(6, '0')}` };
  };

  it('is the clip applying the whole layout preset leaves, for every built-in pair', () => {
    let told = 0;
    const presets = BUILTIN_LAYOUT_PRESETS.filter((preset) => preset.parts.scenes !== undefined);
    expect(presets.length).toBeGreaterThan(0);
    for (const [from, a] of ALL) {
      for (const play of PLAYS) {
        const timeline = projectOf(a, { facts: play });
        for (const preset of presets) {
          const scenes = preset.parts.scenes as Record<SceneKind, readonly SceneChoice[]>;
          const after = byId(applyLayoutPresetScenes(timeline, scenes, backgroundOf));
          const lookOf = presetScenesLookOf(timeline, scenes, backgroundOf);
          for (const [clip] of clipsOf(timeline)) {
            const look = lookOf(clip);
            const name = `${from} → ${preset.id}: ${clip.id}`;
            if (look === null) expect(after.get(clip.id), name).toEqual(clip);
            else {
              told++;
              expect(look, name).toEqual(after.get(clip.id));
            }
          }
        }
      }
    }
    expect(told).toBeGreaterThan(50);
  });

  it('tells the cards, the backgrounds under them and the failure effect, and nothing else', () => {
    const timeline = projectOf(PROJECT_TRACKS, { facts: PLAYS[1] });
    const scenes = BUILTIN_LAYOUT_PRESETS.find((preset) => preset.parts.scenes !== undefined)!.parts
      .scenes as Record<SceneKind, readonly SceneChoice[]>;
    const lookOf = presetScenesLookOf(timeline, scenes, backgroundOf);
    const kinds = new Set(
      clipsOf(timeline).flatMap(([clip]) => (lookOf(clip) === null ? [] : [clip.kind])),
    );
    expect([...kinds].sort()).toEqual(['background', 'fail', 'scene']);
    // Each card takes a look of its kind, each background one of the table's, the failure effect
    // the theme of the results card.
    const dims = new Set(
      SCENE_KINDS.flatMap((kind) => scenes[kind].map((choice) => backgroundOf(kind, choice).dim)),
    );
    for (const [clip] of clipsOf(timeline)) {
      const look = lookOf(clip);
      if (look?.kind === 'scene') {
        expect(scenes[look.scene].map((choice) => choice.styleId)).toContain(look.styleId);
      } else if (look?.kind === 'background') {
        expect(dims.has(look.dim), look.id).toBe(true);
      } else if (look?.kind === 'fail') {
        expect(look.theme).toEqual(scenes.results[0]!.theme);
      }
    }
  });
});
