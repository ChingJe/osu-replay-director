/**
 * The properties of the catalogue (see `clip-properties.ts`) that are values of the data a clip
 * shows: the player values of a clip whose style shows the player, and the rows of a
 * leaderboard (which are ticked, typed for and added).
 */

import { DEFAULT_PICTURE_FRAME } from '../styles/picture-frame.ts';
import { PLAYER_FIELDS } from '../styles/player-overrides.ts';
import type { FramedPicture, PlayerField, PlayerOverrides } from '../styles/player-overrides.ts';
import type { AddedRow, RowEdit } from '../widgets/board-rows.ts';
import type { AnyClip, ClipProperty, PropertyOwner, PropertyTarget } from './clip-properties.ts';
import type { ElementClip } from './edit-timeline.ts';
import type { TimelineEdit } from './ops/timeline-edit.ts';
import { playerFieldsOf } from './stored-options.ts';

/** What the catalogue shares with these properties (a module cannot import its own importer's values). */
export interface SharedSamples {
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
  place: [3, null],
});

/** The player value `field` of `clip`, when it has one of its own. */
function playerValueOf(clip: Readonly<AnyClip>, field: PlayerField): unknown {
  const player = (clip as { player?: PlayerOverrides }).player;
  return player !== undefined && Object.hasOwn(player, field) ? player[field] : undefined;
}

/** One property for each player field: the clips whose style shows the value have it. */
export function playerProperties(shared: SharedSamples): ClipProperty[] {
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

/** The row of the website's scores the properties of rows are tried on (a row that need not exist: what is typed for a row that is not listed is kept). */
const SAMPLE_ROW = 's:1' as const;

/** A row of the user's own, as the "add a row" button makes it. */
const SAMPLE_ADDED_ROW: AddedRow = {
  id: 'sample',
  name: 'Sample player',
  score: 1_234_567,
  accuracy: 0.9876,
  combo: 1234,
  mods: 'HD',
  pp: 321.5,
};

/** What a person can type into a row, with the values tried. */
const rowSamples = (file: string): Readonly<Record<string, readonly unknown[]>> => ({
  name: ['Sample player', 'Another player'],
  avatar: [samplePicture(file), NO_PICTURE],
  score: [1_234_567, 0],
  accuracy: [0.9876, 0],
  combo: [1234, 0],
  mods: ['HDDT', ''],
  pp: [321.5, 0],
});

/** What a row of the leaderboard clip `clip` has typed for it in `field` (undefined: nothing). */
function rowValueOf(clip: Readonly<AnyClip>, field: string): unknown {
  const edit = (clip as ElementClip).rows?.edits[SAMPLE_ROW] as Record<string, unknown> | undefined;
  return edit?.[field];
}

const LEADERBOARD_OWNER: readonly PropertyOwner[] = ['element:leaderboard'];

/**
 * The properties of the rows of a leaderboard: whether a row is listed, the values typed for a row
 * and the rows added. The inspector shows the fields of a row only
 * while a row is selected, so they have no row of their own in the panel.
 */
export function rowProperties(shared: SharedSamples): ClipProperty[] {
  const edit = (target: PropertyTarget, set: Partial<RowEdit>): TimelineEdit => ({
    op: 'setRows',
    changes: [{ clip: target.clip.id, row: SAMPLE_ROW, set }],
  });
  const fields: ClipProperty[] = Object.entries(rowSamples(shared.sampleFile)).map(
    ([field, values]) => ({
      id: `rows:${field}`,
      row: null,
      owners: LEADERBOARD_OWNER,
      applies: (clip) => clip.kind === 'element' && clip.type === 'leaderboard',
      samples: (clip) =>
        values.filter((value) => JSON.stringify(value) !== JSON.stringify(rowValueOf(clip, field))),
      edit: (target, value) => edit(target, { [field]: value } as Partial<RowEdit>),
    }),
  );
  return [
    {
      id: 'rows:shown',
      row: 'rows:shown',
      owners: LEADERBOARD_OWNER,
      applies: (clip) => clip.kind === 'element' && clip.type === 'leaderboard',
      samples: (clip) => (rowValueOf(clip, 'shown') === false ? [true] : [false]),
      edit: (target, value) => edit(target, { shown: value as boolean }),
    },
    ...fields,
    {
      id: 'rows:add',
      row: 'rows:add',
      owners: LEADERBOARD_OWNER,
      applies: (clip) => clip.kind === 'element' && clip.type === 'leaderboard',
      samples: (clip) =>
        (clip as ElementClip).rows?.added.some((row) => row.id === SAMPLE_ADDED_ROW.id) === true
          ? []
          : [SAMPLE_ADDED_ROW],
      edit: (target, value) => ({ op: 'addRows', clips: [target.clip.id], row: value as AddedRow }),
    },
  ];
}
