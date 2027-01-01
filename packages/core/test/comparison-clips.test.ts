/** A comparison in a time line: where it can be, which play is on which side, and what is read of each. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { editTimelineProblem } from '../src/edit/check-edit-timeline.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { ReplayData } from '../src/edit/frame-plan.ts';
import { FramePlanner } from '../src/edit/plan/planner.ts';
import { clipsOfPlay } from '../src/edit/plays.ts';
import { layoutPresetTracksOf } from '../src/edit/preset-tracks-save.ts';
import { firstProblem } from '../src/field-checks.ts';
import { checkLayoutPresetTracks } from '../src/layout-presets/check-layout-preset-tracks.ts';
import type { OptionValues } from '../src/styles/option-schema.ts';
import { element, gameplay, timeline, videoTrack } from './edit-fixtures.ts';
import { clipOf, CTX, refused, scenario } from './edit-ops-fixtures.ts';
import { input, layersAt } from './edit-plan-fixtures.ts';
import { BOTH, second, sideBySide } from './two-plays-fixtures.ts';

const comparison = (options: OptionValues = {}, inPoint: number | null = 1000) =>
  element('versus', 'comparison', 3000, 60_000, {
    options,
    replay: inPoint === null ? null : { inPoint },
  });

function compared(options?: OptionValues, inPoint?: number | null): EditTimeline {
  const value = sideBySide();
  value.video.push(videoTrack('versus-track', [comparison(options, inPoint)]));
  return value;
}

const problem = (value: unknown): string | null =>
  editTimelineProblem(value, { looks: 'stored', assets: [], severalPlays: true });

function layerAt(value: EditTimeline, t: number) {
  const found = layersAt(input(value, { facts: BOTH }), t).find(
    (layer) => layer.kind === 'element' && layer.clipId === 'versus',
  );
  if (found?.kind !== 'element') throw new Error('No comparison is drawn');
  return found;
}

const timesAt = (value: EditTimeline, t: number) =>
  layerAt(value, t).sides!.map((side) => [side.play ?? 1, (side as ReplayData).time]);

describe('the check of a time line with a comparison', () => {
  it('takes one where there are two plays', () => {
    expect(problem(compared())).toBeNull();
    expect(problem(compared({ 'left-play': 'second' }))).toBeNull();
  });

  it('refuses one where there is one play, and says why', () => {
    const alone = timeline({
      video: [videoTrack('main', [gameplay('g', 0, 1000, 61_000)])],
    });
    alone.video.push(videoTrack('versus-track', [comparison()]));
    expect(problem(alone)).toBe(
      'timeline.video[1].clips[0].type must be one that shows one play: a comparison needs a second play',
    );
  });

  it('refuses one that names a play', () => {
    const value = compared();
    (value.video.at(-1)!.clips[0] as { play?: 2 }).play = 2;
    expect(problem(value)).toContain('clips[0] must be an object with the fields');
  });

  it('lets it read from the first start of the plays to their last end', () => {
    for (const [inPoint, fits] of [
      [500, true],
      [499, false],
      [89_000, true],
    ] as const) {
      const moved = compared({}, inPoint);
      moved.others = second(500, 90_000);
      expect(problem(moved) === null, `from ${inPoint}`).toBe(fits);
    }
  });

  it('counts a playback of each play', () => {
    const value = compared({}, 20_000);
    const more = (id: string, inPoint: number) =>
      videoTrack(`${id}-track`, [element(id, 'combo', 7000, 1000, { replay: { inPoint } })]);
    // Each play at two moments: four playbacks.
    expect(problem(value)).toBeNull();
    value.video.push(more('fifth', 33_000));
    expect(problem(value)).toContain('at most 4 replays at once');
  });

  it('is in a layout preset of two plays alone', () => {
    const check = (value: unknown, plays: 1 | 2) =>
      firstProblem(() =>
        checkLayoutPresetTracks(value, 'tracks', { looks: 'stored', assets: [] }, plays),
      );
    const saved = layoutPresetTracksOf(compared(), 20);
    expect(JSON.stringify(saved)).toContain('"comparison"');
    expect(check(saved, 2)).toBeNull();
    const tracks = structuredClone(DEFAULT_PRESET_TRACKS);
    const clip = tracks.video.flatMap((track) => ('clips' in track ? track.clips : []))[0]!;
    Object.assign(clip, { type: 'comparison', styleId: 'builtin:comparison.arc', options: {} });
    expect(check(tracks, 1)).toMatch(/\.type must be /u);
  });
});

describe('the frame plan of a comparison', () => {
  it('reads both plays at the same moment of the song, the first on the left', () => {
    expect(timesAt(compared(), 23_000)).toEqual([
      [1, 21_000],
      [2, 21_000],
    ]);
  });

  it('has the second on the left when the clip says so, and changes nothing else', () => {
    const [usual, turned] = [
      compared({ 'left-play': 'first' }),
      compared({ 'left-play': 'second' }),
    ].map((value) => layerAt(value, 23_000));
    expect(turned!.sides).toEqual([...usual!.sides!].reverse());
    expect(turned!.data).toEqual(usual!.data);
    expect(turned!.data).toMatchObject({ session: 'replay:-2000', time: 21_000 });
    expect(turned!.data).not.toHaveProperty('play');
  });

  it('holds each play at its own ends', () => {
    // The second play goes from 5 s to 40 s, the first from 1 s to 61 s.
    expect(timesAt(compared(), 3000)).toEqual([
      [1, 1000],
      [2, 5000],
    ]);
    expect(timesAt(compared(), 50_000)).toEqual([
      [1, 48_000],
      [2, 40_000],
    ]);
  });

  it('goes on past the end of a play with the time its numbers glide at, not with its state', () => {
    const glides = (value: EditTimeline, t: number) =>
      layerAt(value, t).sides!.map((side) => {
        const { time, glideTime } = side as Extract<typeof side, { kind: 'replay' }>;
        return [time, glideTime];
      });
    // The second play fails at 40 s, 42 s into the video, and its effect is over at 43.5 s.
    for (const [t, first, other] of [
      [3000, [1000, 1000], [5000, 5000]],
      [41_900, [39_900, 39_900], [39_900, 39_900]],
      [42_000, [40_000, 40_000], [40_000, 40_000]],
      [42_100, [40_100, 40_100], [40_000, 40_100]],
      [50_000, [48_000, 48_000], [40_000, 48_000]],
      [42_100, [40_100, 40_100], [40_000, 40_100]],
    ] as const) {
      expect(glides(compared(), t), `at ${t}`).toEqual([first, other]);
    }
    expect(glides(compared({ 'left-play': 'second' }), 42_100)[0]).toEqual([40_000, 40_100]);
    const fast = compared();
    fast.clockRate = 1.5;
    expect(glides(fast, 33_000)).toEqual([
      [46_000, 46_000],
      [40_000, 46_000],
    ]);
  });

  it('is the same after a jump back', () => {
    const value = compared();
    const before = layerAt(value, 20_000);
    layerAt(value, 50_000);
    expect(layerAt(value, 20_000)).toEqual(before);
  });

  it('shows both results where it reads no replay', () => {
    expect(layerAt(compared({ 'left-play': 'second' }, null), 10_000).sides).toEqual([
      { kind: 'result', play: 2 },
      { kind: 'result' },
    ]);
  });

  it('goes through both plays between the frames', () => {
    const only = timeline({
      others: second(5000, 40_000),
      video: [videoTrack('versus-track', [comparison()])],
    });
    const planner = new FramePlanner(input(only, { facts: BOTH }));
    expect(planner.advance(planner.select(50_000), 50_000).reads).toEqual([
      { session: 'replay:-2000', time: 48_000 },
      { session: 'replay:2:-2000', play: 2, time: 40_000 },
    ]);
  });

  it('gives no other element a second play', () => {
    const layers = layersAt(input(compared(), { facts: BOTH }), 23_000);
    const others = layers.filter((layer) => layer.kind === 'element' && layer.clipId !== 'versus');
    expect(others).toHaveLength(2);
    for (const layer of others) expect(layer).not.toHaveProperty('sides');
  });

  it('is of each play, so that what it shows is worked out for both', () => {
    for (const play of [1, 2] as const) {
      const ids = clipsOfPlay(compared(), play).video.flatMap(({ clips }) =>
        clips.map(({ id }) => id),
      );
      expect(ids).toContain('versus');
      expect(ids).toContain(`e${play}`);
      expect(ids).not.toContain(`e${3 - play}`);
    }
  });
});

describe('adding a comparison', () => {
  const add = { op: 'addElement', type: 'comparison', at: 8000 } as const;

  it('is refused where there is one play', () => {
    expect(refused(scenario(), add)).toBe('A comparison needs a second play');
  });

  it('makes a clip of neither play', () => {
    const result = applyEdit(sideBySide(), add, { ...CTX, facts: BOTH });
    if (!result.ok) throw new Error(result.reason);
    expect(problem(result.timeline)).toBeNull();
    const clip = clipOf(result.timeline, result.select![0]!)!;
    expect(clip).toMatchObject({
      type: 'comparison',
      styleId: 'builtin:comparison.arc',
      options: { 'left-play': 'first' },
    });
    expect(clip).not.toHaveProperty('play');
  });
});
