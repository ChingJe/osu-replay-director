/** `End video here` in a vertical version whose look was changed for another one's. */
import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, shapeOfLayoutPreset } from '@ord/core';
import {
  applyEdit,
  backgroundsOfCards,
  clipEnd,
  playfieldClipsOf,
  timelineEnd,
} from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { PresetFitter } from '../src/layout-presets/fit-preset.ts';
import { withPreset } from '../src/layout-presets/preset-on-project.ts';
import { SkinBoxes } from '../src/layout-presets/skin-boxes.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { cardBackgroundOf } from '../src/project/project.ts';
import type { StudioProject } from '../src/project/project.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
import { editContext } from './project-fixtures.ts';
import {
  PASSED,
  cardsOf,
  clipsOf,
  edited,
  expectSpan,
  horizontal,
  span,
  vertical,
} from './vertical-opening-fixtures.ts';

const PRESETS = BUILTIN_LAYOUT_PRESETS.filter(
  (preset) => shapeOfLayoutPreset(preset) === 'vertical',
);
const SHRINK = 'Shrink this layout';

const fitter = new PresetFitter(
  new SkinBoxes(() => Promise.reject(new Error('no skin'))),
  currentStyles,
);

async function inLook(
  project: StudioProject,
  { parts: { tracks, scenes } }: (typeof BUILTIN_LAYOUT_PRESETS)[number],
): Promise<StudioProject> {
  const preset = { shape: 'vertical' as const, parts: { tracks, scenes } };
  await fitter.prepare(preset, project.timeline, []);
  const on = { fitter, skins: [], prefs: DEFAULT_PREFS, context: editContext(PASSED) };
  return withPreset(preset, project, on).project;
}

const resultsOf = (timeline: EditTimeline) => cardsOf(timeline, 'results')[0]!;
const darkening = (timeline: EditTimeline) => {
  const { dim, blur } = cardBackgroundOf('results', resultsOf(timeline));
  return { dim, blur };
};

describe.each([...PRESETS.map(({ name }) => name), SHRINK])('a version made with %s', (name) => {
  it('goes on under the results in every other look, darkened once', async () => {
    const made = await vertical(horizontal(PASSED), PASSED, name);
    for (const preset of PRESETS) {
      const { timeline } = await inLook(made, preset);
      const card = resultsOf(timeline);
      expect(darkening(timeline).dim).toBeGreaterThan(0);
      expect(card.behind, preset.name).toEqual(darkening(timeline));
      const own = backgroundsOfCards(timeline).get(card.id);
      expect(own !== undefined).toBe(name === SHRINK);
      if (own !== undefined) {
        expect(clipsOf(timeline).find(({ id }) => id === own)).toMatchObject({ dim: 0, blur: 0 });
      }
      for (const source of ['result', 'replay'] as const) {
        const before = edited({ ...made, timeline }, PASSED, {
          op: 'setReplay',
          clips: [card.id],
          patch: { source },
        }).timeline;
        const at = playfieldClipsOf(timeline)[0]!.start + 9000;
        const was = structuredClone(before);
        const ended = applyEdit(before, { op: 'endVideoAt', at }, editContext(PASSED));
        if (!ended.ok) throw new Error(ended.reason);
        expect(before).toEqual(was);
        const [play] = playfieldClipsOf(ended.timeline);
        const to = resultsOf(ended.timeline);
        expectSpan(span(ended.timeline, to), at, at + card.duration, 20);
        expect(to.behind).toEqual(card.behind);
        const end = clipEnd(to, ended.timeline.clockRate);
        expect(clipEnd(play!, ended.timeline.clockRate)).toBeCloseTo(end, 3);
        expect(timelineEnd(ended.timeline)).toBeCloseTo(end, 3);
        const again = applyEdit(
          ended.timeline,
          { op: 'endVideoAt', at: to.start },
          editContext(PASSED),
        );
        expect(again).toMatchObject({ ok: false, reason: 'The video already ends here' });
      }
    }
  });
});

it('keeps what the results of a version do to the play in a look that does not say', async () => {
  const made = await vertical(horizontal(PASSED), PASSED);
  const [preset] = PRESETS;
  const { playerCard, beatmapCard, results } = preset!.parts.scenes;
  const silent = results.map(({ behind: _, ...look }) => look);
  const look = {
    ...preset!,
    parts: { ...preset!.parts, scenes: { playerCard, beatmapCard, results: silent } },
  };
  const { behind } = resultsOf(made.timeline);
  expect(behind).toBeDefined();
  expect(resultsOf((await inLook(made, look)).timeline).behind).toEqual(behind);
});
