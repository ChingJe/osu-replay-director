/** Replace file… changes nothing on a locked track, as no other control of the panel does. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinSceneChoices } from '@ord/core';
import { DEFAULT_BACKGROUNDS, DEFAULT_TIMELINE_RULES, applyEdit, clipPlaces } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { rememberAsset } from '../src/assets/asset-catalogue.ts';
import { clipPanel } from '../src/studio/panel/clip-panel.ts';
import type { PanelContext } from '../src/studio/panel/context.ts';
import { until } from '../../../test-support/timing.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import type { FakeElement } from './fake-dom.ts';
import { editContext, newState, withElement } from './project-fixtures.ts';
import { wholeProject } from './skin-project.ts';

const toasts = vi.hoisted(() => [] as unknown[][]);
vi.mock('../src/ui/toast.ts', () => ({ showToast: (...said: unknown[]) => toasts.push(said) }));

const OLD = 'a'.repeat(64);
const NEW = 'b'.repeat(64);
const STORED = { bytes: 1, width: 10, height: 10, lastUsedMs: 0 };
const PICTURE = { type: 'png' as const, durationMs: null, ...STORED };

beforeEach(() => {
  installFakeDom();
  const create = document.createElement;
  document.createElement = ((tag: string) => {
    const made = create(tag) as unknown as FakeElement;
    Object.assign(made.style, { setProperty: () => {} });
    return made;
  }) as never;
  vi.stubGlobal('window', { addEventListener: () => {}, innerWidth: 1280, innerHeight: 720 });
  toasts.length = 0;
});
afterEach(() => vi.unstubAllGlobals());

const locking = (timeline: EditTimeline, id: string): EditTimeline => ({
  ...timeline,
  video: timeline.video.map((track) =>
    track.clips.some((clip) => clip.id === id) ? { ...track, locked: true } : track,
  ),
  audio: timeline.audio.map((track) =>
    track.clips.some((clip) => clip.id === id) ? { ...track, locked: true } : track,
  ),
});

/** Picks the new file with the panel's button for the clip `id`; resolves once it has answered. */
async function replace(state: ReturnType<typeof newState>, id: string): Promise<void> {
  state.select({ clips: [id] });
  const ctx = {
    state,
    playhead: 0,
    frameMs: 10,
    facts: {},
    boxes: new Map(),
    sceneData: null,
    replayMods: [],
    drawnMods: [],
    websiteLine: () => null,
    undrawnLine: () => null,
    refreshFiles: () => {},
    files: {
      pick: () => Promise.resolve(NEW),
      name: () => 'new.png',
      thumbnail: () => document.createElement('i'),
    },
    styleFolds: { isOpen: () => false, setOpen: () => {}, isFolded: () => false },
    keys: { selection: null, curve: { update: () => {}, element: document.createElement('div') } },
  } as unknown as PanelContext;
  const rows = clipPanel(ctx, id) as unknown as FakeElement[];
  rows.flatMap((row) => allOf(row, '[data-studio="replace-file"]'))[0]!.click();
  await until(() => toasts.length > 0 || state.undoLabel !== null);
}

describe('Replace file… on a locked track', () => {
  it('leaves the clip as it is and says why', async () => {
    for (const sha256 of [OLD, NEW]) rememberAsset({ sha256, name: 'x.png', ...PICTURE });
    const base = wholeProject();
    const { timeline, id } = withElement(base.timeline, 'image', OLD);
    const state = newState({ ...base, timeline: locking(timeline, id) });
    const before = state.timeline;
    await replace(state, id);
    expect(state.timeline).toBe(before);
    expect(toasts).toEqual([['A track of these clips is locked', 'warning']]);
  });

  it('leaves the clip as it is when only the sound linked to it is on a locked track', async () => {
    const video = { type: 'mp4' as const, durationMs: 5000, ...STORED };
    for (const sha256 of [OLD, NEW]) rememberAsset({ sha256, name: 'x.mp4', ...video });
    const base = wholeProject();
    const placed = applyEdit(
      base.timeline,
      {
        op: 'placeMedia',
        item: {
          kind: 'video',
          asset: { sha256: OLD, type: 'mp4', name: 'x.mp4' },
          inPoint: 0,
          duration: 5000,
          sounds: [{ stream: 0 }],
        },
        at: 100_000,
        track: null,
        params: {
          rules: DEFAULT_TIMELINE_RULES,
          cards: builtinSceneChoices(),
          gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
        },
      },
      editContext(),
    );
    if (!placed.ok) throw new Error(placed.reason);
    const picture = placed.select![0]!;
    const link = placed.timeline.links.find((entry) => entry.clips.includes(picture))!;
    const places = clipPlaces(placed.timeline);
    const sound = link.clips.find((id) => places.get(id)!.clip.kind === 'media')!;
    const state = newState({ ...base, timeline: locking(placed.timeline, sound) });
    const before = state.timeline;
    await replace(state, picture);
    expect(state.timeline).toBe(before);
    expect(toasts).toEqual([['A track of these clips is locked', 'warning']]);
  });

  it('replaces the file of the same clip when its track is not locked', async () => {
    for (const sha256 of [OLD, NEW]) rememberAsset({ sha256, name: 'x.png', ...PICTURE });
    const base = wholeProject();
    const { timeline, id } = withElement(base.timeline, 'image', OLD);
    const state = newState({ ...base, timeline });
    await replace(state, id);
    const clip = clipPlaces(state.timeline).get(id)!.clip as unknown as {
      options: { file: string };
    };
    expect(clip.options.file).toBe(NEW);
  });
});
