import { describe, expect, it } from 'vitest';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { timelineStructure } from '../src/edit/preset-tracks.ts';
import { withoutPlayerNames } from '../src/edit/two-plays-names.ts';
import { builtinAsLayoutPreset } from '../src/layout-presets/builtin-layout-preset.ts';
import { BUILTIN_LAYOUT_PRESETS } from '../src/layout-presets/builtin-layout-presets.ts';
import {
  BUILTIN_TWO_PLAYS_PRESETS,
  builtinLayoutPresetById,
} from '../src/layout-presets/builtin-two-plays-presets.ts';
import { checkLayoutPreset } from '../src/layout-presets/check-layout-preset.ts';
import { layoutPresetChanges } from '../src/layout-presets/layout-preset-changes.ts';
import { LOOK_IDS } from '../src/theme/looks.ts';
import { facts } from './edit-fixtures.ts';
import { newVideo } from './two-plays-fixtures.ts';
import { shapeOf } from '../src/edit/frame-shape.ts';

const PLAYERS = ['Made Up', 'Invented'] as const;
const LONG = facts({});
const SHORT = facts({ start: 2500, end: 47_000 });

const partsOf = (timeline: EditTimeline) => ({
  tracks: withoutPlayerNames(layoutPresetTracksOf(timeline, 20), PLAYERS),
});

describe('the built-in presets of two plays', () => {
  it('are the looks of one play by their names, in both shapes', () => {
    const named = (shape?: 'vertical') =>
      BUILTIN_TWO_PLAYS_PRESETS.filter(
        (preset) => (preset.shape === 'vertical') === (shape !== undefined),
      ).map(({ name }) => name);
    const ofOne = (ending: string) =>
      LOOK_IDS.map((look) => builtinLayoutPresetById(`builtin:${look}${ending}`)!.name);
    expect(named().toSorted()).toEqual(ofOne('').toSorted());
    expect(named('vertical').toSorted()).toEqual(ofOne('-vertical').toSorted());
    expect(BUILTIN_LAYOUT_PRESETS.some(({ plays }) => plays !== undefined)).toBe(false);
  });

  it.each(BUILTIN_TWO_PLAYS_PRESETS.map(({ id }) => id))('%s is a valid preset of two', (id) => {
    const preset = builtinAsLayoutPreset(builtinLayoutPresetById(id)!);
    expect(preset).toMatchObject({ version: 3, plays: 2 });
    expect(checkLayoutPreset(preset)).toBeNull();
  });

  it.each(LOOK_IDS)('%s is what a new video of two plays has', (look) => {
    for (const shape of ['horizontal', 'vertical'] as const) {
      const id = `builtin:${look}-of-two${shape === 'vertical' ? '-vertical' : ''}`;
      const { tracks } = builtinLayoutPresetById(id)!.parts;
      for (const timeline of [
        newVideo(LONG, SHORT, { look, shape }),
        newVideo(SHORT, LONG, { look, shape, tracks }),
      ]) {
        const context = {
          structure: timelineStructure(timeline),
          frameMs: 20,
          timeline,
          shape: shapeOf(timeline),
        };
        expect(layoutPresetChanges({ tracks }, partsOf(timeline), context)).toEqual([]);
      }
    }
  });
});
