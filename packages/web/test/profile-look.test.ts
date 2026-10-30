/**
 * Style profiles and the studio: the look as it is now as a profile's parts, the look a
 * profile's parts give (the project's parts and the player's settings), the old presets of the
 * page's storage moved into the library, and the parts in words.
 */
import { describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_PRESETS,
  DEFAULT_PROGRAM_SETTINGS,
  DEFAULT_SCENE_STYLE,
  PROFILE_PARTS,
  checkProfile,
  defaultLayout,
  profileChanges,
  profileWithParts,
} from '@ord/core';
import type { Profile, SkinInfo, StoredProfile } from '@ord/core';
import { profileWithAsset, sampleProfile } from '../../../test-support/profiles.ts';
import { DEFAULT_PREFS } from '../src/prefs.ts';
import type { Prefs } from '../src/prefs.ts';
import { PART_TITLES, partSummary } from '../src/profiles-ui/part-summaries.ts';
import {
  migrateUserPresets,
  profileIdOf,
  profilePresetId,
} from '../src/profiles-ui/profile-library.ts';
import {
  currentParts,
  newProfile,
  prefsFromParts,
  profileSavedTo,
  projectFromParts,
} from '../src/profiles-ui/profile-look.ts';
import { loadProject, saveProject, settingsScenes } from '../src/studio/project.ts';
import type { StudioProject } from '../src/studio/project.ts';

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
  return loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, SCENES, memory());
}

/** The project and the settings after applying every part of `profile`. */
function applied(profile: Profile, base = project(), prefs: Prefs = DEFAULT_PREFS) {
  const next = { ...base, ...projectFromParts(profile.parts, base, prefs) };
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
        if (other === part || other === 'youtube') continue;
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
    const change = projectFromParts(classic, base, DEFAULT_PREFS);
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
    expect(projectFromParts(showcase, base, DEFAULT_PREFS).scenes!.failCard!.styleId).toBe(
      'builtin:failCard.compact',
    );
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

describe('the old presets', () => {
  it('become profiles of the library, and projects name them', async () => {
    const store = memory();
    const look = { layout: defaultLayout(), theme: null };
    store.setItem(
      'ord.presets',
      JSON.stringify([
        { id: 'user:1', name: 'One', ...look, scenes: SCENES },
        { id: 'user:2', name: 'Two', ...look },
      ]),
    );
    saveProject('replay:1', { ...project(), presetId: 'user:2' }, store);
    const saved: Profile[] = [];
    const save = vi.fn(async (profile: Profile): Promise<StoredProfile> => {
      saved.push(profile);
      return { id: `p${saved.length}`, modifiedAt: 0, profile };
    });
    const count = await migrateUserPresets({ store, save, appVersion: '0.1.0', accent: '#123456' });
    expect(count).toBe(2);
    expect(saved.map((profile) => checkProfile(profile))).toEqual([null, null]);
    expect(saved.map((profile) => profile.manifest.name)).toEqual(['One', 'Two']);
    expect(saved[0]!.parts.theme!.accent).toBe('#123456');
    expect(Object.keys(saved[0]!.parts)).toEqual(['layout', 'theme', 'scenes']);
    expect(Object.keys(saved[1]!.parts)).toEqual(['layout', 'theme']);
    expect(store.getItem('ord.presets')).toBe('[]');
    const read = loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, SCENES, store);
    expect(read.presetId).toBe(profilePresetId('p2'));
    expect(profileIdOf(read.presetId)).toBe('p2');
    expect(profileIdOf('builtin:showcase')).toBeNull();
    // Nothing is left to move.
    expect(await migrateUserPresets({ store, save, appVersion: '0.1.0', accent: '#123456' })).toBe(
      0,
    );
  });

  it('move only the rest after a failure, none twice and none lost', async () => {
    const store = memory();
    const look = { layout: defaultLayout(), theme: null };
    store.setItem(
      'ord.presets',
      JSON.stringify(
        ['One', 'Two', 'Three'].map((name, i) => ({ id: `user:${i + 1}`, name, ...look })),
      ),
    );
    saveProject('replay:1', { ...project(), presetId: 'user:3' }, store);
    const library: string[] = [];
    let failAt = 'Two';
    const save = async (profile: Profile): Promise<StoredProfile> => {
      if (profile.manifest.name === failAt) throw new Error('no library');
      library.push(profile.manifest.name);
      return { id: `p${library.length}`, modifiedAt: 0, profile };
    };
    const migrate = () =>
      migrateUserPresets({ store, save, appVersion: '0.1.0', accent: '#123456' });
    await expect(migrate()).rejects.toThrow('no library');
    expect(library).toEqual(['One']);
    // The next start moves the rest.
    failAt = '';
    expect(await migrate()).toBe(2);
    expect(library).toEqual(['One', 'Two', 'Three']);
    expect(await migrate()).toBe(0);
    expect(JSON.parse(store.getItem('ord.presets')!)).toEqual([]);
    expect(loadProject('replay:1', DEFAULT_PROGRAM_SETTINGS, SCENES, store).presetId).toBe(
      profilePresetId('p3'),
    );
  });

  it('let a project saved with an old id meanwhile name the new profile', async () => {
    const store = memory();
    store.setItem(
      'ord.presets',
      JSON.stringify([{ id: 'user:1', name: 'One', layout: defaultLayout(), theme: null }]),
    );
    const save = async (profile: Profile): Promise<StoredProfile> => ({
      id: 'p1',
      modifiedAt: 0,
      profile,
    });
    await migrateUserPresets({ store, save, appVersion: '0.1.0', accent: '#123456' });
    // A studio opened before the move saves its project with the old id afterwards.
    saveProject('replay:2', { ...project(), presetId: 'user:1' }, store);
    expect(loadProject('replay:2', DEFAULT_PROGRAM_SETTINGS, SCENES, store).presetId).toBe(
      profilePresetId('p1'),
    );
    // A new project from that look too.
    expect(loadProject('replay:3', DEFAULT_PROGRAM_SETTINGS, SCENES, store).presetId).toBe(
      profilePresetId('p1'),
    );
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
      ['Skin & gameplay look', 'Some Skin · dim 80%'],
      ['Auto cursor', 'natural cursor'],
      ['Video export settings', '1920×1080 · 30 fps · built-in H264 · no blur'],
      ['Thumbnail style', '8 elements shown · from Minimal'],
      ['YouTube title & description', 'Title and description templates'],
    ]);
    expect(partSummary(profileWithParts(profile, ['theme']), 'layout')).toBe('');
    expect(BUILTIN_PRESETS.length).toBeGreaterThan(0);
  });
});
