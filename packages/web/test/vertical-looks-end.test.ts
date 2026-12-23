/** `End video here` in a vertical version whose look was changed for another one's. */
import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, shapeOfLayoutPreset } from '@ord/core';
import type { LayoutPresetParts } from '@ord/core';
import {
  applyEdit,
  backgroundsOfCards,
  clipEnd,
  playfieldClipsOf,
  timelineEnd,
} from '@ord/core/edit';
import type { EditTimeline, TimelineEdit } from '@ord/core/edit';
import { PresetFitter } from '../src/layout-presets/fit-preset.ts';
import { currentParts } from '../src/layout-presets/layout-preset-look.ts';
import { withPreset } from '../src/layout-presets/preset-on-project.ts';
import { SkinBoxes } from '../src/layout-presets/skin-boxes.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { cardBackgroundOf } from '../src/project/project.ts';
import type { StudioProject } from '../src/project/project.ts';
import { currentStyles } from '../src/render/pack/installed-packs.ts';
import { random } from '../../../test-support/random.ts';
import { editContext } from './project-fixtures.ts';
import {
  FAILED,
  FRAME,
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
const onGrid = (ms: number): number => Math.round(ms / FRAME) * FRAME;
const SHRINK = 'Shrink this layout';

const fitter = new PresetFitter(
  new SkinBoxes(() => Promise.reject(new Error('no skin'))),
  currentStyles,
);

interface Look {
  readonly parts: Required<Pick<LayoutPresetParts, 'tracks' | 'scenes'>>;
}

async function inLook(
  project: StudioProject,
  { parts: { tracks, scenes } }: Look,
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

/** What darkens the picture under the results: the card, its own background clip, or both. */
function under(timeline: EditTimeline) {
  const card = resultsOf(timeline);
  const own = clipsOf(timeline).find(({ id }) => id === backgroundsOfCards(timeline).get(card.id));
  return {
    card: card.behind,
    own: own?.kind === 'background' ? { dim: own.dim, blur: own.blur } : undefined,
  };
}

const saved = (project: StudioProject): Look => {
  const { tracks, scenes } = currentParts({
    project,
    prefs: DEFAULT_PREFS,
    skinName: null,
    rules: { base: DEFAULT_PREFS.export.timeline, failed: false },
    frameMs: FRAME,
  });
  return { parts: { tracks: tracks!, scenes: scenes! } };
};

const ended = (timeline: EditTimeline, at: number) =>
  applyEdit(timeline, { op: 'endVideoAt', at }, editContext(PASSED));

describe.each([...PRESETS.map(({ name }) => name), SHRINK])('a version made with %s', (name) => {
  it('ends the same way in every other look, its results over a picture darkened once', async () => {
    const made = await vertical(horizontal(PASSED), PASSED, name);
    for (const preset of PRESETS) {
      const { timeline } = await inLook(made, preset);
      const card = resultsOf(timeline);
      const wanted = darkening(timeline);
      expect(wanted.dim).toBeGreaterThan(0);
      // Smaller, the horizontal video keeps the background its results have, which ends the play.
      const own = name === SHRINK;
      expect(under(timeline), preset.name).toEqual(
        own ? { card: undefined, own: wanted } : { card: wanted, own: undefined },
      );
      for (const source of ['result', 'replay'] as const) {
        const before = edited({ ...made, timeline }, PASSED, {
          op: 'setReplay',
          clips: [card.id],
          patch: { source },
        }).timeline;
        const at = playfieldClipsOf(timeline)[0]!.start + 9000;
        const was = structuredClone(before);
        const once = ended(before, at);
        if (!once.ok) throw new Error(once.reason);
        expect(before).toEqual(was);
        const [play] = playfieldClipsOf(once.timeline);
        const to = resultsOf(once.timeline);
        expectSpan(span(once.timeline, to), at, at + card.duration, 20);
        expect(under(once.timeline)).toEqual(under(timeline));
        const end = clipEnd(to, once.timeline.clockRate);
        expect(clipEnd(play!, once.timeline.clockRate)).toBeCloseTo(own ? to.start : end, 3);
        expect(timelineEnd(once.timeline)).toBeCloseTo(end, 3);
        const again = ended(once.timeline, to.start);
        expect(again).toMatchObject({ ok: false, reason: 'The video already ends here' });
      }
    }
  });
});

it('darkens the background of the results of a failed play in one step, in every look', async () => {
  const made = await vertical(horizontal(FAILED), FAILED);
  for (const preset of PRESETS) {
    const { timeline } = await inLook(made, preset);
    expect(under(timeline)).toEqual({ card: undefined, own: darkening(timeline) });
  }
});

it('takes a look saved from either shape without losing or doubling the darkening', async () => {
  const wide = horizontal(PASSED);
  const tall = await vertical(wide, PASSED);
  const small = await vertical(wide, PASSED, SHRINK);
  const { card } = under(tall.timeline);
  expect(card).toBeDefined();
  expect(under((await inLook(tall, saved(wide))).timeline)).toEqual({ card, own: undefined });
  const patch = { dim: 0.5, blur: 11 };
  const tuned = edited(tall, PASSED, {
    op: 'setBehind',
    clips: [resultsOf(tall.timeline).id],
    patch,
  });
  const look = saved(tuned);
  expect(under((await inLook(tall, look)).timeline)).toEqual({ card: patch, own: undefined });
  expect(under((await inLook(small, look)).timeline)).toEqual({ card: undefined, own: patch });
  const off = edited(tuned, PASSED, {
    op: 'setBehind',
    clips: [resultsOf(tall.timeline).id],
    patch: { dim: 0, blur: 0 },
  });
  expect(under((await inLook(tall, saved(off))).timeline).card).toBeUndefined();
});

it('ends the video the second time as the first, whatever was moved, cut, locked or unlinked', async () => {
  const wide = horizontal(PASSED);
  const starts = [wide, await vertical(wide, PASSED), await vertical(wide, PASSED, SHRINK)];
  let done = 0;
  let overPlay = 0;
  for (let seed = 1; seed <= 900; seed++) {
    const r = random(seed);
    let { timeline } = starts[seed % starts.length]!;
    const pick = <T>(from: readonly T[]): T => from[Math.floor(r() * from.length)]!;
    const last = timelineEnd(timeline);
    const time = () => onGrid(r() * last);
    for (let step = 0; step < 4; step++) {
      const pictures = timeline.video.filter(({ clips }) =>
        clips.some(({ kind }) => kind === 'background' || kind === 'scene'),
      );
      const track = pick(pictures);
      const clip = r() < 0.5 ? resultsOf(timeline) : pick(track.clips);
      const clips = [clip.id];
      const alone = r() < 0.7;
      const edit = pick<TimelineEdit>([
        { op: 'setTrack', track: track.id, patch: { locked: r() < 0.7 } },
        { op: 'move', clips, delta: onGrid((r() - 0.3) * 4000), alone },
        { op: 'trim', clips, edge: pick(['start', 'end']), to: time(), alone },
        { op: 'split', clips, at: onGrid(clip.start + 1500), alone },
        { op: 'setEnabled', clips, enabled: r() < 0.4, alone },
        { op: 'unlink', clips },
      ]);
      const next = applyEdit(timeline, edit, editContext(PASSED));
      if (next.ok && cardsOf(next.timeline, 'results').length > 0) timeline = next.timeline;
    }
    const at = time();
    const once = ended(timeline, at);
    if (!once.ok) continue;
    done++;
    const [play] = playfieldClipsOf(once.timeline);
    if (play !== undefined && clipEnd(play, once.timeline.clockRate) > at + 100) overPlay++;
    const again = ended(once.timeline, at);
    expect(again.ok ? 'it changes again' : again.reason, `seed ${seed}`).toBe(
      'The video already ends here',
    );
  }
  expect(done).toBeGreaterThan(300);
  expect(overPlay).toBeGreaterThan(50);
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
