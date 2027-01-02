/**
 * What was saved before every clip kept a skin of its own (`fixtures/v0.2.2`, `fixtures/format-2`):
 * a project is read as it drew and sounded, nothing is written into the file by reading it, and a
 * layout preset that names no skin for its skin elements gives them the one its playfield clips
 * get. The skin elements, game sound clips and failure effects of those files took the skin of the
 * playfield clip that starts first; reading gives each of them that, so that a version that draws
 * every clip with its own skin draws what these files drew.
 */
import { onePlay } from '../src/edit/plays.ts';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import { skinClipsOf, withClipSkins } from '../src/edit/clip-skins.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import type { LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import { applyLayoutPresetTracks } from '../src/edit/preset-tracks-apply.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { timelineStructure } from '../src/edit/preset-tracks.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { DEFAULT_PLAYFIELD_LOOK, primaryPlayfieldLook } from '../src/edit/playfield-look.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { layoutPresetChanges } from '../src/layout-presets/layout-preset-changes.ts';
import { BUILTIN_STYLES, readLayoutPresetJson, upgradeStoredProject } from '../src/index.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { facts } from './edit-fixtures.ts';
import { schedule } from './edit-audio-fixtures.ts';
import { framePlanAt } from '../src/edit/frame-plan.ts';
import { FRAME } from './edit-plan-fixtures.ts';
import { clipProperties } from '../src/edit/clip-properties.ts';
import { shapeOf } from '../src/edit/frame-shape.ts';

// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample files.
type Json = Record<string, any>;

const sample = (folder: string, name: string): Json =>
  JSON.parse(
    readFileSync(fileURLToPath(new URL(`./fixtures/${folder}/${name}`, import.meta.url)), 'utf-8'),
  ) as Json;

const upgrade = (project: unknown, from: number): Json =>
  upgradeStoredProject(project, from, {
    styles: BUILTIN_STYLES,
    accent: CLASSIC_THEME.accent,
    auto: null,
  }) as Json;

/** The stored projects: the v0.2.2 files (format 1) and the format 2 sample, each upgraded as the application reads it. */
const PROJECTS: [string, EditTimeline][] = [
  ...[
    'project-two-leaderboards.json',
    'project-leaderboard-on-second-track.json',
    'project-no-leaderboard.json',
    'project-filtered-by-replay-mods.json',
    'project-game-sound-levels.json',
    'project-stored-by-0-1-0.json',
  ].map((name): [string, EditTimeline] => [
    name,
    upgrade(sample('v0.2.2', name), 1).timeline as EditTimeline,
  ]),
  ['format 2 sample', sample('format-2', 'project.json').project.timeline as EditTimeline],
];

describe.each(PROJECTS)('the stored project %s', (_name, stored) => {
  const read = withClipSkins(stored, BUILTIN_STYLES);
  const first = primaryPlayfieldLook(stored);

  it('passes the check as it is read when it passed as it was stored', () => {
    const problem = editTimelineProblem(stored, { looks: 'stored', assets: [] });
    // Some of the oldest samples were made by hand and have never passed today's check; what
    // matters is that reading does not make a timeline that passed fail.
    if (problem === null) {
      expect(editTimelineProblem(read, { looks: 'stored', assets: [] })).toBeNull();
    }
  });

  it('has no skin on its skin elements, game sound clips and failure effects until it is read', () => {
    const skinClips = skinClipsOf(stored, BUILTIN_STYLES);
    for (const clip of skinClips) {
      if (clip.kind === 'element') expect(clip.ignoreBeatmapSkin, clip.id).toBeUndefined();
      if (clip.kind === 'gameplayAudio') expect(clip.skinId, clip.id).toBeUndefined();
      if (clip.kind === 'fail') expect(clip.look, clip.id).toBeUndefined();
    }
  });

  it('gives each of them the skin and switch of the first playfield clip', () => {
    const skinClips = skinClipsOf(read, BUILTIN_STYLES);
    expect(skinClips.some((clip) => clip.kind === 'element')).toBe(true);
    expect(skinClips.some((clip) => clip.kind === 'gameplayAudio')).toBe(true);
    for (const clip of skinClips) {
      if (clip.kind === 'element') {
        expect(clip, clip.id).toMatchObject({
          skinId: first.skinId,
          ignoreBeatmapSkin: first.ignoreBeatmapSkin,
        });
      } else if (clip.kind === 'gameplayAudio') {
        expect(clip.skinId, clip.id).toBe(first.skinId);
      } else if (clip.kind === 'fail') {
        expect(clip.look, clip.id).toEqual(first);
      }
    }
  });

  it('plans the same frames and the same sound as it did before', () => {
    const play = facts({ start: stored.playExtent.start, end: stored.playExtent.end });
    // The look key of an element names its skin too, which is the point of keeping it on the
    // clip: what is compared is every other thing the frame says.
    const plan = (timeline: EditTimeline, t: number): string =>
      JSON.stringify(
        framePlanAt(
          {
            timeline,
            facts: onePlay(play),
            frameMs: FRAME,
            offline: new Map(),
            resolvedRects: new Map(),
          },
          t,
          t,
        ),
        (key, value: unknown) => (key === 'look' && typeof value === 'string' ? undefined : value),
      );
    const end = stored.playExtent.end - stored.playExtent.start;
    for (const t of [0, end * 0.25, end * 0.5, end * 0.75, end]) {
      expect(plan(read, t), `frame at ${t}`).toBe(plan(stored, t));
    }
    // A sound clip that stores no skin is heard with the skin of the first playfield clip: the
    // schedule names that skin for the clip that was read, and none for the stored one.
    const heardWith = (value: Json): Json => ({
      ...value,
      gameplay: (value.gameplay as Json[]).map((item) => ({
        ...item,
        skinId: item.skinId ?? first.skinId,
      })),
      oneShots: (value.oneShots as Json[]).map((item) => ({
        ...item,
        skinId: item.skinId ?? first.skinId,
      })),
    });
    expect(heardWith(schedule(read, {}, play) as Json)).toEqual(
      heardWith(schedule(stored, {}, play) as Json),
    );
  });
});

describe('a stored layout preset that names no skin for its skin elements', () => {
  const stored = [
    readLayoutPresetJson(JSON.stringify(sample('v0.2.2', 'layout-preset.json'))),
    readLayoutPresetJson(JSON.stringify(sample('format-2', 'layout-preset.json'))),
  ].map((result) => {
    if (!('layoutPreset' in result)) throw new Error('not read');
    return result.layoutPreset.parts.tracks!;
  });
  /**
   * A project of the application's own default look whose playfield clips are Neon with the beatmap's
   * skin ignored and whose skin elements were given Flat (the samples' own time lines were made by
   * hand and do not take a layout preset's tracks).
   */
  const project = (tracks: LayoutPresetTracks = DEFAULT_PRESET_TRACKS): EditTimeline => {
    const timeline = buildEditTimeline({
      cards: builtinSceneChoices(),
      rules: DEFAULT_TIMELINE_RULES,
      tracks,
      facts: facts({}),
      seed: {
        look: { ...DEFAULT_PLAYFIELD_LOOK, skinId: 'builtin:neon', ignoreBeatmapSkin: true },
        ignoreBeatmapHitsounds: false,
      },
    });
    for (const clip of skinClipsOf(timeline, BUILTIN_STYLES)) {
      if (clip.kind === 'element')
        Object.assign(clip, { skinId: 'builtin:flat', ignoreBeatmapSkin: false });
    }
    return timeline;
  };

  it.each([0, 1])(
    'gives them, applied, the skin the playfield clips of the project have (layout preset %i)',
    (n) => {
      const base = project();
      const applied = applyLayoutPresetTracks(base, stored[n]!, { appears: {} }).timeline;
      const skin = skinClipsOf(applied, BUILTIN_STYLES).filter((clip) => clip.kind === 'element');
      expect(skin.length).toBeGreaterThan(0);
      for (const clip of skin) {
        expect(clip, clip.id).toMatchObject({ skinId: 'builtin:neon', ignoreBeatmapSkin: true });
      }
    },
  );

  it('gives them the skin the same application gives the playfield clips, when that is told', () => {
    const base = project();
    const applied = applyLayoutPresetTracks(base, stored[0]!, {
      appears: {},
      skinFallback: { skinId: 'builtin:flat', ignoreBeatmapSkin: false },
    }).timeline;
    for (const clip of skinClipsOf(applied, BUILTIN_STYLES).filter((c) => c.kind === 'element')) {
      expect(clip, clip.id).toMatchObject({ skinId: 'builtin:flat', ignoreBeatmapSkin: false });
    }
  });

  /** The tracks a project of the default look saves, as an earlier version saved them: no skin on the clips that draw the skin's images. */
  const legacyTracksOf = (timeline: EditTimeline): LayoutPresetTracks => {
    const saved = layoutPresetTracksOf(timeline, 20);
    for (const track of saved.video) {
      if (!('clips' in track)) continue;
      for (const clip of track.clips) {
        delete clip.skinName;
        delete clip.ignoreBeatmapSkin;
      }
    }
    return saved;
  };

  it('is not Modified by being applied', () => {
    // A project made from the layout preset's own tracks, whose skin elements then went to Flat.
    const base = project();
    const legacy = legacyTracksOf(base);
    for (const clip of skinClipsOf(base, BUILTIN_STYLES)) {
      if (clip.kind === 'element')
        Object.assign(clip, { skinId: 'builtin:flat', ignoreBeatmapSkin: false });
    }
    const applied = applyLayoutPresetTracks(base, legacy, { appears: {} }).timeline;
    const now = layoutPresetTracksOf(applied, 20, (id) => (id === 'builtin:neon' ? 'Neon' : null));
    const context = {
      structure: timelineStructure(applied),
      frameMs: 20,
      timeline: applied,
      skinFallback: { skinName: 'Neon', ignoreBeatmapSkin: true },
      shape: shapeOf(applied),
    };
    expect(layoutPresetChanges({ tracks: legacy }, { tracks: now }, context)).toEqual([]);
    // The same preset against the project before it was applied is told to differ.
    const before = layoutPresetTracksOf(base, 20, (id) =>
      id === 'builtin:flat' ? 'Flat' : 'Neon',
    );
    expect(
      layoutPresetChanges(
        { tracks: legacy },
        { tracks: before },
        { ...context, timeline: base, structure: timelineStructure(base) },
      ),
    ).toHaveLength(1);
  });

  it('keeps every one of a project’s skin elements as it is saved: by name, with its switch', () => {
    const made = project();
    const saved = layoutPresetTracksOf(made, 20, (id) => (id === 'builtin:flat' ? 'Flat' : null));
    const clips = saved.video.flatMap((track) => ('clips' in track ? track.clips : []));
    const skin = clips.filter((clip) => clip.styleId.endsWith('.skin'));
    expect(skin.length).toBeGreaterThan(0);
    for (const clip of skin) {
      expect(clip, clip.id).toMatchObject({ skinName: 'Flat', ignoreBeatmapSkin: false });
      expect(Object.hasOwn(clip, 'skinId')).toBe(false);
    }
  });

  it('is told to change when a skin element’s skin differs from the one its playfield clips get', () => {
    const base = project();
    const legacy = legacyTracksOf(base);
    const element = skinClipsOf(base, BUILTIN_STYLES).find((clip) => clip.kind === 'element');
    if (element?.kind !== 'element') throw new Error('no skin element');
    element.skinId = 'builtin:flat';
    const names: Record<string, string> = { 'builtin:neon': 'Neon', 'builtin:flat': 'Flat' };
    const now = layoutPresetTracksOf(base, 20, (id) => names[id] ?? null);
    const changes = layoutPresetChanges(
      { tracks: legacy },
      { tracks: now },
      {
        shape: 'horizontal',
        structure: timelineStructure(base),
        frameMs: 20,
        timeline: base,
        skinFallback: { skinName: 'Neon', ignoreBeatmapSkin: true },
      },
    );
    expect(changes).toHaveLength(1);
  });
});

describe('what the property catalogue says of the clips of those files', () => {
  it('lists the skin of the clips a project has, so that two clips of each can be told apart', () => {
    const ids = clipProperties(BUILTIN_STYLES).map((property) => property.id);
    expect(ids).toEqual(
      expect.arrayContaining(['skin', 'skin:ignoreBeatmapSkin', 'playfield:skinId']),
    );
  });
});
