import { buildTwoPlaysTimeline } from '../edit/build-two-plays.ts';
import type { PlayFacts } from '../edit/play-facts.ts';
import { layoutPresetTracksOf } from '../edit/preset-tracks-save.ts';
import type { LayoutPresetTracks } from '../edit/preset-tracks.ts';
import { DEFAULT_TIMELINE_RULES } from '../edit/rules.ts';
import { withoutPlayerNames } from '../edit/two-plays-names.ts';
import type { PlayNames } from '../edit/two-plays-names.ts';
import { SETS } from '../style-packs/builtin/sets/index.ts';
import type { FrameShape } from '../styles/reference-frame.ts';
import type { LookId } from '../theme/looks.ts';
import type { BuiltinLayoutPreset } from './builtin-layout-preset.ts';
import {
  BUILTIN_LAYOUT_PRESETS,
  cardScenes,
  preset,
  setThumbnail,
} from './builtin-layout-presets.ts';

/** A play that only has to be one: nothing of it is in the tracks saved from a video of it. */
const SOME_PLAY: PlayFacts = {
  play: { start: 0, end: 60_000, clockRate: 1, failTime: null },
  previewTime: null,
  songLength: 60_000,
  appears: {},
};
const SOME_PLAYERS: PlayNames = ['1', '2'];

/** What a new video of two plays in `look` has. */
function tracksOf(look: LookId, shape: FrameShape): LayoutPresetTracks {
  const made = buildTwoPlaysTimeline({
    rules: DEFAULT_TIMELINE_RULES,
    facts: { first: SOME_PLAY, others: [{ play: 2, facts: SOME_PLAY }] },
    second: { kind: 'replay', hash: '' },
    players: SOME_PLAYERS,
    look,
    shape,
  });
  return withoutPlayerNames(layoutPresetTracksOf(made, 1), SOME_PLAYERS);
}

const presetsOf = (shape: FrameShape): Readonly<BuiltinLayoutPreset>[] =>
  SETS.map(({ id, name, theme }) => {
    const [ending, called] = shape === 'vertical' ? ['-vertical', `${name} Vertical`] : ['', name];
    const makeParts = () => ({
      tracks: tracksOf(id, shape),
      scenes: cardScenes(id, theme, shape),
      thumb: setThumbnail(id, theme),
    });
    return preset(`builtin:${id}-of-two${ending}`, called, '', makeParts, { shape, plays: 2 });
  });

/** The built-in presets for videos of two plays: each look in both shapes, as a new video has it. */
export const BUILTIN_TWO_PLAYS_PRESETS: readonly Readonly<BuiltinLayoutPreset>[] = Object.freeze([
  ...presetsOf('horizontal'),
  ...presetsOf('vertical'),
]);

/** The built-in preset with the id `id` (`builtin:<name>`); undefined when there is none. */
export function builtinLayoutPresetById(
  id: string | null | undefined,
): Readonly<BuiltinLayoutPreset> | undefined {
  return [...BUILTIN_LAYOUT_PRESETS, ...BUILTIN_TWO_PLAYS_PRESETS].find((one) => one.id === id);
}
