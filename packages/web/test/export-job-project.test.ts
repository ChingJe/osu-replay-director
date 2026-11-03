/** The project an export job without a playback starts from. */
import { afterEach, describe, expect, it } from 'vitest';
import { defaultLayout } from '@ord/core';
import type { Profile } from '@ord/core';
import { openJobProject } from '../src/export/job-project.ts';
import { newProfile } from '../src/profiles-ui/profile-look.ts';
import { DEFAULT_PREFS } from '../src/prefs.ts';
import { rememberPreset } from '../src/studio/project.ts';

function memory(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
  } as Storage;
}

function layoutMoved(dx: number) {
  const layout = defaultLayout();
  const element = layout.elements.find(
    (entry) => entry.type !== 'playfield' && entry.rect !== null,
  )!;
  element.rect = { ...element.rect!, x: element.rect!.x + dx };
  return layout;
}

/** A page whose library has the profile "7" (the studio's choice) and a log of what was read. */
function page(chosen: Profile): { reads: string[] } {
  const reads: string[] = [];
  const ord = {
    invoke: async (channel: string, request: { id: string }) => {
      if (channel !== 'profiles.get') throw new Error(channel);
      reads.push(request.id);
      return { ok: true, value: { id: request.id, modifiedAt: 0, profile: chosen } };
    },
    on: () => () => {},
  };
  const store = memory();
  (globalThis as unknown as { window: unknown }).window = { ord, localStorage: store };
  rememberPreset({ id: 'profile:7', name: 'Studio choice' }, store);
  return { reads };
}

afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

const xOf = (layout: ReturnType<typeof defaultLayout>) =>
  layout.elements.find((entry) => entry.type !== 'playfield' && entry.rect !== null)!.rect!.x;

describe('the project of a job for a replay never opened', () => {
  const studio = newProfile('Studio choice', { layout: layoutMoved(10) }, '1.0.0', null);
  const own = newProfile('Own', { layout: layoutMoved(90) }, '1.0.0', null);

  it('starts from the preset chosen in the studio when the job names no profile', async () => {
    const { reads } = page(studio);
    const opened = await openJobProject('r1', DEFAULT_PREFS, undefined);
    expect(reads).toEqual(['7']);
    expect(xOf(opened.look.layout)).toBe(xOf(layoutMoved(10)));
    expect(opened.look.presetId).toBe('profile:7');
  });

  it('starts from the job’s own profile, and does not read the choice of the studio', async () => {
    const { reads } = page(studio);
    const opened = await openJobProject('r1', DEFAULT_PREFS, own);
    expect(reads).toEqual([]);
    expect(xOf(opened.look.layout)).toBe(xOf(layoutMoved(90)));
    expect(opened.look.presetId).toBeNull();
  });
});
