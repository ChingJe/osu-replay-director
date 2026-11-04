/**
 * Which preset or profile the Presets tab remembers as the one new projects start from: the one
 * applied (also by Revert), saved to, or saved as; not a profile that has no layout.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SCENE_STYLE, defaultLayout, templateDesign } from '@ord/core';
import type { ProfileParts, StoredProfile } from '@ord/core';
import { ProfileLibrary } from '../src/profiles-ui/profile-library.ts';
import { newProfile } from '../src/profiles-ui/profile-look.ts';
import { DEFAULT_PREFS } from '../src/prefs.ts';
import { forgetPreset, selectedPreset } from '../src/prefs-store.ts';
import { settingsScenes } from '../src/studio/project.ts';
import { PresetsTab } from '../src/studio/presets-tab.ts';
import { loadProject, newState } from './project-fixtures.ts';

const SCENES = settingsScenes({ scenes: DEFAULT_SCENE_STYLE });

function memory(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  } as Storage;
}

function profileOf(id: string, name: string, parts: ProfileParts): StoredProfile {
  return { id, modifiedAt: 0, profile: newProfile(name, parts, '1.0.0', null) };
}

/** A page with a bridge that answers what the tab asks, and the storage the choice goes to. */
function page(): { store: Storage; saved: unknown[] } {
  const store = memory();
  const saved: unknown[] = [];
  const answers: Record<string, unknown> = {
    'app.info': { version: '1.0.0' },
    'library.listSkins': [],
    'assets.list': [],
    'profiles.list': [],
    'settings.writePortable': null,
    'settings.writeMachine': null,
  };
  const ord = {
    invoke: async (channel: string, request: unknown) => {
      if (channel === 'profiles.save') {
        saved.push(request);
        return { ok: true, value: profileOf('7', 'Saved', {}) };
      }
      if (!(channel in answers)) throw new Error(`unexpected call ${channel}`);
      return { ok: true, value: answers[channel] };
    },
    on: () => () => {},
  };
  (globalThis as unknown as { window: unknown }).window = { ord, localStorage: store };
  return { store, saved };
}

afterEach(() => {
  forgetPreset();
  delete (globalThis as unknown as { window?: unknown }).window;
});

/** The tab's actions, which the buttons of the panel call. */
interface Actions {
  applyBuiltin(id: string, name: string): void;
  applyProfile(stored: StoredProfile): Promise<void>;
  saveTo(stored: StoredProfile): Promise<void>;
}

function tab(): Actions {
  const state = newState(loadProject('replay:1', SCENES, memory()));
  return new PresetsTab({
    state,
    profiles: new ProfileLibrary(),
    prefs: () => DEFAULT_PREFS,
    applyPrefs: () => {},
    toast: vi.fn(),
    changed: () => {},
  }) as unknown as Actions;
}

describe('the preset new projects start from', () => {
  it('is the built-in preset applied', () => {
    page();
    tab().applyBuiltin('builtin:showcase', 'Showcase');
    expect(selectedPreset()).toEqual({ id: 'builtin:showcase', name: 'Showcase' });
  });

  it('is the profile applied, which is also what Revert does', async () => {
    page();
    await tab().applyProfile(profileOf('7', 'Mine', { layout: defaultLayout() }));
    expect(selectedPreset()).toEqual({ id: 'profile:7', name: 'Mine' });
  });

  it('is not a profile without a layout, whose look no project starts from', async () => {
    page();
    await tab().applyProfile(profileOf('8', 'Thumbnail', { thumb: templateDesign() }));
    expect(selectedPreset()).toBeNull();
  });

  it('is the profile the look is saved to', async () => {
    const { saved } = page();
    await tab().saveTo(profileOf('7', 'Mine', { layout: defaultLayout() }));
    expect(saved).toHaveLength(1);
    expect(selectedPreset()).toEqual({ id: 'profile:7', name: 'Mine' });
  });

  it('is not changed by a profile that could not be saved to', async () => {
    page();
    const failing = tab();
    (globalThis as unknown as { window: { ord: { invoke: unknown } } }).window.ord.invoke = async (
      channel: string,
    ) =>
      channel === 'profiles.save'
        ? { ok: false, error: { code: 'BAD_REQUEST', message: 'no' } }
        : { ok: true, value: [] };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await failing.saveTo(profileOf('7', 'Mine', { layout: defaultLayout() }));
    expect(selectedPreset()).toBeNull();
  });
});
