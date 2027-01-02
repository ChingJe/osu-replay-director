// A vertical version just made is not "Modified", whichever way it was made and however the
// horizontal project had been changed; what the user changes afterwards is, and only that.
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_LAYOUT_PRESETS,
  builtinLayoutPresetById,
  builtinSceneLooks,
  layoutPresetOfShape,
} from '@ord/core';
import type { LayoutPreset } from '@ord/core';
import { elementClipsOf, stepOfClip } from '@ord/core/edit';
import {
  currentParts,
  followingSaved,
  newLayoutPreset,
} from '../src/layout-presets/layout-preset-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { Prefs } from '../src/prefs/prefs.ts';
import { openProject } from '../src/project/project.ts';
import { projectOf } from '../src/project/project-of.ts';
import type { StudioProject } from '../src/project/project.ts';
import { StudioState } from '../src/project/studio-state.ts';
import { LayoutsApply } from '../src/studio/layout-presets/layouts-apply.ts';
import { LayoutsLook } from '../src/studio/layout-presets/layouts-look.ts';
import { askedStart } from '../src/studio/versions/vertical-start.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';
import { PLAYER_DIM, editContext, withElement } from './project-fixtures.ts';
import { PASSED, cardsOf, horizontal } from './vertical-opening-fixtures.ts';

const SCENES = builtinSceneLooks();
const OWN = '#13579b';
const SAVED = 'layoutPreset:7';

const WIDE = BUILTIN_LAYOUT_PRESETS.filter(
  ({ id }) => builtinLayoutPresetById(`${id}-vertical`) !== undefined,
);

/** A horizontal project of `preset` with a thumbnail and theme colours of its own. */
function ownProject(preset = WIDE[0]!): StudioProject {
  const project = structuredClone(horizontal(PASSED, preset));
  project.layoutPresetId = preset.id;
  project.thumbnail.theme = { ...project.thumbnail.theme, accent: OWN } as never;
  for (const clip of elementClipsOf(project.timeline)) {
    clip.theme = { ...clip.theme, accent: OWN } as never;
  }
  for (const card of cardsOf(project.timeline, 'results')) {
    card.theme = { ...card.theme, accent: OWN } as never;
  }
  return project;
}

/** A vertical layout preset of the user's: another built-in look with things moved and recoloured. */
async function savedPreset(): Promise<LayoutPreset> {
  const { project } = await made(ownProject(WIDE[1]!), null);
  const changed = structuredClone(project);
  for (const clip of elementClipsOf(changed.timeline)) {
    clip.transform.position.value = [clip.transform.position.value[0] + 11, -7];
  }
  const parts = currentParts({
    project: changed,
    prefs: DEFAULT_PREFS,
    rules: { base: LONG_INTRO_RULES, failed: false },
    frameMs: 1000 / 60,
    skinName: null,
    skinNameOf: () => null,
  });
  return layoutPresetOfShape(newLayoutPreset('Tall sample', parts, '1.0.0', null), 'vertical');
}

/** The version made of `was`, with `selected` as the look of new projects. */
async function made(
  was: StudioProject,
  selected: string | null,
  preset: LayoutPreset | null = null,
  prefs: Prefs = DEFAULT_PREFS,
) {
  const source = {
    listSkins: async () => [],
    prefs: () => prefs,
    context: () => editContext(PASSED),
  };
  const chosen = selected === null ? null : { id: selected, name: 'Chosen' };
  const { start } = await askedStart(source, was.layoutPresetId, chosen, async () => preset);
  await start.prepare();
  return start.make(was)!;
}

function lookOf(
  state: StudioState,
  preset: LayoutPreset | null,
  prefs: Prefs = DEFAULT_PREFS,
): LayoutsLook {
  const entry = preset && { id: '7', layoutPreset: preset };
  return new LayoutsLook({
    state,
    layoutPresets: {
      loaded: true,
      find: (id: string | null) => (id === SAVED ? entry : null),
    } as never,
    prefs: () => prefs,
    skins: () => [],
  });
}

/** What the Layouts tab says of `project`, against the layout preset it records. */
function changesOf(
  project: StudioProject,
  preset: LayoutPreset | null = null,
  prefs: Prefs = DEFAULT_PREFS,
) {
  const state = new StudioState(project, () => editContext(PASSED));
  const look = lookOf(state, preset, prefs);
  return (
    look.applied()?.changes ??
    look.changesOf(builtinLayoutPresetById(state.project.layoutPresetId)!)
  );
}

const told = (changes: readonly { label: string; to: string }[]): string[] =>
  changes.map(({ label, to }) => `${label}: ${to}`);

/** `project` with the first element of a track of its own moved by `by` px. */
function moved(project: StudioProject, by: number, type = 'combo'): StudioProject {
  const changed = structuredClone(project);
  const clip = elementClipsOf(changed.timeline).find((each) => each.type === type)!;
  const [x, y] = clip.transform.position.value;
  clip.transform.position.value = [x + by, y];
  return changed;
}

type Video = StudioProject['timeline']['video'];

/** `project` with a track of the user's on top: a second combo counter. */
function withOwnTrack(project: StudioProject): StudioProject {
  const changed = structuredClone(project);
  const added = withElement(changed.timeline, 'text');
  const own = added.timeline.video.find(({ clips }) => clips.some(({ id }) => id === added.id))!;
  Object.assign(own, { id: 'own', name: 'Mine' });
  own.clips[0]!.id = 'own-0';
  changed.timeline = added.timeline;
  return changed;
}

/** `project` with its video tracks as `change` gives them. */
function retracked(project: StudioProject, change: (tracks: Video) => Video): StudioProject {
  const changed = structuredClone(project);
  changed.timeline.video = change(changed.timeline.video);
  return changed;
}

/** The track `id` moved to place `to` of the video tracks. */
const movedTo = (id: string, to: number) => (tracks: Video) => {
  const rest = tracks.filter((track) => track.id !== id);
  return [...rest.slice(0, to), tracks.find((track) => track.id === id)!, ...rest.slice(to)];
};

const reopened = (project: unknown): StudioProject =>
  projectOf(
    openProject(SCENES, JSON.parse(JSON.stringify(project))),
    LONG_INTRO_RULES,
    PASSED,
    PLAYER_DIM,
  ).project;

describe.each(WIDE.map((preset) => [preset.name, preset] as const))(
  'a vertical version of a horizontal %s project with a look of its own',
  (_, preset) => {
    const vertical = `${preset.id}-vertical`;
    it.each([
      ['in the look of the project', null],
      ['in the built-in vertical layout preset chosen', vertical],
    ] as const)('lists no change %s', async (_way, selected) => {
      const { project } = await made(ownProject(preset), selected);
      expect(told(await changesOf(project))).toEqual([]);
    });

    it('lists no change in a layout preset the user saved', async () => {
      const saved = await savedPreset();
      const { project } = await made(ownProject(preset), SAVED, saved);
      expect(project.layoutPresetId).toBe(SAVED);
      expect(told(await changesOf(project, saved))).toEqual([]);
    });
  },
);

describe('what is changed after a vertical version is made', () => {
  const make = async () => (await made(ownProject(), null)).project;

  it('lists one track for one element moved, and nothing once it is moved back', async () => {
    const project = await make();
    const there = moved(project, 40);
    expect(told(await changesOf(there))).toEqual(['Elements & tracks: 1 track changed']);
    expect(told(await changesOf(moved(there, -40)))).toEqual([]);
  });

  it('lists nothing for what is changed back to the layout preset’s', async () => {
    const project = await make();
    expect(project.madeChanges).toHaveProperty(['thumb:theme']);
    const preset = builtinLayoutPresetById(project.layoutPresetId)!;
    const back = structuredClone(project);
    back.thumbnail.theme = structuredClone(preset.parts.thumb!.theme);
    expect(told(await changesOf(back))).toEqual([]);
  });

  it('lists a thumbnail colour changed once more', async () => {
    const project = structuredClone(await make());
    project.thumbnail.theme = { ...project.thumbnail.theme, accent: '#aa0000' } as never;
    expect(told(await changesOf(project))).toEqual(['Thumbnail theme: changed']);
  });

  it('lists a track of the user’s moved or changed, and not once it is back or gone', async () => {
    const { project } = await made(withOwnTrack(ownProject()), null);
    expect(told(await changesOf(project))).toEqual([]);
    const top = project.timeline.video.length - 1;
    const down = retracked(project, movedTo('own', 0));
    expect(told(await changesOf(down))).toEqual(['Elements & tracks: order changed']);
    expect(told(await changesOf(retracked(down, movedTo('own', top))))).toEqual([]);
    const shorter = structuredClone(project);
    elementClipsOf(shorter.timeline).find(({ id }) => id === 'own-0')!.duration -= 2000;
    expect(told(await changesOf(shorter))).toEqual(['Elements & tracks: 1 added']);
    const gone = retracked(project, (tracks) => tracks.filter(({ id }) => id !== 'own'));
    expect(told(await changesOf(gone))).toEqual([]);
  });

  it('lists an option of the thumbnail changed under a style the preset does not have', async () => {
    const [arc, visor] = ['builtin:arc', 'builtin:visor-vertical'];
    const was = ownProject(builtinLayoutPresetById(arc)!);
    const { project } = await made(was, visor);
    expect(project.madeChanges).toHaveProperty(['thumb:style']);
    const changed = structuredClone(project);
    const options = changed.thumbnail.options as { modsHd?: boolean };
    options.modsHd = !options.modsHd;
    expect(told(await changesOf(changed))).toEqual(['Thumbnail style options: changed']);
  });

  it('gives a card made before there was a replay one in step, in a saved preset too', async () => {
    const was = ownProject();
    for (const card of cardsOf(was.timeline, 'results')) delete card.replay;
    const { project } = await made(was, SAVED, await savedPreset());
    const [card] = cardsOf(project.timeline, 'results');
    expect(card!.replay).toEqual({ inPoint: stepOfClip(project.timeline, card!) });
  });

  it('leaves the other version as it was', async () => {
    const [one, other] = [await make(), await make()];
    const before = JSON.stringify(other);
    expect(told(await changesOf(moved(one, 40)))).toHaveLength(1);
    expect(JSON.stringify(other)).toBe(before);
    expect(told(await changesOf(other))).toEqual([]);
  });

  it('is told the same after the file is saved and read again, copied or not', async () => {
    const project = reopened(await make());
    expect(told(await changesOf(project))).toEqual([]);
    expect(told(await changesOf(reopened(moved(project, 40))))).toHaveLength(1);
  });

  it('keeps what was remembered through an edit and its undo', async () => {
    const project = await make();
    const state = new StudioState(project, () => editContext(PASSED));
    state.commit({ timeline: moved(project, 40).timeline }, 'Move');
    state.undo();
    expect(state.project.madeChanges).toEqual(project.madeChanges);
  });

  it.each([
    ['a text', 'x'],
    ['a list', ['x']],
    ['a number in it', { 'tracks:order': 4 }],
    ['nothing in it', {}],
  ])('reads a project whose record is %s, and lists as without one', async (_what, damaged) => {
    const project = await make();
    const read = reopened({ ...project, madeChanges: damaged });
    expect(read.timeline).toEqual(project.timeline);
    expect(read.madeChanges ?? null).toBeNull();
    expect(await changesOf(read)).not.toEqual([]);
  });

  it('is forgotten when the look is saved as a layout preset', async () => {
    const project = await make();
    const change = followingSaved(project, {}, SAVED);
    expect(change).toEqual({ layoutPresetId: SAVED, madeChanges: null });
  });
});

/** `project` with `preset` applied to it whole, from the Layouts tab. */
function applied(
  project: StudioProject,
  preset: Parameters<LayoutsApply['put']>[0],
  id: string | null,
): StudioState {
  const state = new StudioState(project, () => editContext(PASSED));
  const apply = new LayoutsApply({
    state,
    prefs: () => DEFAULT_PREFS,
    applyPrefs: () => {},
    toast: () => {},
    skins: () => [],
  });
  expect(apply.put(preset, id, 'Apply')).not.toBeNull();
  return state;
}

describe('a layout preset applied whole to a vertical version', () => {
  const tall = (preset: (typeof WIDE)[number]) => builtinLayoutPresetById(`${preset.id}-vertical`)!;

  it.each(WIDE.map((preset, n) => [preset.name, preset, n] as const))(
    'leaves nothing listed of a %s version, with its own layout or another',
    async (_, preset, n) => {
      const { project } = await made(ownProject(preset), null);
      for (const next of [tall(preset), tall(WIDE[(n + 1) % WIDE.length]!)]) {
        const { project: now } = applied(project, next, next.id);
        expect(told(await changesOf(now))).toEqual([]);
        expect(told(await changesOf(moved(now, 40)))).toEqual([
          'Elements & tracks: 1 track changed',
        ]);
      }
    },
  );

  it('leaves nothing listed with a layout preset of the user’s', async () => {
    const saved = await savedPreset();
    const { project } = await made(ownProject(), null);
    const { project: now } = applied(project, saved, SAVED);
    expect(told(await changesOf(now, saved))).toEqual([]);
  });

  it('leaves nothing listed once the record is gone, as after Save as…', async () => {
    const { project } = await made(ownProject(), null);
    const saved = { ...project, madeChanges: null };
    const { project: now } = applied(saved, tall(WIDE[1]!), tall(WIDE[1]!).id);
    expect(told(await changesOf(now))).toEqual([]);
  });

  it('gets the record it had back with an undo', async () => {
    const { project } = await made(ownProject(), null);
    const state = applied(project, tall(WIDE[1]!), tall(WIDE[1]!).id);
    expect(state.project.madeChanges).not.toEqual(project.madeChanges);
    state.undo();
    expect(state.project.madeChanges).toEqual(project.madeChanges);
  });

  it('still lists a card’s length the user changed, after Revert', async () => {
    const saved = await savedPreset();
    const { project } = await made(ownProject(), SAVED, saved);
    const changed = structuredClone(project);
    cardsOf(changed.timeline, 'results')[0]!.duration -= 2000;
    expect(told(await changesOf(changed, saved))).toEqual(['Results: 3 s']);
    const { project: now } = applied(changed, saved, SAVED);
    expect(told(await changesOf(now, saved))).toEqual(['Results: 3 s']);
  });

  it('keeps the record of the parts that are not applied', async () => {
    const { project } = await made(ownProject(), null);
    const preset = tall(WIDE[0]!);
    const thumbOnly = { ...preset, parts: { thumb: preset.parts.thumb! } };
    const { project: now } = applied(project, thumbOnly, null);
    expect(told(await changesOf(now))).toEqual([]);
    // The record of the thumbnail went with it: its own colour again is a change now.
    const own = structuredClone(now);
    own.thumbnail.theme = structuredClone(project.thumbnail.theme);
    expect(told(await changesOf(own))).toEqual(['Thumbnail theme: changed']);
  });

  it('records nothing on a project that has no record', () => {
    const { project } = applied(ownProject(), WIDE[1]!, WIDE[1]!.id);
    expect(project.madeChanges ?? null).toBeNull();
  });
});

/** The settings at the making: another cursor, encoder and motion blur than the preset has. */
const OTHER_PREFS: Prefs = {
  ...DEFAULT_PREFS,
  auto: { ...DEFAULT_PREFS.auto, cursor: { ...DEFAULT_PREFS.auto.cursor, style: 'dancer' } },
  export: {
    ...DEFAULT_PREFS.export,
    video: {
      ...DEFAULT_PREFS.export.video,
      encoder: { kind: 'ffmpeg', encoder: 'libx264' } as never,
      motionBlur: { enabled: true, frames: 4, shutter: 1 },
    },
  },
};

type Change = (project: StudioProject, prefs: Prefs) => void;
const video = (prefs: Prefs) =>
  prefs.export.video as unknown as { fps: number; encoder: object; motionBlur: object };

/** One change of each kind of thing a layout preset holds. */
const CHANGES: readonly (readonly [string, Change])[] = [
  [
    'an element’s place',
    ({ timeline }) => elementClipsOf(timeline)[0]!.transform.position.value.fill(3),
  ],
  [
    'an element’s theme',
    ({ timeline }) => void Object.assign(elementClipsOf(timeline)[0]!.theme, { accent: '#010203' }),
  ],
  [
    'a card’s theme',
    ({ timeline }) =>
      void Object.assign(cardsOf(timeline, 'results')[0]!.theme, { accent: '#010203' }),
  ],
  [
    'the thumbnail’s theme',
    ({ thumbnail }) => void Object.assign(thumbnail.theme, { accent: '#010203' }),
  ],
  [
    'the YouTube title',
    ({ youtube }) => {
      youtube.title += '!';
    },
  ],
  ['the cursor’s style', (_, { auto }) => void Object.assign(auto.cursor, { style: 'lazer' })],
  [
    'an option of the cursor',
    (_, { auto }) => void Object.assign(auto.cursor, { seed: auto.cursor.seed + 1 }),
  ],
  [
    'the frame rate',
    (_, prefs) => {
      video(prefs).fps = 30;
    },
  ],
  [
    'an option of the encoder',
    (_, prefs) => void Object.assign(video(prefs).encoder, { speed: 'slow' }),
  ],
  [
    'the motion blur shutter',
    (_, prefs) => void Object.assign(video(prefs).motionBlur, { shutter: 0.5 }),
  ],
  [
    'the file name',
    (_, prefs) => {
      Object.assign(prefs.export.output, {
        fileNameTemplate: `${prefs.export.output.fileNameTemplate}!`,
      });
    },
  ],
];

describe('any one thing changed after a version is made in a saved preset', () => {
  const start = (async () => {
    const preset = await savedPreset();
    const { project } = await made(ownProject(), SAVED, preset, OTHER_PREFS);
    return { preset, project };
  })();

  it('is not listed before it is changed', async () => {
    const { preset, project } = await start;
    expect(told(await changesOf(project, preset, OTHER_PREFS))).toEqual([]);
  });

  it.each(CHANGES)('is listed: %s', async (_, change) => {
    const { preset, project } = await start;
    const [changed, prefs] = [structuredClone(project), structuredClone(OTHER_PREFS)];
    change(changed, prefs);
    expect(told(await changesOf(changed, preset, prefs))).toHaveLength(1);
  });
});
