/**
 * Makes the sample project and layout preset of project format 2 (see
 * `packages/core/test/fixtures/format-2/README.md`) with the code that saves them: the studio's
 * edits of a time line, the layout preset made from a project's look, and a new project started
 * from that layout preset. Every name, number and id is made up.
 *
 * This only makes the data; `scripts/make-format-sample.mjs` writes it through the stores of the
 * main process, which is what makes the files. Nothing here may depend on the clock, a random
 * number or the machine: making the sample twice gives the same bytes.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DEFAULT_TIMELINE_RULES } from '@ord/core/edit';
import type { EditTimeline, PlayFacts } from '@ord/core/edit';
import { builtinSceneLooks, newThumbnailDesign, withThumbnailSkin } from '@ord/core';
import type { LayoutPreset, ProjectMeta, SkinInfo } from '@ord/core';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { currentParts, newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { startNewProject } from '../src/layout-presets/project-start.ts';
import { openProject, projectOf } from '../src/project/project.ts';
import type { StudioProject } from '../src/project/project.ts';
import { FACTS, PLAYER_DIM, loadProject, newState } from './project-fixtures.ts';
import type { StudioState } from '../src/project/studio-state.ts';

/**
 * The version of the application, where the application gets it: the version of the package
 * (the main process reads it from there). It is only shown with a layout preset.
 */
export const SAMPLE_APP_VERSION = (
  JSON.parse(
    readFileSync(fileURLToPath(new URL('../../../package.json', import.meta.url)), 'utf-8'),
  ) as {
    version: string;
  }
).version;

/** The id of the sample project's file (12 characters of 0-9a-z). */
export const SAMPLE_PROJECT_ID = 'formatsample';

/** The id of the sample layout preset's file. */
const SAMPLE_LAYOUT_PRESET_ID = 'format-sample-layout';

/** The play the sample is made for: a failed play, 1 s before its first object to 9 s, failing at 6 s. */
export const SAMPLE_FACTS: PlayFacts = {
  ...FACTS,
  play: { ...FACTS.play, failTime: 6000 },
};

/** The skins of the library the sample is made in: its clips name them by id, the preset by name. */
export const SAMPLE_SKINS: SkinInfo[] = [
  { id: 'builtin:clean', name: 'Clean', author: '', builtin: true },
  { id: 'imported:Sample Skin', name: 'Sample Skin', author: 'Nobody', builtin: false },
  {
    id: 'imported:Second Sample Skin',
    name: 'Second Sample Skin',
    author: 'Nobody',
    builtin: false,
  },
];

export const FRAME_MS = 1000 / 60;
/** When the sample was made, ms since 1970 (fixed, so that making it again gives the same file). */
const MADE_AT = Date.UTC(2026, 11, 1, 12, 0, 0);

/** What the sample is: the project with its file's id and facts, and the layout preset. */
export interface FormatSample {
  readonly projectId: string;
  readonly meta: ProjectMeta;
  readonly project: StudioProject;
  readonly layoutPresetId: string;
  readonly layoutPreset: LayoutPreset;
}

export function must(outcome: { ok: boolean; reason?: string }, what: string): void {
  if (!outcome.ok) throw new Error(`${what}: ${outcome.reason ?? 'refused'}`);
}

/** The id of the one clip of `type` (an element) or `kind` (a card) on the time line. */
export function clipOf(timeline: EditTimeline, key: string): string {
  const found = timeline.video
    .flatMap((track) => track.clips)
    .filter(
      (clip) =>
        (clip.kind === 'element' && clip.type === key) ||
        (clip.kind === 'scene' && clip.scene === key),
    );
  if (found.length !== 1) throw new Error(`${found.length} clips of ${key}`);
  return found[0]!.id;
}

/** The edits that give clips the newer fields: options, a theme, a transform, skins, stems. */
function editedClips(state: StudioState, skin: string, cardSkin: string): void {
  const edit = (op: Parameters<StudioState['edit']>[0], what: string): void =>
    must(state.edit(op), what);
  const id = (key: string): string => clipOf(state.timeline, key);

  // An Arc leaderboard: its options (the gap before the mods among them), the skin of its mod
  // icons, and rows typed for it.
  const board = id('leaderboard');
  edit({ op: 'setLook', clips: [board], styleId: 'builtin:leaderboard.arc' }, 'board style');
  for (const [key, value] of [
    ['rows', 10],
    ['order', 'score'],
    ['boardSize', '50'],
    ['otherRows', 70],
    ['modsGap', 9],
    ['modsMode', 'custom'],
    ['modsCombos', 'HDDT,HR'],
    ['modsHd', false],
  ] as const) {
    edit({ op: 'setLook', clips: [board], option: { key, value } }, `board ${key}`);
  }
  edit({ op: 'setModIcons', clips: [board], skinId: skin }, 'board skin');

  // The transform of an element: a place, a size, a turn, a fade, and a keyed value; and a theme.
  const pp = id('pp');
  edit({ op: 'setLook', clips: [pp], option: { key: 'showFc', value: false } }, 'pp option');
  edit({ op: 'setThemeItem', clips: [pp], item: 'accent', value: '#ff7a59' }, 'pp accent');
  edit({ op: 'setAnchor', clips: [pp], anchor: 'right' }, 'pp anchor');
  edit({ op: 'setSize', clip: pp, width: 360 }, 'pp size');
  edit(
    { op: 'setProperty', clip: pp, property: 'position', at: null, value: [40, -20] },
    'pp place',
  );
  edit({ op: 'setProperty', clip: pp, property: 'scale', at: null, value: 1.25 }, 'pp scale');
  edit({ op: 'setProperty', clip: pp, property: 'rotation', at: null, value: 4 }, 'pp rotation');
  edit(
    { op: 'keyframe', clip: pp, property: 'opacity', action: { kind: 'add', at: 12_000 } },
    'key',
  );
  edit({ op: 'setProperty', clip: pp, property: 'opacity', at: 12_000, value: 0.6 }, 'key value');

  // The skin of the mod icons of both cards.
  edit(
    { op: 'setModIcons', clips: [id('playerCard'), id('results')], skinId: cardSkin },
    'card skins',
  );

  // The failure effect, and the skin the playfield and the game sound are made with.
  edit({ op: 'setClip', clip: 'fail', patch: { style: 'freeze' }, alone: false }, 'failure style');
  edit(
    {
      op: 'setPlayfieldLook',
      clips: ['playfield-1'],
      patch: { skinId: skin, cursorSize: 1.5, hideHit300: false },
    },
    'playfield look',
  );
  edit(
    { op: 'setStems', clips: ['gameplay-audio-1'], key: 'musicDb', mode: 'set', value: -4 },
    'music',
  );
  edit(
    { op: 'setStems', clips: ['gameplay-audio-1'], key: 'hitsoundsDb', mode: 'set', value: 2.5 },
    'hits',
  );
  edit({ op: 'setHitsounds', clips: ['gameplay-audio-1'], ignore: true }, 'hitsounds');

  // A folder of tracks of the user's own: two text clips with their own words, in a group.
  const before = new Set(state.timeline.video.map((track) => track.id));
  for (const [at, words] of [
    [11_000, 'First made-up caption'],
    [14_000, 'Second made-up caption'],
  ] as const) {
    edit({ op: 'addElement', type: 'text', at }, 'caption');
    const added = state.timeline.video.find((track) => !before.has(track.id))!;
    before.add(added.id);
    edit(
      { op: 'setLook', clips: [added.clips[0]!.id], option: { key: 'text', value: words } },
      'caption text',
    );
  }
  const captions = state.timeline.video
    .filter((track) => track.clips.some((clip) => clip.kind === 'element' && clip.type === 'text'))
    .map((track) => track.id);
  edit({ op: 'group', tracks: captions, name: 'Captions' }, 'group');
}

/**
 * What a layout preset does not keep and a project does: what was set for this one play. A player
 * value for the player card, rows of the leaderboard (two of the user's own, typed over), the best
 * scores of the results card (one of the user's own, typed over) and the level and volume line of
 * the game's sound.
 */
function typedValues(state: StudioState): void {
  const edit = (op: Parameters<StudioState['edit']>[0], what: string): void =>
    must(state.edit(op), what);
  const board = clipOf(state.timeline, 'leaderboard');
  const results = clipOf(state.timeline, 'results');
  edit(
    {
      op: 'setPlayer',
      clips: [clipOf(state.timeline, 'playerCard')],
      field: 'name',
      value: 'Sample Player',
    },
    'player name',
  );
  for (const row of [
    {
      id: 'sample-one',
      name: 'Sample Player',
      score: 9_000_000,
      accuracy: 0.9875,
      combo: 1200,
      mods: 'HDDT',
      pp: 640.5,
      grade: 'S' as const,
      misses: 1,
    },
    {
      id: 'sample-two',
      name: 'Second Sample',
      score: 7_500_000,
      accuracy: 0.9412,
      combo: 800,
      mods: 'HR',
      pp: null,
    },
  ]) {
    edit({ op: 'addRows', clips: [board], row }, `added row ${row.id}`);
  }
  edit(
    {
      op: 'setRows',
      changes: [
        {
          clip: board,
          row: 'a:sample-two',
          set: { name: 'Renamed Sample', score: 7_600_000, pp: 410 },
        },
        { clip: board, row: 'a:sample-one', set: { shown: true, mods: 'HDHR', misses: 0 } },
      ],
    },
    'typed rows',
  );
  edit(
    {
      op: 'addTopPlays',
      clips: [results],
      play: {
        id: 'sample-best',
        title: 'Made-up Song [Made-up Difficulty]',
        mods: 'HDDT',
        accuracy: 0.991,
        pp: 512.5,
        grade: 'S',
        combo: 1500,
      },
    },
    'added best score',
  );
  edit(
    { op: 'setStems', clips: ['fail-audio'], key: 'effectsDb', mode: 'set', value: -6 },
    'effects',
  );
  edit({ op: 'setClip', clip: 'gameplay-audio-1', patch: { gainDb: -1.5 }, alone: false }, 'gain');
  edit(
    { op: 'volumePoint', clip: 'gameplay-audio-1', action: { kind: 'add', at: 2000, db: -9 } },
    'volume',
  );
  edit(
    {
      op: 'setTopPlays',
      changes: [{ clip: results, row: 'a:sample-best', set: { mods: 'HDDTHR', pp: 530 } }],
    },
    'typed best score',
  );
}

/** The sample project, made by editing a project of the failed play (the look every part of it comes from). */
function sourceProject(): StudioProject {
  const base = loadProject('replay:sample', builtinSceneLooks(), null, SAMPLE_FACTS);
  const state = newState(base, SAMPLE_FACTS);
  editedClips(state, SAMPLE_SKINS[1]!.id, SAMPLE_SKINS[2]!.id);
  const design = {
    ...withThumbnailSkin(newThumbnailDesign(), SAMPLE_SKINS[1]!.id),
  };
  state.commit(
    {
      thumbnail: { ...design, options: { ...design.options, modsSize: 64 } },
      youtube: { title: '{player} | {title}', description: 'Made up.\n{pp}pp' },
      skipIntro: true,
    },
    'look',
  );
  state.setInOut({ in: 1000, out: 24_000 });
  return state.committed;
}

/**
 * The sample: the look of {@link sourceProject} saved as a layout preset (every part), then a new
 * project started from that layout preset (which gives the clips and cards their skins by the
 * names) with what a layout preset does not keep put on top: the scores typed for the leaderboard
 * and the results card.
 */
export async function buildFormatSample(): Promise<FormatSample> {
  const source = sourceProject();
  const skinName = SAMPLE_SKINS[1]!.name;
  const parts = currentParts({
    project: source,
    prefs: DEFAULT_PREFS,
    skinName,
    skinNameOf: (id) => SAMPLE_SKINS.find((skin) => skin.id === id)?.name ?? null,
    rules: { base: DEFAULT_PREFS.export.timeline, failed: true },
    frameMs: FRAME_MS,
  });
  const layoutPreset = newLayoutPreset(
    'Format sample',
    parts,
    SAMPLE_APP_VERSION,
    null,
    [],
    new Date(MADE_AT),
  );
  layoutPreset.manifest.author = 'Format sample';
  layoutPreset.manifest.description = 'Every part of a layout preset, made up.';

  const started = await startNewProject(
    openProject(builtinSceneLooks(), null),
    { scenes: builtinSceneLooks(), autoPlay: false, prefs: DEFAULT_PREFS },
    {
      source: async () => null,
      given: layoutPreset,
      skins: async () => SAMPLE_SKINS,
    },
  );
  const { project, notes } = projectOf(started, DEFAULT_TIMELINE_RULES, SAMPLE_FACTS, PLAYER_DIM);
  if (notes.length > 0)
    throw new Error(`The sample's layout preset was applied with notes: ${notes.join('; ')}`);
  const typed = newState(project, SAMPLE_FACTS);
  typedValues(typed);
  typed.setInOut({ in: 1000, out: 24_000 });
  const meta: ProjectMeta = {
    name: 'Format sample',
    plays: [{ kind: 'replay', hash: '0123456789abcdef0123456789abcdef' }],
    title: 'Made-up Artist - Made-up Song [Made-up Difficulty]',
    subtitle: 'Replay by Sample Player',
    beatmapMd5: 'fedcba9876543210fedcba9876543210',
    durationMs: 29_500,
    mediaCount: 0,
    createdAt: MADE_AT,
  };
  return {
    projectId: SAMPLE_PROJECT_ID,
    meta,
    project: typed.committed,
    layoutPresetId: SAMPLE_LAYOUT_PRESET_ID,
    layoutPreset,
  };
}
