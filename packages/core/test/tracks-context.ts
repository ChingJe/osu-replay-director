// The context `layoutPresetChanges` places a layout preset's tracks on: the structure of a
// project built from the default look on the sample play, on a 50 fps grid.
import { builtinSceneChoices } from '../src/scenes/scene-styles.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { timelineStructure } from '../src/edit/preset-tracks.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import { DEFAULT_PRESET_TRACKS } from '../src/layout-presets/builtin-layout-presets.ts';
import type { TracksContext } from '../src/layout-presets/tracks-changes.ts';
import { FACTS } from './edit-fixtures.ts';

export const TRACKS_CONTEXT: TracksContext = {
  structure: timelineStructure(
    buildEditTimeline({
      cards: builtinSceneChoices(),
      rules: structuredClone(DEFAULT_TIMELINE_RULES),
      tracks: DEFAULT_PRESET_TRACKS,
      facts: FACTS,
    }),
  ),
  frameMs: 20,
};
