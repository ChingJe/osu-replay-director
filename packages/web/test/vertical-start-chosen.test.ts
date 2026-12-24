import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  DEFAULT_SKIN_ID,
  builtinSceneLooks,
  layoutPresetOfShape,
  withBuiltinTheme,
} from '@ord/core';
import type {
  ComponentTheme,
  FrameShape,
  LayoutPreset,
  LayoutPresetParts,
  SkinInfo,
} from '@ord/core';
import {
  editTimelineProblem,
  elementClipsOf,
  newClipTheme,
  playfieldClipsOf,
  savedElementClips,
  shapeOf,
  timelineEnd,
} from '@ord/core/edit';
import type {
  EditTimeline,
  ElementClip,
  LayoutPresetElementClip,
  PlayFacts,
  TimelineEdit,
  VideoClip,
} from '@ord/core/edit';
import { PresetFitter } from '../src/layout-presets/fit-preset.ts';
import {
  currentParts,
  missingElementSkinNotice,
  missingSkinNotice,
  newLayoutPreset,
} from '../src/layout-presets/layout-preset-look.ts';
import { withPreset } from '../src/layout-presets/preset-on-project.ts';
import { SkinBoxes } from '../src/layout-presets/skin-boxes.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import {
  forgetLayoutPreset,
  rememberLayoutPreset,
  selectedLayoutPreset,
} from '../src/prefs/prefs-store.ts';
import type { SelectedLayoutPreset } from '../src/prefs/prefs-store.ts';
import { openProject as openStored, projectOf } from '../src/project/project.ts';
import type { StudioProject } from '../src/project/project.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
import { askedStarts, studioStarts } from '../src/studio/versions/vertical-start.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';
import { element, videoTrack } from '../../core/test/edit-fixtures.ts';
import { PLAYER_DIM, editContext } from './project-fixtures.ts';
import {
  FAILED,
  PASSED,
  cardsOf,
  clipsOf,
  edited,
  expectOpensOnPlay,
  expectSpan,
  horizontal,
  span,
  vertical,
} from './vertical-opening-fixtures.ts';

const SCENES = builtinSceneLooks();
const ACCENT = '#13579b';
const MINE: SelectedLayoutPreset = { id: 'layoutPreset:7', name: 'Tall sample' };
const HERE = { id: 'imported:here', name: 'Sample skin' } as SkinInfo;
const OTHER = { id: 'imported:other', name: 'Other sample' } as SkinInfo;
const LOST = 'Absent sample';

const saved = (parts: LayoutPresetParts, shape: FrameShape = 'vertical'): LayoutPreset =>
  layoutPresetOfShape(newLayoutPreset('Tall sample', parts, '1.0.0', null), shape);

async function starts(
  selected: SelectedLayoutPreset | null,
  read: (id: string) => Promise<LayoutPreset | null>,
  { facts = PASSED, layoutPresetId = null as string | null, skins = [HERE, OTHER] } = {},
) {
  const source = {
    fitter: new PresetFitter(
      new SkinBoxes(() => Promise.reject(new Error('no skin'))),
      currentStyles,
    ),
    listSkins: async () => skins,
    prefs: () => DEFAULT_PREFS,
    context: () => editContext(facts),
  };
  return askedStarts(source, layoutPresetId, selected, read);
}

async function madeFrom(preset: LayoutPreset, was: StudioProject, facts: PlayFacts = PASSED) {
  const before = JSON.stringify(was);
  const asked = await starts(MINE, async (id) => (id === '7' ? preset : null), { facts });
  expect(asked.notice).toBeNull();
  const [start] = asked.starts;
  expect(start!.name).toBe('Tall sample');
  await start!.prepare(was);
  const made = start!.make(was)!;
  expect(JSON.stringify(was)).toBe(before);
  const { timeline } = made.project;
  expect(shapeOf(timeline)).toBe('vertical');
  expect(editTimelineProblem(timeline, { looks: 'stored', assets: [] })).toBeNull();
  const stored = openStored(SCENES, JSON.parse(JSON.stringify(made.project)));
  const again = projectOf(stored, LONG_INTRO_RULES, facts, PLAYER_DIM);
  expect(again.origin).toBe('kept');
  expect(again.project.timeline).toEqual(timeline);
  return made;
}

async function tallParts(
  facts: PlayFacts = PASSED,
  change: (timeline: EditTimeline) => void = () => {},
): Promise<LayoutPresetParts> {
  const project = structuredClone(await vertical(horizontal(facts), facts, 'Block Vertical'));
  for (const clip of elementClipsOf(project.timeline)) {
    clip.theme = { ...clip.theme, accent: ACCENT } as never;
    clip.transform.position.value = [clip.transform.position.value[0] + 11, -7];
  }
  for (const card of cardsOf(project.timeline, 'results')) {
    card.theme = { ...card.theme, accent: ACCENT } as never;
    card.behind = { dim: 0.25, blur: 3 };
  }
  change(project.timeline);
  return currentParts({
    project,
    prefs: DEFAULT_PREFS,
    rules: { base: LONG_INTRO_RULES, failed: facts.play.failTime !== null },
    frameMs: 1000 / 60,
    skinName: OTHER.name,
    skinNameOf: () => null,
  });
}

async function shrunkParts(
  from = BUILTIN_LAYOUT_PRESETS[0],
): Promise<{ small: StudioProject; parts: LayoutPresetParts }> {
  const [, shrink] = (await starts(null, async () => null)).starts;
  await shrink!.prepare(horizontal(PASSED, from));
  const { project: small } = shrink!.make(horizontal(PASSED, from))!;
  const parts = currentParts({
    project: small,
    prefs: DEFAULT_PREFS,
    rules: { base: LONG_INTRO_RULES, failed: false },
    frameMs: 1000 / 60,
    skinName: null,
  });
  return { small, parts };
}

const withText =
  (startOf: (end: number) => number, endOf: (end: number) => number, locked = false) =>
  (timeline: EditTimeline): void => {
    const end = timelineEnd(timeline);
    const start = startOf(end);
    const text = element('mine', 'text', start, endOf(end) - start);
    timeline.video.push({ ...videoTrack('own', [text]), locked });
  };
const lockTrackOf =
  (type: string) =>
  (timeline: EditTimeline): void => {
    for (const track of timeline.video) {
      if (track.clips.some((clip) => clip.kind === 'element' && clip.type === type)) {
        track.locked = true;
      }
    }
  };
const withSecond =
  (type: string, id = 'second-0') =>
  ({ video }: EditTimeline): void => {
    const track = video.find(({ clips }) =>
      clips.some((clip) => clip.kind === 'element' && clip.type === type),
    )!;
    const second = structuredClone(track);
    Object.assign(second, { id: 'second', transitions: [] });
    second.clips[0]!.id = id;
    video.push(second);
  };
const playersOf = (clips: readonly VideoClip[]) =>
  clips.filter((clip) => clip.kind === 'element').filter(({ type }) => type === 'playerInfo');
const textOf = ({ timeline }: StudioProject) =>
  elementClipsOf(timeline).find(({ id }) => id === 'mine')!;

const lookOf = (clip: ElementClip | LayoutPresetElementClip) => ({
  styleId: clip.styleId,
  options: clip.options,
  theme: clip.theme,
  anchor: clip.anchor,
  transform: clip.transform,
});
const looksByType = (clips: readonly (ElementClip | LayoutPresetElementClip)[]) =>
  Object.fromEntries(clips.map((clip) => [clip.type, lookOf(clip)]));
const applying = (facts: PlayFacts, warn: (note: string) => void = () => {}) => ({
  fitter: new PresetFitter(
    new SkinBoxes(() => Promise.reject(new Error('no skin'))),
    currentStyles,
  ),
  skins: [HERE, OTHER],
  prefs: DEFAULT_PREFS,
  context: editContext(facts),
  warn,
});
const timesOf = (timeline: EditTimeline) =>
  [...timeline.video, ...timeline.audio].map((track) => [
    track.id,
    track.locked,
    track.clips.map((clip) => [
      clip.id,
      clip.disabled,
      ...span(timeline, clip).map((time) => Math.round(time * 100) / 100),
    ]),
  ]);
const accentOf = ({ theme }: { theme: unknown }) => (theme as { accent: string }).accent;

function withSkinnedAccuracy(parts: LayoutPresetParts, skinName: string): LayoutPresetParts {
  const copy = structuredClone(parts);
  const accuracy = savedElementClips(copy.tracks!).find(({ type }) => type === 'accuracy')!;
  Object.assign(accuracy, {
    styleId: 'builtin:accuracy.skin',
    options: {},
    skinName,
    ignoreBeatmapSkin: true,
  });
  return copy;
}

beforeEach(() => {
  forgetLayoutPreset('vertical');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('a layout preset the user saved', () => {
  it('gives its places, styles and colours, and the project is made with it', async () => {
    const parts = await tallParts();
    const { project, notes } = await madeFrom(saved(parts), horizontal(PASSED));
    expect(notes).toEqual([]);
    expect(project.layoutPresetId).toBe(MINE.id);
    const wanted = looksByType(savedElementClips(parts.tracks!));
    const made = looksByType(elementClipsOf(project.timeline));
    expect(Object.keys(made).length).toBeGreaterThan(8);
    for (const [type, look] of Object.entries(made)) expect(look, type).toEqual(wanted[type]);
    const [results] = cardsOf(project.timeline, 'results');
    expect(results!.styleId).toBe('builtin:results.block-vertical');
    expect(accentOf(results!)).toBe(ACCENT);
  });

  it('leaves the skin, the look of the play, the thumbnail, the texts and the sound the project’s', async () => {
    const was = structuredClone(horizontal(PASSED));
    for (const play of playfieldClipsOf(was.timeline)) {
      play.look = { ...play.look, skinId: HERE.id, cursorSize: 1.4, hideHit300: false };
    }
    was.timeline.audio[0]!.volumeDb = -9;
    was.inOut = { in: 12_000, out: null };
    const { project } = await madeFrom(saved(await tallParts()), was);
    const [play] = playfieldClipsOf(project.timeline);
    expect(play!.look).toEqual(playfieldClipsOf(was.timeline)[0]!.look);
    expect(project.timeline.audio[0]!.volumeDb).toBe(-9);
    expect(project.inOut).toEqual({ in: 2000, out: null });
    expect(project.thumbnail).toEqual(was.thumbnail);
    expect(project.youtube).toEqual(was.youtube);
    expect(project.skipIntro).toBe(was.skipIntro);
  });

  it('shows the player as the horizontal project does, on another track too', async () => {
    const was = structuredClone(horizontal(PASSED, BUILTIN_LAYOUT_PRESETS[2]));
    const parts = await tallParts();
    const shown = elementClipsOf(was.timeline).find(({ type }) => type === 'playerInfo')!;
    shown.player = { name: 'Sample Name', country: 'TW' };
    const track = parts.tracks!.video.find(
      (entry) => 'clips' in entry && entry.clips.some(({ type }) => type === 'playerInfo'),
    )!;
    for (const id of [track.id, 'my-player']) {
      Object.assign(track, { id });
      const { project } = await madeFrom(saved(parts), was);
      const [player, ...more] = elementClipsOf(project.timeline).filter(
        ({ type }) => type === 'playerInfo',
      );
      expect(more).toEqual([]);
      expect(player!.player, id).toEqual({ name: 'Sample Name', country: 'TW' });
      expect(accentOf(player!)).toBe(ACCENT);
    }
  });

  it.each([
    ['the same clip', 'second-0'],
    ['another clip of its track', 'other'],
  ])('keeps the player of each of two elements of a type: %s', async (_, id) => {
    const was = structuredClone(horizontal(PASSED, BUILTIN_LAYOUT_PRESETS[2]));
    withSecond('playerInfo')(was.timeline);
    const names = ['Sample One', 'Sample Two'];
    for (const [at, clip] of playersOf(clipsOf(was.timeline)).entries()) {
      clip.player = { name: names[at]! };
    }
    const parts = await tallParts(PASSED, withSecond('playerInfo', id));
    const { project } = await madeFrom(saved(parts), was);
    expect(playersOf(clipsOf(project.timeline)).map(({ player }) => player?.name)).toEqual(names);
  });

  it('keeps the rows the user changed of each of two leaderboards, on another track too', async () => {
    const boardsOf = ({ timeline }: StudioProject) =>
      elementClipsOf(timeline).filter(({ type }) => type === 'leaderboard');
    const was = structuredClone(horizontal(PASSED, BUILTIN_LAYOUT_PRESETS[2]));
    withSecond('leaderboard')(was.timeline);
    const rows = ['s:1', 's:2'].map((id) => ({
      edits: { [id]: { shown: false } },
      added: [],
    }));
    for (const [at, clip] of boardsOf(was).entries()) clip.rows = rows[at]!;
    const two = await tallParts(PASSED, withSecond('leaderboard', 'other'));
    const both = (await madeFrom(saved(two), was)).project;
    expect(boardsOf(both).map((clip) => clip.rows)).toEqual(rows);
    const moved = await tallParts(PASSED, ({ video }) => {
      const track = video.find(({ clips }) =>
        clips.some((clip) => clip.kind === 'element' && clip.type === 'leaderboard'),
      );
      track!.id = 'my-board';
    });
    const one = (await madeFrom(saved(moved), was)).project;
    expect(boardsOf(one).map((clip) => clip.rows)).toEqual([rows[0]]);
  });

  it('opens on the play and ends with its results over it, darkened as it was saved', async () => {
    const parts = await tallParts();
    const { timeline } = (await madeFrom(saved(parts), horizontal(PASSED))).project;
    expectOpensOnPlay(timeline, PASSED.play.start);
    expectSpan(span(timeline, cardsOf(timeline, 'beatmapCard')[0]!), 0, 2000);
    const [results] = cardsOf(timeline, 'results');
    expect(results).toMatchObject({ duration: 5000, behind: { dim: 0.25, blur: 3 } });
    expect(timelineEnd(timeline)).toBeCloseTo(results!.start + 5000, 3);
    parts.scenes!.results[0]!.behind = { dim: 0, blur: 0 };
    const clear = (await madeFrom(saved(parts), horizontal(PASSED))).project;
    expect(cardsOf(clear.timeline, 'results')[0]!.behind).toBeUndefined();
    delete parts.scenes!.results[0]!.behind;
    const silent = (await madeFrom(saved(parts), horizontal(PASSED))).project;
    expect(cardsOf(silent.timeline, 'results')[0]!.behind).toEqual({ dim: 0, blur: 10 });
  });

  it('ends a failed play with the results after its failure effect', async () => {
    const { project } = await madeFrom(saved(await tallParts()), horizontal(FAILED), FAILED);
    expectOpensOnPlay(project.timeline, FAILED.play.start);
    const [results] = cardsOf(project.timeline, 'results');
    expect(results!.duration).toBe(5000);
    expect(timelineEnd(project.timeline)).toBeCloseTo(results!.start + 5000, 3);
  });

  it('gives the failure effect the colours of its results, else those of the horizontal project', async () => {
    const was = structuredClone(horizontal(FAILED));
    for (const clip of clipsOf(was.timeline)) {
      if ('theme' in clip) clip.theme = { ...clip.theme, accent: '#2468ac' } as never;
    }
    const { tracks, scenes } = await tallParts();
    const failureOf = async (parts: LayoutPresetParts) => {
      const { project } = await madeFrom(saved(parts), was, FAILED);
      return clipsOf(project.timeline).find((clip) => clip.kind === 'fail')!;
    };
    expect(accentOf(await failureOf({ tracks: tracks!, scenes: scenes! }))).toBe(ACCENT);
    expect(accentOf(await failureOf({ tracks: tracks! }))).toBe('#2468ac');
  });

  it('puts the whole picture in the middle again when it was saved from one', async () => {
    const { small, parts } = await shrunkParts();
    expect(parts.tracks!.horizontalPicture).toBe(true);
    const { project } = await madeFrom(saved(parts), horizontal(PASSED));
    expect(project.timeline.video[0]!.name).toBe('Blurred background');
    const [play] = playfieldClipsOf(project.timeline);
    expect(play!.transform.rect).toEqual(playfieldClipsOf(small.timeline)[0]!.transform.rect);
  });

  it('opens on the play and ends with its results when a track of it is locked', async () => {
    const own = withText(
      () => 0,
      (end) => end,
      true,
    );
    const noPp = BUILTIN_LAYOUT_PRESETS.find(({ name }) => name === 'No HUD');
    for (const [change, was] of [
      [own, horizontal(PASSED)],
      [lockTrackOf('pp'), horizontal(PASSED, noPp)],
    ] as const) {
      const { project } = await madeFrom(saved(await tallParts(PASSED, change)), was);
      expectOpensOnPlay(project.timeline, PASSED.play.start);
      const [results] = cardsOf(project.timeline, 'results');
      expect(results!.duration).toBe(5000);
      expect(timelineEnd(project.timeline)).toBeCloseTo(results!.start + 5000, 3);
    }
  });

  it('opens on the play when it was saved with the whole picture in the middle', async () => {
    const { parts } = await shrunkParts();
    const { timeline } = (await madeFrom(saved(parts), horizontal(PASSED))).project;
    expectOpensOnPlay(timeline, PASSED.play.start);
    const end = timelineEnd(timeline);
    expect(cardsOf(timeline, 'results')[0]!.duration).toBe(5000);
    const [backdrop] = timeline.video[0]!.clips;
    expectSpan(span(timeline, backdrop!), 0, end);
  });

  it('keeps a text over a card as long as the card', async () => {
    const over = withText(
      () => 0,
      () => 2000,
    );
    const first = await madeFrom(saved(await tallParts(PASSED, over)), horizontal(PASSED));
    expect(first.notes).toEqual([]);
    expect(textOf(first.project).disabled).toBe(false);
    expectSpan(span(first.project.timeline, textOf(first.project)), 0, 2000);
    for (const startOf of [() => 5000, (end: number) => end - 5000]) {
      const change = withText(startOf, (end) => end);
      const { project } = await madeFrom(
        saved(await tallParts(PASSED, change)),
        horizontal(PASSED),
      );
      const end = timelineEnd(project.timeline);
      expectSpan(span(project.timeline, textOf(project)), startOf(end), end);
    }
  });

  it.each([
    ['passed', PASSED],
    ['failed', FAILED],
  ] as const)('gives a %s play the times that applying it afterwards gives', async (_, facts) => {
    const whole = [() => 0, (end: number) => end] as const;
    const looks = [
      await tallParts(),
      await tallParts(PASSED, withText(...whole)),
      await tallParts(PASSED, withText(...whole, true)),
      await tallParts(
        PASSED,
        withText(whole[0], () => 2000),
      ),
      await tallParts(
        PASSED,
        withText(() => 5000, whole[1]),
      ),
      await tallParts(
        PASSED,
        withText((end) => end - 5000, whole[1]),
      ),
      await tallParts(PASSED, lockTrackOf('pp')),
      (await shrunkParts()).parts,
    ];
    for (const from of [undefined, BUILTIN_LAYOUT_PRESETS.find(({ name }) => name === 'No HUD')]) {
      const was = horizontal(facts, from);
      for (const { tracks, scenes } of looks) {
        const preset = saved({ tracks: tracks!, scenes: scenes! });
        const { project } = await madeFrom(preset, was, facts);
        const after = withPreset(preset, await vertical(was, facts), applying(facts)).project;
        expect(timesOf(project.timeline)).toEqual(timesOf(after.timeline));
        expect(project.inOut).toEqual(after.inOut);
      }
    }
  });

  it('is the look of the 16:9 project where it has no part of its own', async () => {
    const { tracks, scenes } = await tallParts();
    const arc = await vertical(horizontal(PASSED), PASSED);
    const cards = await madeFrom(saved({ scenes: scenes! }), horizontal(PASSED));
    expect(looksByType(elementClipsOf(cards.project.timeline))).toEqual(
      looksByType(elementClipsOf(arc.timeline)),
    );
    expect(accentOf(cardsOf(cards.project.timeline, 'results')[0]!)).toBe(ACCENT);
    const elements = (await madeFrom(saved({ tracks: tracks! }), horizontal(PASSED))).project
      .timeline;
    expect(elementClipsOf(elements).every((clip) => accentOf(clip) === ACCENT)).toBe(true);
    expect(cardsOf(elements, 'results')).toEqual(cardsOf(arc.timeline, 'results'));
  });
});

describe('the skins of a layout preset the user saved', () => {
  const accuracyOf = (project: StudioProject) =>
    elementClipsOf(project.timeline).find(({ type }) => type === 'accuracy')!;
  const inHere = (): StudioProject => {
    const was = structuredClone(horizontal(PASSED));
    for (const play of playfieldClipsOf(was.timeline)) {
      play.look = { ...play.look, skinId: HERE.id, ignoreBeatmapSkin: false };
    }
    return was;
  };

  it('are the play’s for the elements in the skin it was saved with, in the library or not', async () => {
    for (const name of [OTHER.name, OTHER.name.toUpperCase(), LOST]) {
      const parts = withSkinnedAccuracy(await tallParts(), name);
      parts.skin!.name = name === LOST ? LOST : OTHER.name;
      const { project, notes } = await madeFrom(saved(parts), inHere());
      expect(accuracyOf(project), name).toMatchObject({
        skinId: HERE.id,
        ignoreBeatmapSkin: false,
      });
      expect(notes).toEqual([]);
    }
  });

  it('stay for an element in a skin of its own', async () => {
    const parts = withSkinnedAccuracy(await tallParts(), OTHER.name);
    parts.skin!.name = HERE.name;
    const { project } = await madeFrom(saved(parts), inHere());
    expect(accuracyOf(project)).toMatchObject({ skinId: OTHER.id, ignoreBeatmapSkin: true });
  });

  it('are told, when they are not here, as applying it in the studio tells it', async () => {
    const parts = withSkinnedAccuracy(await tallParts(), LOST);
    parts.scenes!.results[0]!.skinName = LOST;
    const { project, notes } = await madeFrom(saved(parts), inHere());
    expect(notes).toEqual([missingSkinNotice(LOST), missingElementSkinNotice(LOST, HERE.name)]);
    expect(accuracyOf(project).skinId).toBe(HERE.id);
    const applied: string[] = [];
    withPreset(
      saved({ tracks: parts.tracks!, scenes: parts.scenes! }),
      project,
      applying(PASSED, (note) => void applied.push(note)),
    );
    expect(notes).toEqual(applied);
  });
});

describe('what the studio offers', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['away', 'imported:unlisted', 0],
    ['gone', DEFAULT_SKIN_ID, 1],
  ])('is the layout preset chosen, with its skin that is %s', async (state, skinId, told) => {
    const parts = withSkinnedAccuracy(await tallParts(), 'Unlisted');
    const asked: unknown[] = [];
    const answers: Record<string, unknown> = {
      'library.listSkins': [HERE],
      'library.unlistedSkins': [{ id: 'imported:unlisted', name: 'Unlisted', state }],
      'layoutPresets.get': { layoutPreset: saved(parts) },
    };
    vi.stubGlobal('window', {
      ord: {
        invoke: async (channel: string, request: unknown) => {
          asked.push([channel, request]);
          return { ok: true, value: answers[channel] };
        },
      },
    });
    rememberLayoutPreset({ id: 'layoutPreset:3', name: 'Wide sample' });
    rememberLayoutPreset(MINE, 'vertical');
    const source = {
      fitter: applying(PASSED).fitter,
      prefs: () => DEFAULT_PREFS,
      context: () => editContext(PASSED),
    };
    const { starts: offered } = await studioStarts(source, null);
    const was = horizontal(PASSED);
    await offered[0]!.prepare(was);
    const { project, notes } = offered[0]!.make(was)!;
    expect(asked).toContainEqual(['layoutPresets.get', { id: '7' }]);
    expect(notes.filter((note) => note.includes('“Unlisted”'))).toHaveLength(told);
    const accuracy = elementClipsOf(project.timeline).find(({ type }) => type === 'accuracy');
    expect(accuracy!.skinId).toBe(skinId);
    forgetLayoutPreset();
  });
});

describe('the colours of the texts of the horizontal project', () => {
  const PICKED = { ...withBuiltinTheme('riso'), accent: '#0fc0de' } as ComponentTheme;
  const withTexts = (): StudioProject => {
    const was = structuredClone(horizontal(PASSED));
    const texts = [
      { ...element('plain', 'text', 12_000, 2000), theme: withBuiltinTheme('riso') },
      { ...element('picked', 'text', 15_000, 2000), theme: PICKED },
    ];
    was.timeline.video.push(videoTrack('own', texts));
    return was;
  };
  const themesOf = ({ timeline }: StudioProject) =>
    ['plain', 'picked'].map((id) => elementClipsOf(timeline).find((clip) => clip.id === id)!.theme);

  it('are those of the project in a built-in look, but for a text whose colours were picked', async () => {
    const was = withTexts();
    const theme = newClipTheme(was.timeline, editContext(PASSED).fallbackTheme);
    expect(theme).not.toEqual(withBuiltinTheme('riso'));
    expect(themesOf(await vertical(was, PASSED))).toEqual([theme, PICKED]);
    const { id, name } = BUILTIN_LAYOUT_PRESETS.find((each) => each.name === 'Block Vertical')!;
    const [start] = (await starts({ id, name }, async () => null)).starts;
    await start!.prepare(was);
    expect(themesOf(start!.make(was)!.project)).toEqual([theme, PICKED]);
  });

  it('are those of the user’s look that has such a track, but for a text whose colours were picked', async () => {
    const theme = { ...withBuiltinTheme('block'), accent: ACCENT };
    const parts = await tallParts(PASSED, ({ video }) => {
      video.push(videoTrack('own', [{ ...element('mine', 'text', 0, 2000), theme }]));
    });
    const { project } = await madeFrom(saved(parts), withTexts());
    expect(themesOf(project)).toEqual([theme, PICKED]);
  });

  it('are the user’s look’s for the texts and elements that the app put there', async () => {
    const was = structuredClone(horizontal(PASSED, BUILTIN_LAYOUT_PRESETS[2]));
    for (const clip of elementClipsOf(was.timeline)) clip.theme = PICKED;
    const { parts } = await shrunkParts(BUILTIN_LAYOUT_PRESETS[2]);
    const clips = savedElementClips(parts.tracks!);
    expect(clips.some(({ type }) => type === 'text')).toBe(true);
    for (const clip of clips) clip.theme = { ...clip.theme, accent: ACCENT };
    const { project } = await madeFrom(saved(parts), was);
    const made = elementClipsOf(project.timeline);
    expect(made.some(({ type }) => type === 'text')).toBe(true);
    for (const clip of made) expect(accentOf(clip), clip.id).toBe(ACCENT);
  });
});

describe('no layout preset chosen', () => {
  it('shows the player the user set, also when the element was on a track of another name', async () => {
    const was = structuredClone(horizontal(PASSED, BUILTIN_LAYOUT_PRESETS[2]));
    const track = was.timeline.video.find(({ clips }) => playersOf(clips).length > 0)!;
    track.id = 'my-player';
    playersOf(track.clips)[0]!.player = { name: 'Sample Name', country: 'TW' };
    const made = playersOf(clipsOf((await vertical(was, PASSED)).timeline));
    expect(made.map(({ player }) => player)).toEqual([{ name: 'Sample Name', country: 'TW' }]);
  });
});

describe('an element cut in two', () => {
  it('shows in each part the player it had there', async () => {
    const whole = horizontal(PASSED, BUILTIN_LAYOUT_PRESETS[2]);
    const [first] = playersOf(clipsOf(whole.timeline));
    const cut: TimelineEdit = { op: 'split', clips: [first!.id], at: 20_000, alone: true };
    const was = structuredClone(edited(whole, PASSED, cut));
    const parts = playersOf(clipsOf(was.timeline)).sort((a, b) => a.start - b.start);
    const names = ['Sample One', 'Sample Two'];
    for (const [at, clip] of parts.entries()) clip.player = { name: names[at]! };
    const look = saved(await tallParts());
    for (const { project } of [
      { project: await vertical(was, PASSED) },
      await madeFrom(look, was),
    ]) {
      const made = playersOf(clipsOf(project.timeline)).sort((a, b) => a.start - b.start);
      expect(made.map(({ player }) => player?.name)).toEqual(names);
    }
  });
});

describe('a built-in layout preset', () => {
  const VERTICAL = BUILTIN_LAYOUT_PRESETS.filter(({ shape }) => shape === 'vertical');

  it.each(VERTICAL.map(({ id, name }) => [name, id]))(
    'gives what a project in the look of %s gets',
    async (name, id) => {
      const was = horizontal(PASSED);
      const { starts: offered, notice } = await starts({ id, name }, async () => null, {
        layoutPresetId: 'builtin:riso',
      });
      expect(notice).toBeNull();
      expect(offered.map((start) => start.name)).toEqual([name, 'Shrink this layout']);
      await offered[0]!.prepare(was);
      // What is remembered is of the layout preset chosen, which the other way does not have.
      const { madeChanges: _, ...project } = offered[0]!.make(was)!.project;
      expect(project).toEqual({ ...(await vertical(was, PASSED, name)), layoutPresetId: id });
    },
  );
});

describe('the layout preset chosen, when it cannot be used', () => {
  const vanished = async () => null;
  const tall = { tracks: BUILTIN_LAYOUT_PRESETS[0]!.parts.tracks };

  it.each<[string, SelectedLayoutPreset, () => Promise<LayoutPreset | null>, string]>([
    ['was deleted', MINE, vanished, 'is not available (deleted or unreadable); '],
    [
      'cannot be read',
      MINE,
      () => Promise.reject(new Error('disk')),
      'could not be read, so the look of the 16:9 project is offered instead. ',
    ],
    [
      'is horizontal now',
      MINE,
      async () => saved(tall, 'horizontal'),
      'is for horizontal (16:9) videos; the look of the 16:9 project is offered instead',
    ],
    [
      'is one this version has not got',
      { id: 'builtin:vanished', name: 'Tall sample' },
      vanished,
      'is not available',
    ],
    [
      'is a horizontal built-in one',
      { id: 'builtin:arc', name: 'Tall sample' },
      vanished,
      'is for horizontal (16:9) videos; ',
    ],
  ])(
    'and %s, leaves the starts as with none chosen, and says so',
    async (_, chosen, read, said) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      rememberLayoutPreset(chosen, 'vertical');
      const on = { layoutPresetId: 'builtin:block' };
      const asked = await starts(chosen, read, on);
      expect(asked.notice).toContain(`The layout preset ‘Tall sample’ ${said}`);
      const usual = await starts(null, vanished, on);
      expect(usual.notice).toBeNull();
      expect(asked.starts.map(({ name }) => name)).toEqual([
        'Block Vertical',
        'Shrink this layout',
      ]);
      const was = horizontal(PASSED);
      for (const [at, start] of asked.starts.entries()) {
        await start.prepare(was);
        await usual.starts[at]!.prepare(was);
        expect(start.make(was)).toEqual(usual.starts[at]!.make(was));
      }
      expect(selectedLayoutPreset('vertical')).toEqual(chosen);
    },
  );

  it('changes nothing of shrinking, whatever is chosen', async () => {
    const was = horizontal(PASSED);
    const parts = await tallParts();
    const [, own] = (await starts(MINE, async () => saved(parts))).starts;
    const [, usual] = (await starts(null, vanished)).starts;
    await own!.prepare(was);
    await usual!.prepare(was);
    expect(own!.make(was)).toEqual(usual!.make(was));
  });
});
