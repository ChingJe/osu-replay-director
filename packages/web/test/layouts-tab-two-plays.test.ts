/** The Layouts tab of a project of two plays. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_STYLES,
  builtinLayoutPresetById,
  builtinSceneLooks,
  defaultOptions,
  kindOfLayoutPreset,
  savedElementClips,
} from '@ord/core';
import type { LayoutPreset, LayoutRect, SkinInfo, StoredLayoutPreset } from '@ord/core';
import {
  cardClipsOf,
  elementClipsOf,
  firstLooksOf,
  lookKey,
  playOf,
  playfieldClipsOf,
  sidesOf,
} from '@ord/core/edit';
import type { EditContext, EditTimeline, ElementClip, PlayNames, PlayNumber } from '@ord/core/edit';
import { facts } from '../../core/test/edit-fixtures.ts';
import { newVideo, twoPlays } from '../../core/test/two-plays-fixtures.ts';
import { sampleLayoutPreset } from '../../../test-support/layout-presets.ts';
import { random } from '../../../test-support/random.ts';
import type { Rng } from '../../../test-support/random.ts';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { restingTransform } from '../../core/src/edit/element-tracks.ts';
import { LayoutPresetLibrary } from '../src/layout-presets/layout-preset-library.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import {
  forgetLayoutPreset,
  rememberLayoutPreset,
  selectedLayoutPreset,
  setFollowsAppliedLayoutPreset,
} from '../src/prefs/prefs-store.ts';
import { StudioState } from '../src/project/studio-state.ts';
import { styleDefaultBox } from '../src/render/hud/hud-styles.ts';
import { LayoutsTab } from '../src/studio/layout-presets/layouts-tab.ts';
import type { FakeElement } from './fake-dom.ts';
import { allOf, installFakeDom } from './fake-dom.ts';
import { STYLE_CONTEXT, loadProject, projectMemory } from './project-fixtures.ts';

fakeTextMeasuring();

const asks = vi.hoisted(() => ({
  apply: vi.fn<(stored: unknown, run: (parts: string[]) => void) => void>(),
}));
vi.mock('../src/layout-presets-ui/layout-preset-dialogs.ts', async (original) => ({
  ...(await original<object>()),
  openApplyDialog: asks.apply,
}));
vi.mock('../src/project/pack-list.ts', () => ({ refreshStylePacks: async () => {} }));
vi.mock('../src/layout-presets-ui/save-look.ts', () => ({
  chooseLookToSave: async (input: { now: unknown }) => ({
    name: 'Brand new',
    parts: input.now,
    files: [],
  }),
}));

/** A new video of two plays with its cards. */
const laidOut: typeof newVideo = (first, second, input = {}) => {
  const ending = input.shape === 'vertical' ? '-vertical' : '';
  const look = `builtin:${input.look ?? 'arc'}-of-two${ending}`;
  const cards = firstLooksOf(builtinLayoutPresetById(look)!.parts.scenes);
  return newVideo(first, second, { cards, ...input });
};

const skin = (id: string, name: string): SkinInfo => ({ id, name, author: '', builtin: false });
const SKINS = [skin('imported:one', 'One Skin'), skin('imported:two', 'Two Skin')];
const SKIN_OF = { 1: 'imported:one', 2: 'imported:two' } as const;

const HERE: PlayNames = ['Made Up', 'Invented'];
const THERE: PlayNames = ['Nobody', 'Someone'];
const WHOLE = facts({});
const SHORT = facts({ start: 2500, end: 47_000 });

interface Tab {
  applyBuiltin(id: string, name: string): void;
  applyLayoutPreset(preset: StoredLayoutPreset): Promise<void>;
  applyDialog(preset: StoredLayoutPreset): void;
  revertLayoutPreset(preset: StoredLayoutPreset): Promise<void>;
  saveAsNew(): Promise<void>;
  render(): FakeElement[];
  status(): { name: string | null; modified: boolean };
  readonly look: { applied(): { changes: { label: string }[] } | null };
}

/** `timeline` with a skin and a sound of its own for each play. */
function dressed(timeline: EditTimeline): EditTimeline {
  for (const track of [...timeline.video, ...timeline.audio]) {
    for (const clip of track.clips) {
      if (clip.kind !== 'playfield' && clip.kind !== 'fail' && clip.kind !== 'gameplayAudio') {
        continue;
      }
      const play = playOf(clip);
      if (clip.kind !== 'gameplayAudio') {
        clip.look = { ...clip.look!, skinId: SKIN_OF[play], cursorSize: play === 1 ? 0.8 : 1.3 };
      } else {
        clip.skinId = SKIN_OF[play];
        if ('stems' in clip) clip.stems.musicDb = play === 1 ? -2 : -60;
      }
    }
  }
  for (const track of timeline.audio) {
    if (track.clips.some((clip) => 'play' in clip && clip.play === 2)) track.volumeDb = -7;
  }
  return timeline;
}

const SKIN_STYLE = 'builtin:accuracy.skin';

/** Draws the accuracy of `play` in the images of `skinId`, which has no place of its own. */
function inSkin(timeline: EditTimeline, play: PlayNumber, skinId?: string): void {
  const clip = accuracyOf(timeline, play);
  Object.assign(clip, {
    styleId: SKIN_STYLE,
    options: defaultOptions(BUILTIN_STYLES.get(SKIN_STYLE)!.options),
    ...(skinId === undefined ? {} : { skinId }),
    ignoreBeatmapSkin: false,
    transform: restingTransform(),
  });
}

const accuracyOf = (timeline: EditTimeline, play: PlayNumber): ElementClip =>
  elementClipsOf(timeline).find((clip) => clip.type === 'accuracy' && playOf(clip) === play)!;

/** Where the preview draws what has no place, which is as wide as the images of its skin. */
const boxesOf = (timeline: EditTimeline): Map<string, LayoutRect> =>
  new Map(
    elementClipsOf(timeline)
      .filter(({ transform }) => transform.rect === null)
      .map((clip) => [
        lookKey(clip),
        styleDefaultBox(clip, 'horizontal') ?? {
          x: 1500,
          y: 90,
          width: 40 * (clip.skinId ?? '').length,
          height: 60,
        },
      ]),
  );

/** `preset` without the skin part. */
function withoutSkinPart({ layoutPreset, ...stored }: StoredLayoutPreset): StoredLayoutPreset {
  const { skin: _, ...parts } = layoutPreset.parts;
  return { ...stored, layoutPreset: { ...layoutPreset, parts } };
}

interface Opened {
  readonly timeline?: EditTimeline;
  readonly players?: PlayNames;
  readonly first?: typeof WHOLE;
  readonly second?: typeof WHOLE;
  readonly presets?: StoredLayoutPreset[];
  readonly skins?: readonly SkinInfo[];
}

async function open({
  players = HERE,
  first = WHOLE,
  second = SHORT,
  timeline = laidOut(first, second, { players }),
  presets = [],
  skins = SKINS,
}: Opened = {}) {
  const saves: { id: string | null; layoutPreset: LayoutPreset }[] = [];
  const answers: Record<string, unknown> = { 'library.listSkins': skins };
  const ord = {
    invoke: async (channel: string, request: (typeof saves)[number]) => {
      if (channel !== 'layoutPresets.save') return { ok: true, value: answers[channel] ?? [] };
      saves.push(request);
      return { ok: true, value: { ...request, id: request.id ?? '99', modifiedAt: 0 } };
    },
    on: () => () => {},
  };
  (globalThis as unknown as { window: unknown }).window = { ord, addEventListener: () => {} };
  const drawn = { boxes: true };
  const context = (): EditContext => ({
    ...STYLE_CONTEXT,
    facts: twoPlays(first, second),
    frameMs: 1000 / 60,
    mediaLengths: new Map(),
    resolvedRects: drawn.boxes ? boxesOf(state.project.timeline) : new Map(),
    players,
  });
  const one = loadProject('replay:1', builtinSceneLooks(), projectMemory());
  const state: StudioState = new StudioState({ ...one, timeline, layoutPresetId: null }, context);
  const layoutPresets = new LayoutPresetLibrary();
  layoutPresets.layoutPresets = presets;
  layoutPresets.loaded = true;
  layoutPresets.refresh = async () => {};
  const toast = vi.fn();
  const made = new LayoutsTab({
    state,
    bins: { isOpen: () => true, setOpen: () => {} },
    layoutPresets,
    prefs: () => DEFAULT_PREFS,
    applyPrefs: () => {},
    toast,
    changed: () => {},
  });
  await (made as unknown as { readSkins(): Promise<unknown> }).readSkins();
  const tab = made as unknown as Tab;
  return { state, tab, toast, saves, drawn };
}

/** The project `opened` saved as a layout preset. */
async function savedFrom(opened: Opened): Promise<StoredLayoutPreset> {
  const { tab, saves } = await open(opened);
  await tab.saveAsNew();
  return { id: '5', modifiedAt: 0, layoutPreset: saves[0]!.layoutPreset };
}

const namesIn = (tab: Tab): string[] =>
  tab
    .render()
    .flatMap((part) => allOf(part, '.studio-layout-preset__name'))
    .map((name) => name.textContent ?? '');

beforeEach(() => {
  asks.apply.mockReset();
  forgetLayoutPreset();
  setFollowsAppliedLayoutPreset(true);
});
afterEach(() => {
  delete (globalThis as unknown as { window?: unknown }).window;
});

const mine = () => dressed(laidOut(WHOLE, SHORT));

describe('a layout preset saved from two plays', () => {
  it('is one of two, with what each play has and nothing of who plays', async () => {
    const { layoutPreset } = await savedFrom({ timeline: mine() });
    expect(layoutPreset).toMatchObject({ version: 3, plays: 2 });
    const { skin: saved, timeline } = layoutPreset.parts;
    expect([saved!.name, saved!.others![0]!.name]).toEqual(['One Skin', 'Two Skin']);
    expect(saved!.others![0]!.gameplay.cursorSize).toBe(1.3);
    expect(timeline!.mix.others![0]).toMatchObject({ volumeDb: -7, stems: { musicDb: -60 } });
    const text = JSON.stringify(layoutPreset);
    for (const name of [...HERE, 'imported:']) expect(text).not.toContain(name);
  });

  it('replaces one of its name that is of two plays, and never one of a single play', async () => {
    const one = { id: '6', modifiedAt: 0, layoutPreset: sampleLayoutPreset('Brand new') };
    const beside = await open({ presets: [one] });
    await beside.tab.saveAsNew();
    expect(beside.saves.map(({ id }) => id)).toEqual([null]);
    const over = await open({ presets: [one, await savedFrom({})] });
    await over.tab.saveAsNew();
    expect(over.saves.map(({ id }) => id)).toEqual(['5']);
  });

  it('changes nothing of the project it is from, in one step, and leaves it as applied', async () => {
    const stored = await savedFrom({ timeline: mine() });
    const { state, tab } = await open({ timeline: mine(), presets: [stored] });
    const before = state.project;
    await tab.applyLayoutPreset(stored);
    await vi.waitFor(() => expect(state.project.layoutPresetId).toBe('layoutPreset:5'));
    expect(state.project.timeline).toEqual(before.timeline);
    expect(tab.status()).toEqual({ name: 'Brand new', modified: false });
    state.undo();
    expect(state.project).toEqual(before);
  });

  it('gives each play of another project what it gave that play, and the names of its players', async () => {
    const stored = await savedFrom({ timeline: mine() });
    const other = { first: SHORT, second: WHOLE, players: THERE };
    const { state, tab, toast } = await open({
      ...other,
      timeline: laidOut(SHORT, WHOLE, { players: THERE, look: 'riso' }),
      presets: [stored],
    });
    await tab.applyLayoutPreset(stored);
    expect(toast).toHaveBeenLastCalledWith('Applied Brand new', 'success');
    const { timeline } = state.project;
    const wanted = dressed(laidOut(SHORT, WHOLE, { players: THERE }));
    const songs = (one: EditTimeline) =>
      elementClipsOf(one).filter(({ type }) => type === 'mapInfo');
    // The name of the song reads the play that opens the video.
    for (const clip of [...songs(timeline), ...songs(wanted)]) delete clip.play;
    expect(timeline).toEqual(wanted);
    expect(tab.status().modified).toBe(false);
  });

  it('is told as changed by what either play changes, and given back by Revert', async () => {
    const stored = await savedFrom({ timeline: mine() });
    const { state, tab } = await open({ timeline: mine(), presets: [stored] });
    await tab.applyLayoutPreset(stored);
    await vi.waitFor(() => expect(state.project.layoutPresetId).toBe('layoutPreset:5'));
    const applied = state.project.timeline;
    for (const play of [1, 2] as PlayNumber[]) {
      const timeline = structuredClone(applied) as EditTimeline;
      const field = playfieldClipsOf(timeline).find((clip) => playOf(clip) === play)!;
      field.look.cursorSize = 2;
      expect(state.commit({ timeline }, 'Change')).toMatchObject({ ok: true });
      expect(tab.status().modified).toBe(true);
      const labels = tab.look.applied()!.changes.map(({ label }) => label);
      expect(labels).toEqual([`${HERE[play - 1]!}: Cursor size`]);
      await tab.revertLayoutPreset(stored);
      await vi.waitFor(() => expect(tab.status().modified).toBe(false));
      expect(state.project.timeline).toEqual(applied);
    }
  });

  it('is no change of a project whose plays have changed sides', async () => {
    const stored = await savedFrom({ timeline: mine() });
    const { state, tab } = await open({ timeline: mine(), presets: [stored] });
    await tab.applyLayoutPreset(stored);
    await vi.waitFor(() => expect(state.project.layoutPresetId).toBe('layoutPreset:5'));
    expect(state.edit({ op: 'swapSides' })).toMatchObject({ ok: true });
    const swapped = state.project.timeline;
    expect(tab.status().modified).toBe(false);
    await tab.revertLayoutPreset(stored);
    expect(state.project.timeline).toEqual(swapped);
  });

  it('keeps the looks of both cards, and no name typed on them nor who is on the left', async () => {
    const timeline = mine();
    for (const card of cardClipsOf(timeline)) {
      card.player = { name: 'Typed One' };
      card.secondPlayer = { name: 'Typed Two' };
      const compare = card.scene === 'results' ? { compare: 'score' } : {};
      card.options = { ...card.options, 'left-play': 'second', ...compare };
    }
    const stored = await savedFrom({ timeline });
    expect(JSON.stringify(stored)).not.toContain('Typed');
    const { state, tab } = await open({ presets: [stored] });
    await tab.applyLayoutPreset(stored);
    await vi.waitFor(() => expect(state.project.layoutPresetId).toBe('layoutPreset:5'));
    const cards = cardClipsOf(state.project.timeline);
    expect(cards.map(sidesOf)).toEqual([
      [1, 2],
      [1, 2],
    ]);
    expect(cards[1]!.options['compare']).toBe('score');
    expect(tab.status().modified).toBe(false);
  });

  it('gives a part of it alone', async () => {
    const stored = await savedFrom({ timeline: mine() });
    const { state, tab } = await open({ presets: [stored] });
    const before = structuredClone(state.project.timeline);
    asks.apply.mockImplementation((_stored, run) => run(['skin']));
    tab.applyDialog(stored);
    await vi.waitFor(() => expect(state.project.timeline).not.toEqual(before));
    const skins = playfieldClipsOf(state.project.timeline).map((clip) => [
      playOf(clip),
      clip.look.skinId,
    ]);
    expect(skins).toEqual([
      [1, SKIN_OF[1]],
      [2, SKIN_OF[2]],
    ]);
    expect(state.project.timeline.audio.map(({ volumeDb }) => volumeDb)).toEqual(
      before.audio.map(({ volumeDb }) => volumeDb),
    );
    expect(state.project.layoutPresetId).toBeNull();
  });

  it('names each skin that the library lacks', async () => {
    const stored = await savedFrom({ timeline: mine() });
    const { tab, toast } = await open({ presets: [stored], skins: [SKINS[0]!] });
    await tab.applyLayoutPreset(stored);
    expect(toast).toHaveBeenLastCalledWith(
      'Applied Brand new · the skin “Two Skin” is not in the library',
      'warning',
    );
  });
});

describe('the skin elements of two plays', () => {
  const EARLY = facts({ start: 500, end: 50_000 });

  it.each([
    ['the first', WHOLE, SHORT],
    ['the second', WHOLE, EARLY],
  ] as const)(
    'take the skin of their own play where theirs is not there, when %s starts first',
    async (_which, first, second) => {
      const far = { 1: 'imported:far', 2: 'imported:away' } as const;
      const made = mine();
      for (const play of [1, 2] as const) inSkin(made, play, far[play]);
      const stored = withoutSkinPart(
        await savedFrom({
          timeline: made,
          skins: [...SKINS, skin(far[1], 'Far'), skin(far[2], 'Away')],
        }),
      );
      const { state, tab, toast } = await open({
        first,
        second,
        timeline: dressed(newVideo(first, second)),
        presets: [stored],
      });
      await tab.applyLayoutPreset(stored);
      await vi.waitFor(() => expect(state.project.layoutPresetId).toBe('layoutPreset:5'));
      for (const play of [1, 2] as const) {
        expect(accuracyOf(state.project.timeline, play).skinId).toBe(SKIN_OF[play]);
      }
      const told = toast.mock.lastCall![0] as string;
      expect(told).toMatch(/“Far”[^·]*: One Skin is used · .*“Away”[^·]*: Two Skin is used$/u);
    },
  );

  it('are no change where the layout preset names no skin for them, whichever starts first', async () => {
    const made = dressed(newVideo(WHOLE, EARLY));
    for (const play of [1, 2] as const) inSkin(made, play, SKIN_OF[play]);
    const stored = withoutSkinPart(await savedFrom({ timeline: made, second: EARLY }));
    for (const clip of savedElementClips(stored.layoutPreset.parts.tracks!)) delete clip.skinName;
    const { state, tab } = await open({ timeline: made, second: EARLY, presets: [stored] });
    state.commit({ layoutPresetId: 'layoutPreset:5' }, 'Choose');
    expect(tab.status()).toEqual({ name: 'Brand new', modified: false });
  });

  it('take what the skin part gives their own play', async () => {
    const made = mine();
    for (const play of [1, 2] as const) inSkin(made, play, SKIN_OF[play]);
    const stored = await savedFrom({ timeline: made });
    for (const clip of savedElementClips(stored.layoutPreset.parts.tracks!)) delete clip.skinName;
    const { state, tab } = await open({ presets: [stored] });
    await tab.applyLayoutPreset(stored);
    await vi.waitFor(() => expect(state.project.layoutPresetId).toBe('layoutPreset:5'));
    for (const play of [1, 2] as const) {
      expect(accuracyOf(state.project.timeline, play).skinId).toBe(SKIN_OF[play]);
    }
    expect(tab.status().modified).toBe(false);
  });

  it('are told of for each player where one skin that is not there was of both', async () => {
    const made = mine();
    for (const play of [1, 2] as const) inSkin(made, play, 'imported:far');
    const far = [...SKINS, skin('imported:far', 'Far')];
    const stored = withoutSkinPart(await savedFrom({ timeline: made, skins: far }));
    const told = async (timeline: EditTimeline): Promise<string> => {
      const { tab, toast } = await open({ timeline, presets: [stored] });
      await tab.applyLayoutPreset(stored);
      await vi.waitFor(() => expect(toast).toHaveBeenCalled());
      return toast.mock.lastCall![0] as string;
    };
    const gone = "The skin “Far” of the layout preset's skin elements is not in the library";
    expect(await told(mine())).toBe(
      `Applied Brand new · Made Up: ${gone}: One Skin is used · Invented: ${gone}: Two Skin is used`,
    );
    const alike = mine();
    for (const clip of playfieldClipsOf(alike)) clip.look.skinId = SKIN_OF[1];
    expect(await told(alike)).toBe(`Applied Brand new · ${gone}: One Skin is used`);
  });

  it.each([
    ['named', true],
    ['not named', false],
  ] as const)(
    'are no change where the plays have changed sides, and Revert gives that back (skins %s)',
    async (_which, named) => {
      const made = mine();
      for (const play of [1, 2] as const) inSkin(made, play, SKIN_OF[play]);
      const stored = await savedFrom({ timeline: made });
      if (!named) {
        for (const clip of savedElementClips(stored.layoutPreset.parts.tracks!)) {
          delete clip.skinName;
        }
      }
      const { state, tab, drawn } = await open({ timeline: made, presets: [stored] });
      await tab.applyLayoutPreset(stored);
      await vi.waitFor(() => expect(state.project.layoutPresetId).toBe('layoutPreset:5'));
      expect(state.edit({ op: 'swapSides' })).toMatchObject({ ok: true });
      const swapped = state.project.timeline;
      expect(accuracyOf(swapped, 1).transform.position.value).not.toEqual([0, 0]);
      expect(tab.status().modified).toBe(false);
      await tab.revertLayoutPreset(stored);
      expect(state.project.timeline).toEqual(swapped);
      const moved = structuredClone(swapped) as EditTimeline;
      accuracyOf(moved, 2).transform.position.value = [5, 5];
      state.commit({ timeline: moved }, 'Move');
      expect(tab.status().modified).toBe(true);
      await tab.revertLayoutPreset(stored);
      await vi.waitFor(() => expect(tab.status().modified).toBe(false));
      expect(state.project.timeline).toEqual(swapped);
      // Until the preview has drawn an element, where it is drawn is not known.
      drawn.boxes = false;
      expect(tab.status().modified).toBe(true);
      drawn.boxes = true;
      expect(tab.status().modified).toBe(false);
    },
  );
});

describe('a look changed in a project whose plays have changed sides', () => {
  /** Such a project, and its time line with another look for the accuracy of the second play, which is then put back. */
  async function changed(dress: (timeline: EditTimeline) => void, change: Partial<ElementClip>) {
    const made = mine();
    dress(made);
    const stored = await savedFrom({ timeline: made });
    const { state, tab } = await open({ timeline: made, presets: [stored] });
    await tab.applyLayoutPreset(stored);
    await vi.waitFor(() => expect(state.project.layoutPresetId).toBe('layoutPreset:5'));
    expect(state.edit({ op: 'swapSides' })).toMatchObject({ ok: true });
    const swapped = state.project.timeline;
    const other = structuredClone(swapped) as EditTimeline;
    Object.assign(accuracyOf(other, 2), change);
    state.commit({ timeline: other }, 'Change');
    expect(tab.status().modified).toBe(true);
    return { state, tab, swapped, revert: () => tab.revertLayoutPreset(stored) };
  }
  const STYLE = 'builtin:accuracy.block';

  it('is put back at once where its style has a place', async () => {
    const dress = (timeline: EditTimeline) => {
      const options = defaultOptions(BUILTIN_STYLES.get(STYLE)!.options);
      const transform = restingTransform();
      Object.assign(accuracyOf(timeline, 2), { styleId: STYLE, options, transform });
    };
    const options = defaultOptions(BUILTIN_STYLES.get(SKIN_STYLE)!.options);
    const change = { styleId: SKIN_STYLE, options, skinId: SKIN_OF[2], ignoreBeatmapSkin: false };
    const { state, tab, swapped, revert } = await changed(dress, change);
    await revert();
    expect(state.project.timeline).toEqual(swapped);
    expect(tab.status().modified).toBe(false);
  });

  it('is put back on its side where it is as large as its skin has it', async () => {
    const dress = (timeline: EditTimeline) => {
      for (const play of [1, 2] as const) inSkin(timeline, play, SKIN_OF[play]);
    };
    for (const change of [{ skinId: SKIN_OF[1] }, { ignoreBeatmapSkin: true }]) {
      const { state, tab, swapped, revert } = await changed(dress, change);
      const placeIn = (timeline: EditTimeline) =>
        accuracyOf(timeline, 2).transform.position.value[0];
      await revert();
      expect(Math.abs(placeIn(state.project.timeline) - placeIn(swapped))).toBeLessThan(300);
      expect(Math.abs(placeIn(swapped))).toBeGreaterThan(1200);
      // Drawn by now, and how large it is known.
      await revert();
      expect(state.project.timeline).toEqual(swapped);
      expect(tab.status().modified).toBe(false);
    }
  });
});

/** Two plays that start, end and fail as `r` has it. */
function somePlays(r: Rng): [typeof WHOLE, typeof WHOLE] {
  const some = () => {
    const start = Math.floor(r() * 8) * 500;
    const end = 40_000 + Math.floor(r() * 20) * 1000;
    return facts({ start, end, failTime: r() < 0.3 ? end : null });
  };
  return [some(), some()];
}

describe('changed projects of two plays', () => {
  it('are saved without who plays, and give each play what was of it', async () => {
    const r = random(7);
    for (let round = 0; round < 40; round++) {
      const shape = r() < 0.5 ? 'vertical' : 'horizontal';
      const [first, second] = somePlays(r);
      let timeline = dressed(newVideo(first, second, { shape, look: r() < 0.5 ? 'riso' : 'arc' }));
      const skinned = ([1, 2] as const).filter(() => r() < 0.6);
      for (const play of skinned) inSkin(timeline, play, SKIN_OF[play]);
      for (const track of timeline.audio) {
        if (!track.id.startsWith('gameplay-audio-fail') || r() < 0.3) continue;
        const gone = track.clips.map(({ id }) => id);
        track.clips = [];
        timeline.links = timeline.links.filter(
          ({ clips }) => !clips.some((id) => gone.includes(id)),
        );
      }
      const own = await open({ first, second, timeline });
      if (r() < 0.5) expect(own.state.edit({ op: 'swapSides' })).toMatchObject({ ok: true });
      timeline = own.state.project.timeline as EditTimeline;
      const whole = await savedFrom({ first, second, timeline });
      const where = `round ${round}`;
      for (const name of HERE) expect(JSON.stringify(whole), where).not.toContain(name);

      const back = await open({ first, second, timeline, presets: [whole] });
      await back.tab.applyLayoutPreset(whole);
      await vi.waitFor(() => expect(back.state.project.layoutPresetId).toBe('layoutPreset:5'));
      expect(back.state.project.timeline, where).toEqual(timeline);
      expect(back.tab.status().modified, where).toBe(false);

      const stored = r() < 0.5 ? whole : withoutSkinPart(whole);
      const [third, fourth] = somePlays(r);
      const named = { 1: 'imported:three', 2: 'imported:four' } as const;
      const next = newVideo(third, fourth, { shape, players: THERE });
      for (const clip of playfieldClipsOf(next)) clip.look.skinId = named[playOf(clip)];
      const there = await open({
        first: third,
        second: fourth,
        timeline: next,
        players: THERE,
        presets: [stored],
        skins: [skin(named[1], 'Three'), skin(named[2], 'Four')],
      });
      await there.tab.applyLayoutPreset(stored);
      await vi.waitFor(() => expect(there.state.project.layoutPresetId).toBe('layoutPreset:5'));
      const made = there.state.project.timeline as EditTimeline;
      for (const play of [1, 2] as const) {
        const field = playfieldClipsOf(made).find((clip) => playOf(clip) === play)!;
        const clip = accuracyOf(made, play);
        expect(clip.styleId === SKIN_STYLE, where).toBe(skinned.includes(play));
        if (skinned.includes(play)) expect(clip.skinId, where).toBe(field.look.skinId);
      }
      const names = JSON.stringify([...made.groups, ...made.audio].map(({ name }) => name));
      for (const name of HERE) expect(names, where).not.toContain(name);
      expect(made.groups.map(({ name }) => name)).toEqual([...THERE]);
    }
  });
});

describe('the list of a project of two plays', () => {
  beforeEach(() => installFakeDom());
  afterEach(() => vi.unstubAllGlobals());

  it('has the built-in looks by their names, and the layout presets of two alone', async () => {
    const pair = await savedFrom({});
    const one = { id: '6', modifiedAt: 0, layoutPreset: sampleLayoutPreset('Of one') };
    for (const shape of ['horizontal', 'vertical'] as const) {
      const { tab } = await open({
        timeline: laidOut(WHOLE, SHORT, { shape }),
        presets: [pair, one],
      });
      const ending = shape === 'vertical' ? ' Vertical' : '';
      const looks = ['Arc', 'Block', 'Hairline', 'Arcade', 'Riso', 'Visor', 'Facet'];
      expect(namesIn(tab)).toEqual([
        ...looks.map((look) => `${look}${ending}`),
        ...(shape === 'horizontal' ? ['Brand new'] : []),
      ]);
      const fields = tab.render().flatMap((part) => allOf(part, '.studio-mini__playfield'));
      expect(fields).toHaveLength(2 * namesIn(tab).length);
      const [arc] = tab.render().flatMap((part) => allOf(part, '.studio-mini'));
      const order = arc!.children.map(({ className }) => className.replace('studio-mini__', ''));
      // The comparison is under the playfields, and everything else over them.
      expect(order).toEqual(['element', 'playfield', 'playfield', ...order.slice(3)]);
      expect(new Set(order.slice(3))).toEqual(new Set(['element']));
    }
  });

  it('applies a built-in look with a click, and starts no new project from it', async () => {
    rememberLayoutPreset({ id: 'builtin:block', name: 'Block' });
    const { state, tab, toast } = await open();
    tab.applyBuiltin('builtin:visor-of-two', 'Visor');
    expect(toast).toHaveBeenLastCalledWith('Applied Visor', 'success');
    const styles = elementClipsOf(state.project.timeline).map(({ styleId }) => styleId);
    expect(styles.every((id) => id.includes('visor'))).toBe(true);
    expect(styles.every((id) => BUILTIN_STYLES.get(id) !== undefined)).toBe(true);
    expect(state.project.timeline.groups.map(({ name }) => name)).toEqual([...HERE]);
    expect(
      cardClipsOf(state.project.timeline).map(({ styleId, theme }) => [styleId, theme.baseId]),
    ).toEqual([
      ['builtin:beatmapCard.visor-pair', 'visor'],
      ['builtin:results.visor-pair', 'visor'],
    ]);
    expect(tab.status()).toEqual({ name: 'Visor', modified: false });
    expect(selectedLayoutPreset()?.id).toBe('builtin:block');
  });

  it('refuses one of a single play, and says why', async () => {
    const { state, tab, toast } = await open();
    const before = state.committed;
    const one = { id: '6', modifiedAt: 0, layoutPreset: sampleLayoutPreset('Of one') };
    expect(kindOfLayoutPreset(one.layoutPreset).plays).toBe(1);
    await tab.applyLayoutPreset(one);
    expect(state.committed).toBe(before);
    expect(toast.mock.calls).toEqual([
      ['This layout preset is for videos of one play, and this project is of two.', 'error'],
    ]);
  });
});
