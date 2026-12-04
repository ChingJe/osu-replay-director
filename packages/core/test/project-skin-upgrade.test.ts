/**
 * What upgrading a project that 0.2.3 saved does to its skin and gameplay look: version 1 kept one
 * skin and one look for the whole video (`skinId`, `gameplay`); the upgrade writes them into every
 * playfield clip (`look`) and every game sound clip (`ignoreBeatmapHitsounds`), keeps "Skip intro"
 * as the project's `skipIntro`, and deletes the two old fields. The projects start from the sample
 * a version-1 save has (a new project's stored shape) and are edited the way a user's choices
 * leave them, including a play cut in two by the razor, which 0.2.3 stored as two playfield
 * clips and two game sound clips that both followed the one project-wide look.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, upgradeStoredProject } from '../src/index.ts';
import { editTimelineProblem } from '../src/edit/index.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';

// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample file.
type Json = Record<string, any>;

/**
 * The sample file's project. Its leaderboard was taken out by hand, leaving the transitions of
 * the empty track, which the editor would refuse: they are dropped here.
 */
function sample(): Json {
  const project: Json = JSON.parse(
    readFileSync(
      fileURLToPath(new URL('./fixtures/v0.2.2/project-no-leaderboard.json', import.meta.url)),
      'utf-8',
    ),
  );
  for (const track of project.timeline.video as Json[]) {
    if (track.clips.length === 0) track.transitions = [];
  }
  return project;
}

const upgrade = (project: unknown): Json =>
  upgradeStoredProject(project, 1, {
    styles: BUILTIN_STYLES,
    accent: CLASSIC_THEME.accent,
    auto: null,
  }) as Json;

/** The clips of kind `kind` of the project's tracks (`video` or `audio`). */
const clipsOf = (project: Json, tracks: 'video' | 'audio', kind: string): Json[] =>
  (project.timeline[tracks] as Json[])
    .flatMap((track) => track.clips as Json[])
    .filter((clip) => clip.kind === kind);

/** What a 0.2.3 save with the look `skinId` and `gameplay` (changes to the sample's) holds. */
function stored(skinId: string, gameplay: Json): Json {
  const project = sample();
  project.skinId = skinId;
  Object.assign(project.gameplay, gameplay);
  return project;
}

/**
 * The project with its play cut in two at `at` (ms of the play), as Shift+Razor leaves it: the
 * playfield clip and its game sound clip each become two, the second pair linked as the first is.
 */
function cutInTwo(project: Json, at: number): Json {
  const cutTracks = (tracks: Json[], kind: string, secondId: string): Json => {
    const track = tracks.find((entry) =>
      (entry.clips as Json[]).some((clip) => clip.kind === kind),
    )!;
    const first = (track.clips as Json[]).find((clip) => clip.kind === kind)!;
    const second: Json = {
      ...structuredClone(first),
      id: secondId,
      start: first.start + (at - first.inPoint),
      inPoint: at,
      fadeInMs: 0,
    };
    first.outPoint = at;
    track.clips.push(second);
    return second;
  };
  cutTracks(project.timeline.video, 'playfield', 'playfield-2');
  // The transition out of the play now ends the second clip.
  for (const track of project.timeline.video as Json[]) {
    for (const transition of (track.transitions ?? []) as Json[]) {
      if (transition.at.clip === 'playfield-1' && transition.at.edge === 'end') {
        transition.at.clip = 'playfield-2';
      }
    }
  }
  cutTracks(project.timeline.audio, 'gameplayAudio', 'gameplay-audio-2');
  project.timeline.links.push({
    id: 'link-playfield-2',
    clips: ['gameplay-audio-2', 'playfield-2'],
    fadesLinked: true,
  });
  // The links are kept in the order of their ids.
  project.timeline.links.sort((a: Json, b: Json) => (a.id < b.id ? -1 : 1));
  return project;
}

const LOOK_OF = (skinId: string, gameplay: Json): Json => ({
  skinId,
  cursorSize: gameplay.cursorSize,
  automaticCursorSize: gameplay.automaticCursorSize,
  hideHit300: gameplay.hideHit300,
  ignoreBeatmapColours: gameplay.ignoreBeatmapColours,
  ignoreBeatmapSkin: gameplay.ignoreBeatmapSkin,
});

describe('the skin and gameplay look of a project of version 1', () => {
  const cases: [string, string, Json][] = [
    ['the default skin and look', 'builtin:clean', {}],
    [
      'a custom skin that ignores the beatmap’s skin and colours',
      'imported:Some Skin',
      { ignoreBeatmapSkin: true, ignoreBeatmapColours: true },
    ],
    ['300s shown', 'builtin:clean', { hideHit300: false }],
    [
      'a cursor size, following the circle size',
      'builtin:flat',
      { cursorSize: 1.4, automaticCursorSize: true },
    ],
    ['the skin’s hit sounds', 'builtin:clean', { ignoreBeatmapHitsounds: true }],
  ];

  it.each(cases)('goes to every clip as it was: %s', (_name, skinId, gameplay) => {
    const before = stored(skinId, gameplay);
    const play = cutInTwo(structuredClone(before), 4000);
    const after = upgrade(play);
    const looks = clipsOf(after, 'video', 'playfield').map((clip) => clip.look);
    expect(looks).toHaveLength(2);
    for (const look of looks) expect(look).toEqual(LOOK_OF(skinId, before.gameplay));
    const sounds = clipsOf(after, 'audio', 'gameplayAudio');
    expect(sounds).toHaveLength(2);
    for (const sound of sounds) {
      expect(sound.ignoreBeatmapHitsounds).toBe(before.gameplay.ignoreBeatmapHitsounds);
    }
    // The project keeps Skip intro, and the two fields it replaces are gone.
    expect(after.skipIntro).toBe(before.gameplay.skipIntro);
    expect(after).not.toHaveProperty('skinId');
    expect(after).not.toHaveProperty('gameplay');
    // What was read is not changed, and the result is a time line the editor takes.
    expect(play.skinId).toBe(skinId);
    expect(editTimelineProblem(after.timeline, { looks: 'stored', assets: [] })).toBeNull();
  });

  it('keeps Skip intro off, and leaves everything else of the project as it was', () => {
    const before = stored('builtin:clean', { skipIntro: false });
    const after = upgrade(structuredClone(before));
    expect(after.skipIntro).toBe(false);
    const { skinId: _skin, gameplay: _gameplay, ...kept } = before;
    for (const key of ['inOut', 'layoutPresetId', 'loudness', 'media']) {
      expect(after[key], key).toEqual(kept[key]);
    }
  });

  it('is done once: a project of the current version is not touched, and nothing has a look twice', () => {
    const after = upgrade(stored('builtin:flat', { cursorSize: 1.2 }));
    expect(
      upgradeStoredProject(after, 2, { styles: BUILTIN_STYLES, accent: '#fff', auto: null }),
    ).toBe(after);
    // A version 1 project without the old fields (a copy made by hand) gets no look written.
    const lookless = structuredClone(after);
    for (const clip of clipsOf(lookless, 'video', 'playfield')) clip.look.skinId = 'imported:Mine';
    expect(upgrade(lookless).timeline.video).toEqual(lookless.timeline.video);
  });

  it('keeps the skin and gameplay of a project that has no time line to write them into', () => {
    const noTimeline = stored('imported:Some Skin', { cursorSize: 1.4 });
    noTimeline.timeline = 'none';
    const after = upgrade(noTimeline);
    expect(after.skinId).toBe('imported:Some Skin');
    expect(after.gameplay.cursorSize).toBe(1.4);
    expect(after).not.toHaveProperty('skipIntro');
  });

  it('leaves a project whose look is not shaped as expected as it was, for the reader to refuse', () => {
    const broken = stored('builtin:clean', {});
    broken.gameplay.cursorSize = 'big';
    const after = upgrade(broken);
    expect(after.gameplay.cursorSize).toBe('big');
    expect(clipsOf(after, 'video', 'playfield')[0]).not.toHaveProperty('look');
  });
});
