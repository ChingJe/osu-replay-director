/**
 * The properties of the catalogue (see `clip-properties.ts`) that are values of the data a clip
 * shows: the player and beatmap values of a clip whose style shows them, the rows of a leaderboard and
 * the best scores of a results card (which are ticked, typed for and added), what a card does to
 * the picture under it, and where a clip reads the replay from. The values of a row
 * are listed from the list's own fields, so a value a row gains is in the catalogue without
 * another place being changed; whether a clip's style shows a value does not matter here, as a
 * value the inspector greys is stored on the clip all the same.
 */

import { readsFinalTag } from '../styles/final-tag-reads.ts';
import { SCENE_KINDS } from '../scene-kinds.ts';
import { DEFAULT_PICTURE_FRAME } from '../styles/picture-frame.ts';
import { BEATMAP_FIELDS } from '../styles/beatmap-overrides.ts';
import type { BeatmapField, BeatmapOverrides } from '../styles/beatmap-overrides.ts';
import { PLAYER_FIELDS } from '../styles/player-overrides.ts';
import type { FramedPicture, PlayerField, PlayerOverrides } from '../styles/player-overrides.ts';
import { rowIdOfAdded } from '../scores/score-rows.ts';
import type { ScoreRows } from '../scores/score-rows.ts';
import type { ROW_VALUE_FIELDS } from '../widgets/board-rows.ts';
import type { AddedRow, RowEdit } from '../widgets/board-rows.ts';
import type { TOP_PLAY_VALUE_FIELDS } from '../scenes/top-plays.ts';
import type { AddedTopPlay, TopPlayEdit } from '../scenes/top-plays.ts';
import type { AnyClip, ClipProperty, PropertyOwner } from './clip-properties.ts';
import type { ElementClip, SceneClip } from './edit-timeline.ts';
import type { ReplayPatch, TimelineEdit } from './ops/timeline-edit.ts';
import { REPLAY_ELEMENT_TYPES } from './clips.ts';
import { playOf } from './plays.ts';
import type { PlayNumber } from './plays.ts';
import { readsReplay, replayInPoint } from './replay.ts';
import { isOfOnePlay } from './two-plays-sides.ts';
import { beatmapFieldsOf, playerFieldsOf } from '../scenes/stored-options.ts';

/** What the catalogue shares with these properties (a module cannot import its own importer's values). */
interface SharedSamples {
  /** The owners of the clips that have a style. */
  readonly styledOwners: readonly PropertyOwner[];
  /** The hash of a file the samples name. */
  readonly sampleFile: string;
}

/** A picture of the user's, as a value to set (no file named a file the library has: a check does not look). */
const samplePicture = (sha256: string): FramedPicture => ({
  asset: { sha256, type: 'png', name: 'sample.png' },
  frame: { x: 0.5, y: -0.5, scale: 2 },
});
const NO_PICTURE: FramedPicture = { asset: null, frame: { ...DEFAULT_PICTURE_FRAME } };

/** Values of each player field to set: the first is one a clip surely does not have. */
const playerSamples = (file: string): Readonly<Record<PlayerField, readonly unknown[]>> => ({
  name: ['Sample player', 'Another player'],
  avatar: [samplePicture(file), NO_PICTURE],
  country: ['FI', null],
  globalRank: [1234, null],
  countryRank: [56, null],
  pp: [4321],
  accuracy: [0.9876],
  level: [100.5],
  playCount: [12_345],
  playTime: [678],
  cover: [samplePicture(file), NO_PICTURE],
  badges: [
    { removed: ['https://assets.example/badge-1.png'], added: [] },
    {
      removed: [],
      added: [{ id: 'sample', picture: samplePicture(file).asset!, label: 'Sample badge' }],
    },
  ],
  monthly: [{ '2024-01': 1234 }, { '2024-02': 0, '2024-03': 77 }],
  place: [3, null],
  ppGain: [12.5, 0],
});

/** The player value `field` of `clip`, when it has one of its own. */
function playerValueOf(clip: Readonly<AnyClip>, field: PlayerField): unknown {
  const player = (clip as { player?: PlayerOverrides }).player;
  return player !== undefined && Object.hasOwn(player, field) ? player[field] : undefined;
}

/** One property for each player field: the clips whose style shows the value have it. */
function playerProperties(shared: SharedSamples): ClipProperty[] {
  const samples = playerSamples(shared.sampleFile);
  return PLAYER_FIELDS.map((field) => ({
    id: `player:${field}`,
    row: `player:${field}`,
    owners: shared.styledOwners,
    applies: (clip, registry) =>
      (clip.kind === 'element' || clip.kind === 'scene') &&
      playerFieldsOf(registry, {
        type: clip.kind === 'scene' ? clip.scene : clip.type,
        styleId: clip.styleId,
        options: clip.options,
      }).includes(field),
    samples: (clip) =>
      samples[field].filter(
        (value) => JSON.stringify(value) !== JSON.stringify(playerValueOf(clip, field)),
      ),
    edit: (target, value) => ({
      op: 'setPlayer',
      clips: [target.clip.id],
      field,
      value: value as PlayerOverrides[PlayerField],
    }),
  }));
}

/** Values of each beatmap field to set: the first is one a clip surely does not have. */
const BEATMAP_SAMPLES: Readonly<Record<BeatmapField, readonly unknown[]>> = {
  status: ['graveyard', 'loved'],
  favourites: [123_456, 0],
  playCount: [7_654_321, 0],
  rankedDate: ['2011-12-13', '2024-02-29'],
};

function beatmapProperties(shared: SharedSamples): ClipProperty[] {
  return BEATMAP_FIELDS.map((field) => ({
    id: `beatmap:${field}`,
    row: `beatmap:${field}`,
    owners: shared.styledOwners,
    applies: (clip, registry) =>
      clip.kind === 'scene' &&
      beatmapFieldsOf(registry, {
        type: clip.scene,
        styleId: clip.styleId,
        options: clip.options,
      }).includes(field),
    samples: (clip) =>
      BEATMAP_SAMPLES[field].filter((value) => value !== (clip as SceneClip).beatmap?.[field]),
    edit: (target, value) => ({
      op: 'setBeatmap',
      clips: [target.clip.id],
      field,
      value: value as BeatmapOverrides[BeatmapField],
    }),
  }));
}

/** The row of the website's scores the properties are tried on (a row that need not exist: what is typed for a row that is not listed is kept). */
const SAMPLE_ROW = 's:1' as const;

/** What a list of scores a clip changed has in common, whichever list it is. */
type AnyRows = ScoreRows<Record<string, unknown>, { id: string }>;

/** How the properties of one list of scores are made: the leaderboard's rows, a card's best scores. */
interface ListProperties {
  /** The list's name in the ids (`rows`, `topPlays`). */
  readonly name: string;
  readonly owners: readonly PropertyOwner[];
  /** Whether `clip` has the list. */
  readonly applies: (clip: Readonly<AnyClip>) => boolean;
  /** What `clip` changed of its list. */
  readonly rowsOf: (clip: Readonly<AnyClip>) => AnyRows | undefined;
  /** The values to try for each value of a row, in the order the values are listed. */
  readonly samples: Readonly<Record<string, readonly unknown[]>>;
  /** A row of the user's own, as the "add" button makes it. */
  readonly added: { readonly id: string };
  /** Values typed for a row the user added, each set tried at once. */
  readonly addedSamples: readonly Readonly<Record<string, unknown>>[];
  /** The edit that sets `set` on the row `row` of the clip. */
  readonly set: (clip: string, row: string, set: Record<string, unknown>) => TimelineEdit;
  /** The edit that adds `row` to the clip. */
  readonly add: (clip: string, row: { id: string }) => TimelineEdit;
}

/** `value` as it is compared: two values are the same when their JSON is. */
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * The properties of a list of scores: whether a row is listed, each value typed for a row, the
 * rows added and the values typed for an added row. The inspector shows the fields of a row only
 * while a row is selected, so they have no row of their own in the panel.
 */
function listProperties(list: ListProperties): ClipProperty[] {
  const { name, owners, applies } = list;
  const typedFor = (clip: Readonly<AnyClip>, row: string): Record<string, unknown> =>
    list.rowsOf(clip)?.edits[row] ?? {};
  const fields: ClipProperty[] = Object.entries(list.samples).map(([field, values]) => ({
    id: `${name}:${field}`,
    row: null,
    owners,
    applies,
    samples: (clip) => values.filter((value) => !same(value, typedFor(clip, SAMPLE_ROW)[field])),
    edit: (target, value) => list.set(target.clip.id, SAMPLE_ROW, { [field]: value }),
  }));
  /** The first row the clip added; a value typed for it is stored like any other row's. */
  const firstAdded = (clip: Readonly<AnyClip>): string | undefined => {
    const first = list.rowsOf(clip)?.added[0];
    return first === undefined ? undefined : rowIdOfAdded(first);
  };
  return [
    {
      id: `${name}:shown`,
      row: `${name}:shown`,
      owners,
      applies,
      samples: (clip) => (typedFor(clip, SAMPLE_ROW).shown === false ? [true] : [false]),
      edit: (target, value) => list.set(target.clip.id, SAMPLE_ROW, { shown: value }),
    },
    ...fields,
    {
      id: `${name}:add`,
      row: `${name}:add`,
      owners,
      applies,
      samples: (clip) => {
        // A name the clip does not have yet: a clip can be given a row more than once.
        const taken = new Set(list.rowsOf(clip)?.added.map((row) => row.id));
        let id = list.added.id;
        for (let n = 2; taken.has(id); n++) id = `${list.added.id}-${n}`;
        return [{ ...list.added, id }];
      },
      edit: (target, value) => list.add(target.clip.id, value as { id: string }),
    },
    {
      id: `${name}:addedValues`,
      row: null,
      owners,
      // Only a clip that added a row has one to type for.
      applies: (clip) => applies(clip) && firstAdded(clip) !== undefined,
      samples: (clip) => {
        const row = firstAdded(clip);
        if (row === undefined) return [];
        const typed = typedFor(clip, row);
        return list.addedSamples.filter((set) =>
          Object.entries(set).some(([field, value]) => !same(value, typed[field])),
        );
      },
      edit: (target, value) =>
        list.set(target.clip.id, firstAdded(target.clip)!, value as Record<string, unknown>),
    },
  ];
}

/** What a person can type into a row of a leaderboard, with the values tried. */
const rowSamples = (
  file: string,
): Readonly<Record<(typeof ROW_VALUE_FIELDS)[number], readonly unknown[]>> => ({
  name: ['Sample player', 'Another player'],
  avatar: [samplePicture(file), NO_PICTURE],
  grade: ['XH', 'F'],
  mods: ['HDDT', ''],
  accuracy: [0.9876, 0],
  combo: [1234, 0],
  misses: [12, 0],
  pp: [321.5, 0],
  score: [1_234_567, 0],
});

/** A row of the user's own, as the "add a row" button makes it. */
const SAMPLE_ADDED_ROW: AddedRow = {
  id: 'sample',
  name: 'Sample player',
  score: 1_234_567,
  accuracy: 0.9876,
  combo: 1234,
  mods: 'HD',
  pp: 321.5,
  grade: 'A',
  misses: 3,
};

/**
 * The properties of the rows of a leaderboard: whether a row is listed, the values typed for a
 * row, the rows added and the values typed for an added row.
 */
function rowProperties(shared: SharedSamples): ClipProperty[] {
  return listProperties({
    name: 'rows',
    owners: ['element:leaderboard'],
    applies: (clip) => clip.kind === 'element' && clip.type === 'leaderboard',
    rowsOf: (clip) => (clip as ElementClip).rows as AnyRows | undefined,
    samples: rowSamples(shared.sampleFile),
    added: SAMPLE_ADDED_ROW,
    addedSamples: [
      { pp: 999.5, name: 'Renamed', grade: 'F' },
      { score: 7, misses: 9 },
    ],
    set: (clip, row, set) => ({
      op: 'setRows',
      changes: [{ clip, row: row as never, set: set as Partial<RowEdit> }],
    }),
    add: (clip, row) => ({ op: 'addRows', clips: [clip], row: row as AddedRow }),
  });
}

/** What a person can type into a best score, with the values tried. */
const scoreSamples = (
  file: string,
): Readonly<Record<(typeof TOP_PLAY_VALUE_FIELDS)[number], readonly unknown[]>> => ({
  title: ['Sample beatmap [Insane]', 'Another beatmap'],
  version: ['Sample difficulty', 'Another difficulty'],
  cover: [samplePicture(file), NO_PICTURE],
  grade: ['XH', 'F'],
  mods: ['HDDT', ''],
  accuracy: [0.9876, 0],
  combo: [1234, 0],
  pp: [321.5, 0],
  date: [Date.UTC(2020, 1, 29, 12), Date.UTC(2007, 0, 1)],
});

/** A score of the user's own, as the "add a score" button makes it. */
const SAMPLE_ADDED_PLAY: AddedTopPlay = {
  id: 'sample',
  title: 'Sample beatmap [Insane]',
  mods: 'HD',
  accuracy: 0.9876,
  pp: 321.5,
  grade: 'A',
  combo: 1234,
};

/**
 * The properties of the best scores of a results card: whether a score is listed, the values
 * typed for a score, the scores added and the values typed for an added score.
 */
function topPlayProperties(shared: SharedSamples): ClipProperty[] {
  return listProperties({
    name: 'topPlays',
    owners: ['scene:results'],
    applies: (clip) => clip.kind === 'scene' && clip.scene === 'results',
    rowsOf: (clip) => (clip as SceneClip).topPlays as AnyRows | undefined,
    samples: scoreSamples(shared.sampleFile),
    added: SAMPLE_ADDED_PLAY,
    addedSamples: [
      { pp: 999.5, title: 'Renamed', version: 'Typed difficulty' },
      { combo: 7, date: Date.UTC(2015, 5, 1) },
    ],
    set: (clip, row, set) => ({
      op: 'setTopPlays',
      changes: [{ clip, row: row as never, set: set as Partial<TopPlayEdit> }],
    }),
    add: (clip, play) => ({ op: 'addTopPlays', clips: [clip], play: play as AddedTopPlay }),
  });
}

/** The clips that show the play's result or the replay, as their user chooses. */
export const SOURCE_OWNERS: readonly PropertyOwner[] = [
  ...REPLAY_ELEMENT_TYPES.flatMap((type): PropertyOwner[] =>
    type === 'playfield' ? [] : [`element:${type}`],
  ),
  'scene:results',
];

const PLAY_OWNERS: readonly PropertyOwner[] = [
  'playfield',
  'fail',
  'gameplayAudio',
  ...REPLAY_ELEMENT_TYPES.flatMap((type): PropertyOwner[] =>
    type === 'playfield' || type === 'comparison' ? [] : [`element:${type}`],
  ),
];

function replayProperties(): ClipProperty[] {
  const edit = (clip: string, patch: ReplayPatch): TimelineEdit => ({
    op: 'setReplay',
    clips: [clip],
    patch,
  });
  return [
    {
      id: 'play',
      row: 'play',
      owners: PLAY_OWNERS,
      // Only a video of two plays has the choice, which a clip of the second is sure to be in.
      applies: (clip) => isOfOnePlay(clip) && playOf(clip) !== 1,
      samples: () => [1],
      edit: (target, value) => ({
        op: 'setPlay',
        clips: [target.clip.id],
        play: value as PlayNumber,
      }),
    },
    {
      id: 'replayIn',
      row: 'replayIn',
      owners: SOURCE_OWNERS,
      applies: (clip) => readsReplay(clip),
      samples: (clip) =>
        [1_230, 2_340].filter((ms) => !readsReplay(clip) || ms !== replayInPoint(clip)),
      edit: (target, value) => edit(target.clip.id, { startsAt: value as number }),
    },
    {
      id: 'finalTag',
      row: 'finalTag',
      owners: ['scene:results'],
      applies: (clip, styles) =>
        clip.kind === 'scene' &&
        !readsReplay(clip) &&
        readsFinalTag(styles, { type: clip.scene, styleId: clip.styleId }),
      samples: (clip) => [(clip as SceneClip).finalTag !== true],
      edit: (target, value) => edit(target.clip.id, { finalTag: value as boolean }),
    },
  ];
}

function behindProperties(): ClipProperty[] {
  const samples = { dim: [0, 0.3], blur: [0, 12] };
  return (['dim', 'blur'] as const).map((field) => {
    const id = field === 'dim' ? 'behindDim' : 'behindBlur';
    return {
      id,
      row: id,
      owners: SCENE_KINDS.map((scene): PropertyOwner => `scene:${scene}`),
      applies: () => true,
      samples: (clip) =>
        samples[field].filter((value) => value !== ((clip as SceneClip).behind?.[field] ?? 0)),
      edit: (target, value) => ({
        op: 'setBehind',
        clips: [target.clip.id],
        patch: { [field]: value as number },
      }),
    };
  });
}

/** The properties of what the clips show (see the top of this file), in the catalogue's order. */
export function shownProperties(shared: SharedSamples): ClipProperty[] {
  return [
    ...playerProperties(shared),
    ...beatmapProperties(shared),
    ...rowProperties(shared),
    ...topPlayProperties(shared),
    ...behindProperties(),
    ...replayProperties(),
  ];
}
