/**
 * Style profiles and the studio: the look as it is now as a profile's parts, the look a
 * profile's parts give (the project's parts and the player's settings), the profile a project
 * names, and the parts in words.
 */
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_PRESETS,
  DEFAULT_SCENE_STYLE,
  PROFILE_PARTS,
  checkProfile,
  profileChanges,
  profileWithParts,
} from '@ord/core';
import type { Profile, SkinInfo } from '@ord/core';
import { profileWithAsset, sampleProfile } from '../../../test-support/profiles.ts';
import { DEFAULT_PREFS } from '../src/prefs.ts';
import type { Prefs } from '../src/prefs.ts';
import { PART_TITLES, partSummary } from '../src/profiles-ui/part-summaries.ts';
import { profileIdOf, profilePresetId } from '../src/profiles-ui/profile-library.ts';
import {
  currentParts,
  newProfile,
  prefsFromParts,
  profileSavedTo,
  projectFromParts,
} from '../src/profiles-ui/profile-look.ts';
import { saveProject, settingsScenes } from '../src/studio/project.ts';
import type { StudioProject } from '../src/studio/project.ts';
import { profileTracksOf, savableTree } from '@ord/core/edit';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { ProfileTracks, TimelineRules } from '@ord/core/edit';
import { FACTS, loadProject, newState } from './project-fixtures.ts';

function memory(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  } as Storage;
}

const SCENES = settingsScenes({ scenes: DEFAULT_SCENE_STYLE });
const SKINS: SkinInfo[] = [
  { id: 'builtin:clean', name: 'Clean', author: '', builtin: true },
  { id: 'imported:some', name: 'Some Skin', author: '', builtin: false },
];

function project(): StudioProject {
  return loadProject('replay:1', SCENES, memory());
}

/** The project and the settings after applying every part of `profile`. */
function applied(profile: Profile, base = project(), prefs: Prefs = DEFAULT_PREFS) {
  const next = {
    ...base,
    ...projectFromParts(profile.parts, base, prefs, newState(base).editContext()),
  };
  const settings = prefsFromParts(profile.parts, prefs, SKINS);
  return { project: next, prefs: settings.prefs, missingSkin: settings.missingSkin };
}

describe('a profile applied, and the look saved again', () => {
  it('gives back every part as it was', () => {
    const profile = sampleProfile();
    const { project: next, prefs, missingSkin } = applied(profile);
    expect(missingSkin).toBeNull();
    expect(prefs.skinId).toBe('imported:some');
    const now = currentParts({ project: next, prefs, skinName: 'Some Skin' }, profile.parts);
    for (const part of PROFILE_PARTS) {
      expect(now[part], part).toEqual(profile.parts[part]);
    }
    expect(profileChanges(profile.parts, now)).toEqual([]);
  });

  it('leaves the parts a profile does not have as they were', () => {
    const base = project();
    const before = currentParts({ project: base, prefs: DEFAULT_PREFS, skinName: 'Clean' });
    for (const part of PROFILE_PARTS) {
      const only = profileWithParts(sampleProfile(), [part]);
      const { project: next, prefs } = applied(only, base);
      const now = currentParts({ project: next, prefs, skinName: 'Some Skin' });
      for (const other of PROFILE_PARTS) {
        if (other === part) continue;
        // The skin's name follows the skin applied; only the skin part changes it.
        if (other === 'skin') {
          expect(now.skin!.gameplay, `${part} → skin`).toEqual(before.skin!.gameplay);
          continue;
        }
        expect(now[other], `${part} → ${other}`).toEqual(before[other]);
      }
    }
  });

  it('keeps the settings a project has no place for, and names a skin the library lacks', () => {
    const profile = sampleProfile();
    profile.parts.skin!.name = 'Not Here';
    const { prefs, missingSkin } = applied(profile);
    expect(missingSkin).toBe('Not Here');
    expect(prefs.skinId).toBe(DEFAULT_PREFS.skinId);
    expect(prefs.playback.backgroundDim).toBe(80);
    expect(prefs.showHit300).toBe(false);
    expect(prefs.volume).toEqual({ ...DEFAULT_PREFS.volume, music: 70, effects: 60 });
    expect(prefs.export.output.folder).toBe(DEFAULT_PREFS.export.output.folder);
    expect(prefs.auto.mods).toBe(DEFAULT_PREFS.auto.mods);
  });

  it('keeps the classic theme following the accent, and a card following its effect', () => {
    const base = project();
    const classic = currentParts({ project: base, prefs: DEFAULT_PREFS, skinName: null });
    expect(classic.skin).toBeUndefined();
    const change = projectFromParts(classic, base, DEFAULT_PREFS, newState(base).editContext());
    expect(change.theme).toBeNull();
    expect(change.scenes!.failCard).toBeNull();
    // Another card than the effect's is chosen.
    const showcase = currentParts({
      project: {
        ...base,
        scenes: {
          ...base.scenes,
          failCard: { styleId: 'builtin:failCard.compact', options: { judgements: true } },
        },
      },
      prefs: DEFAULT_PREFS,
      skinName: null,
    });
    expect(
      projectFromParts(showcase, base, DEFAULT_PREFS, newState(base).editContext()).scenes!
        .failCard!.styleId,
    ).toBe('builtin:failCard.compact');
  });

  it('makes a valid profile of the look', () => {
    const parts = currentParts({ project: project(), prefs: DEFAULT_PREFS, skinName: 'Clean' });
    const profile = newProfile('Mine', parts, '0.1.0', 'builtin:showcase', [], new Date(0));
    expect(checkProfile(profile)).toBeNull();
    expect(profile.manifest.createdAt).toBe('1970-01-01T00:00:00.000Z');
  });
});

describe('the look saved to a profile', () => {
  it('lists only the files its layout still uses, so that the profile stays valid', () => {
    // A profile packing a file named by a style this version lacks: applying it drops that
    // option (the element falls back to its type's default style).
    const profile = profileWithAsset();
    const { project: next, prefs } = applied(profile);
    const now = currentParts({ project: next, prefs, skinName: 'Some Skin' }, profile.parts);
    const saved = profileSavedTo(profile, now);
    expect(saved.assets).toEqual([]);
    expect(checkProfile(saved)).toBeNull();
    expect(saved.manifest).toEqual(profile.manifest);
  });

  it('keeps the parts the look cannot give now, and only the parts the profile has', () => {
    const profile = profileWithParts(sampleProfile(), ['theme', 'skin']);
    const now = currentParts({ project: project(), prefs: DEFAULT_PREFS, skinName: null });
    const saved = profileSavedTo(profile, now);
    expect(Object.keys(saved.parts)).toEqual(['theme', 'skin']);
    // The skin's name is not known now: the profile keeps its skin part.
    expect(saved.parts.skin).toEqual(profile.parts.skin);
    expect(saved.parts.theme).toEqual(now.theme);
    expect(checkProfile(saved)).toBeNull();
  });
});

describe('the difference from a profile', () => {
  it('lists what the look changed since', () => {
    const profile = sampleProfile();
    const { project: next, prefs } = applied(profile);
    const edited = {
      ...next,
      layout: { elements: next.layout.elements.slice(1) },
    };
    const changes = profileChanges(
      profile.parts,
      currentParts(
        { project: edited, prefs: { ...prefs, showHit300: true }, skinName: 'Some Skin' },
        profile.parts,
      ),
    );
    expect(changes.map((change) => [change.label, change.to])).toEqual([
      ['Layout', '1 element taken out'],
      ['Hide 300s', 'off'],
    ]);
  });
});

describe('a profile with tracks applied to a project', () => {
  /** The tracks of a project, all ticked, as a profile saves them. */
  function savedTracks(base: StudioProject): ProfileTracks {
    const entries = savableTree(base.timeline, base.layout);
    const saved = profileTracksOf({
      timeline: base.timeline,
      layout: base.layout,
      selection: {
        tracks: new Set(entries.flatMap((entry) => entry.tracks.map((track) => track.id))),
        clips: new Set(
          entries.flatMap((entry) =>
            entry.tracks.flatMap((track) => track.clips.map((clip) => clip.id)),
          ),
        ),
      },
      keepKeyframes: true,
      context: newState(base).editContext(),
    });
    if (!saved.ok) throw new Error(saved.reason);
    return saved.tracks;
  }

  /** The profile of `base`'s layout and tracks, for another play. */
  function profileOf(base: StudioProject, tracks: ProfileTracks): Profile {
    const profile = sampleProfile();
    profile.parts = { layout: base.layout, tracks };
    profile.assets = [];
    return profile;
  }

  it('lays the saved clips over the play it is applied to, keeping that play’s cards', () => {
    const base = project();
    const profile = profileOf(base, savedTracks(base));
    expect(checkProfile(profile)).toBeNull();
    // A longer play that failed: another structure.
    const other = loadProject('replay:2', SCENES, memory(), {
      ...FACTS,
      play: { start: 0, end: 40_000, failTime: 30_000, clockRate: 1 },
    });
    const warnings: string[] = [];
    const next = {
      ...other,
      ...projectFromParts(profile.parts, other, DEFAULT_PREFS, newState(other).editContext(), (m) =>
        warnings.push(m),
      ),
    };
    expect(warnings).toEqual([]);
    const main = (timeline: StudioProject['timeline']) =>
      JSON.stringify(timeline.video.find((track) => track.id === 'main'));
    expect(main(next.timeline)).toBe(main(other.timeline));
    const hud = next.timeline.video
      .flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'element');
    expect(hud.length).toBeGreaterThan(0);
    const play = other.timeline.video
      .find((track) => track.id === 'main')!
      .clips.filter((clip) => clip.kind === 'gameplay' || clip.kind === 'fail');
    const playEnd = Math.max(
      ...play.map((clip) => clip.start + (clip.kind === 'fail' ? clip.duration : 30_000)),
    );
    // A clip over the whole play, in the saved tracks, covers this play and its failure.
    const covering = hud.filter((clip) => clip.start === play[0]!.start);
    expect(covering.length).toBeGreaterThan(0);
    expect(
      Math.max(...covering.map((clip) => clip.start + (clip as { duration: number }).duration)),
    ).toBeCloseTo(playEnd, 6);
  });

  it('says how many clips could not be placed, and leaves them disabled', () => {
    const base = project();
    const tracks = savedTracks(base);
    const track = tracks.video.find((entry) => 'clips' in entry && entry.clips.length > 0)!;
    if (!('clips' in track)) throw new Error('no saved track');
    track.clips[0]!.timing = {
      start: { to: 'sceneStart', scene: 'failCard', offset: 100 },
      end: { duration: 1000 },
    };
    const profile = profileOf(base, tracks);
    const warnings: string[] = [];
    const next = {
      ...base,
      ...projectFromParts(profile.parts, base, DEFAULT_PREFS, newState(base).editContext(), (m) =>
        warnings.push(m),
      ),
    };
    expect(warnings).toEqual(['1 clip could not be placed and is disabled']);
    expect(
      next.timeline.video.flatMap((t) => t.clips).filter((clip) => clip.disabled),
    ).toHaveLength(1);
  });

  /** The first gameplay clip's start on `timeline`, and the start of its HUD folder's first clip. */
  function starts(timeline: StudioProject['timeline']): { play: number; hud: number } {
    const play = timeline.video
      .find((track) => track.id === 'main')!
      .clips.find((clip) => clip.kind === 'gameplay')!.start;
    const hud = timeline.video
      .filter((track) => track.group === 'skin-hud')
      .flatMap((track) => track.clips)[0]!.start;
    return { play, hud };
  }

  it('replaces the element tracks, and leaves the main track, the sounds of the play and a cut of it', () => {
    const base = project();
    const profile = profileOf(base, savedTracks(base));
    const target = project();
    // The user's cut: a track of its own with the play, and one HUD track taken out.
    const gameplay = target.timeline.video
      .find((track) => track.id === 'main')!
      .clips.find((clip) => clip.kind === 'gameplay')!;
    target.timeline.video.push({
      ...structuredClone(target.timeline.video.find((track) => track.id === 'main')!),
      id: 'pip',
      group: null,
      clips: [{ ...structuredClone(gameplay), id: 'pip-1' }],
    });
    const gone = target.timeline.video.find((track) => track.group === 'skin-hud')!.id;
    target.timeline.video = target.timeline.video.filter((track) => track.id !== gone);
    const json = (id: string) => JSON.stringify(target.timeline.video.find((t) => t.id === id));
    const next = {
      ...target,
      ...projectFromParts(profile.parts, target, DEFAULT_PREFS, newState(target).editContext()),
    };
    expect(JSON.stringify(next.timeline.video.find((track) => track.id === 'main'))).toBe(
      json('main'),
    );
    expect(next.timeline.video.some((track) => track.id === 'pip')).toBe(true);
    // The profile's track is back.
    expect(next.timeline.video.some((track) => track.id === gone)).toBe(true);
    expect(next.timeline.audio.map((track) => track.id)).toEqual(
      expect.arrayContaining(['gameplay-audio', 'card-music']),
    );
    expect(next.timeline.links.map((link) => link.id)).toEqual(
      expect.arrayContaining(['link-gameplay-1', 'link-player-card']),
    );
  });

  it('gives the project it was saved from back unchanged', () => {
    const base = project();
    const profile = profileOf(base, savedTracks(base));
    const next = projectFromParts(profile.parts, base, DEFAULT_PREFS, newState(base).editContext());
    expect(next.timeline).toEqual(base.timeline);
  });

  it('lays the clips against the cards the time line rules just made', () => {
    const base = project();
    const profile = profileOf(base, savedTracks(base));
    const before = starts(base.timeline);
    // A longer player card moves the play: the clips over the play are laid on the new place.
    profile.parts.timeline = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
    profile.parts.timeline.intro.playerCard.duration = 8000;
    const target = project();
    const next = {
      ...target,
      ...projectFromParts(profile.parts, target, DEFAULT_PREFS, newState(target).editContext()),
    };
    const after = starts(next.timeline);
    expect(after.play).toBe(before.play + 3000);
    expect(after.hud).toBe(after.play);
  });

  it('keeps the rules, and gives the elements their default tracks, when the tracks do not fit', () => {
    const base = project();
    const tracks = savedTracks(base);
    const named = tracks.video.find((entry) => 'clips' in entry)!;
    if ('clips' in named) named.name = 'n'.repeat(100);
    const profile = profileOf(base, tracks);
    profile.parts.timeline = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
    profile.parts.timeline.intro.playerCard.duration = 8000;
    const warnings: string[] = [];
    const target = project();
    const next = {
      ...target,
      ...projectFromParts(
        profile.parts,
        target,
        DEFAULT_PREFS,
        newState(target).editContext(),
        (message) => warnings.push(message),
      ),
    };
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('tracks were not applied');
    expect(warnings[0]).toContain('default tracks');
    // The rules were applied, the elements have tracks, none the profile's.
    const play = (timeline: StudioProject['timeline']) =>
      timeline.video
        .find((track) => track.id === 'main')!
        .clips.find((clip) => clip.kind === 'gameplay')!.start;
    expect(play(next.timeline)).toBe(play(base.timeline) + 3000);
    const elements = next.timeline.video.flatMap((track) => track.clips);
    expect(elements.filter((clip) => clip.kind === 'element').length).toBeGreaterThan(0);
    expect(next.timeline.video.some((track) => track.name === 'n'.repeat(100))).toBe(false);
  });

  it('keeps the tracks of a project when only the layout is applied', () => {
    const base = project();
    const profile = profileOf(base, savedTracks(base));
    delete profile.parts.tracks;
    const next = {
      ...base,
      ...projectFromParts(profile.parts, base, DEFAULT_PREFS, newState(base).editContext()),
    };
    expect(next.timeline.video.map((track) => track.id)).toEqual(
      base.timeline.video.map((track) => track.id),
    );
  });
});

describe('the profile a project names', () => {
  it('is kept with the project, and only profile ids name a profile', () => {
    const store = memory();
    saveProject('replay:1', { ...project(), presetId: profilePresetId('p2') }, store);
    const read = loadProject('replay:1', SCENES, store);
    expect(profileIdOf(read.presetId)).toBe('p2');
    expect(profileIdOf('builtin:showcase')).toBeNull();
    expect(profileIdOf(null)).toBeNull();
  });
});

describe('the parts in words', () => {
  it('sum up each part a profile has', () => {
    const profile = sampleProfile();
    expect(PROFILE_PARTS.map((part) => [PART_TITLES[part], partSummary(profile, part)])).toEqual([
      ['Layout', expect.stringMatching(/^\d+ elements shown · Gameplay \d+/)],
      ['Widget look & accent colour', '#ff5fa2 · from director'],
      ['Scene cards', expect.stringContaining('Results: Showcase')],
      [
        'Intro, outro & failure',
        'Player card 3 s · Beatmap card off · Results 9 s · failure: freeze',
      ],
      // The sample has no saved tracks.
      ['Tracks & clips', ''],
      ['Skin & gameplay look', 'Some Skin · dim 80%'],
      ['Auto cursor', 'natural cursor'],
      ['Video export settings', '1920×1080 · 30 fps · built-in H264 · no blur'],
      ['Thumbnail style', '8 elements shown · from Minimal'],
      ['YouTube title & description', 'Title and description templates'],
    ]);
    const withTracks = structuredClone(profile);
    withTracks.parts.tracks = {
      video: [{ role: 'main', id: 'main' }],
      audio: [],
      groups: [],
      links: [],
    };
    expect(partSummary(withTracks, 'tracks')).toBe('0 tracks · 0 clips · 0 groups · 0 links');
    expect(partSummary(profileWithParts(profile, ['theme']), 'layout')).toBe('');
    expect(BUILTIN_PRESETS.length).toBeGreaterThan(0);
  });
});
