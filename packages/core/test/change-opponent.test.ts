import { describe, expect, it } from 'vitest';
import { random } from '../../../test-support/random.ts';
import { beatmapVideoSpan } from '../src/edit/beatmap-video.ts';
import { DEFAULT_BACKGROUNDS } from '../src/edit/build-timeline.ts';
import { withOpponent } from '../src/edit/change-opponent.ts';
import type { OpponentChange } from '../src/edit/change-opponent.ts';
import type { BuildTwoPlaysInput } from '../src/edit/build-two-plays.ts';
import { clipEnd, clipPlaces } from '../src/edit/clips.ts';
import type {
  AudioTrack,
  EditTimeline,
  PlayfieldClip,
  VideoClip,
} from '../src/edit/edit-timeline.ts';
import { elementClipsOf } from '../src/edit/element-look.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { extentOf } from '../src/edit/plays.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { builtinLayoutPresetById } from '../src/layout-presets/builtin-two-plays-presets.ts';
import { firstLooksOf } from '../src/edit/card-look.ts';
import { CLIP_FILE, element, facts, media, videoTrack } from './edit-fixtures.ts';
import { CTX, ok, problemOf, refused, scenario } from './edit-ops-fixtures.ts';
import { newVideo, twoPlays } from './two-plays-fixtures.ts';
import { problemWithPlays, randomRound } from './two-plays-random.ts';

const playsAt = (clockRate: number) => ({
  same: facts({ clockRate }),
  shorter: facts({ end: 50_000, clockRate }),
  longer: facts({ end: 70_000, clockRate }),
  later: facts({ start: 4000, clockRate }),
  earlier: facts({ start: 0, clockRate }),
  fails: facts({ end: 40_000, failTime: 40_000, clockRate }),
  failsSoon: facts({ end: 9000, failTime: 9000, clockRate }),
  failsLast: facts({ end: 70_000, failTime: 70_000, clockRate }),
});
const PLAYS = playsAt(1);
const FIRST = PLAYS.same;
type Kind = keyof typeof PLAYS;
const KINDS = Object.keys(PLAYS) as Kind[];
const CARDS = firstLooksOf(builtinLayoutPresetById('builtin:arc-of-two')!.parts.scenes);
const OTHER = { kind: 'replay', hash: 'c'.repeat(32) } as const;
const NAMES = { was: ['Made Up', 'Invented'], now: ['Made Up', 'Nobody'] } as const;

const STORYBOARD = {
  back: true,
  front: true,
  samples: [{ time: 5000, path: 'a.wav', volume: 100, layer: 'background' }],
};
const VIDEO_MS = 62_000;
const LENGTHS = new Map([[CLIP_FILE.sha256, VIDEO_MS]]);

/** A new video with the beatmap's storyboard and its video, as the settings put them in. */
function withBeatmapMedia(
  first: PlayFacts,
  other: PlayFacts,
  offsetMs: number,
  input = {},
): EditTimeline {
  const plays = twoPlays({ ...first, storyboard: STORYBOARD }, other);
  const placed = ok(
    newVideo(first, other, input),
    {
      op: 'placeMedia',
      item: { kind: 'project', item: 'storyboard' },
      at: 0,
      track: null,
      params: {
        rules: DEFAULT_TIMELINE_RULES,
        cards: builtinSceneChoices(),
        gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
      },
    },
    { ...CTX, facts: plays },
  ).timeline;
  const { start, inPoint, speed, duration } = beatmapVideoSpan(placed, {
    offsetMs,
    lengthMs: VIDEO_MS,
  })!;
  const clip = element('beatmap-video-clip', 'video', start, duration, {
    media: { inPoint, speed },
  });
  const track = { ...videoTrack('beatmap-video', [clip]), beatmapVideo: true as const };
  placed.video.splice(1, 0, track);
  return placed;
}

const change = (was: Kind, now: Kind, more: Partial<OpponentChange> = {}): OpponentChange => ({
  replay: OTHER,
  facts: { was: twoPlays(FIRST, PLAYS[was]), now: twoPlays(FIRST, PLAYS[now]) },
  names: NAMES,
  rules: DEFAULT_TIMELINE_RULES,
  files: { styles: CTX.styles, mediaLengths: LENGTHS },
  ...more,
});
const editedAs = (was: Kind, edits: readonly TimelineEdit[]): EditTimeline =>
  edits.reduce(
    (video, edit) => ok(video, edit, { ...CTX, facts: twoPlays(FIRST, PLAYS[was]) }).timeline,
    newVideo(FIRST, PLAYS[was]),
  );
const videosOf = (timeline: EditTimeline) =>
  elementClipsOf(timeline).filter(({ id }) => id === 'beatmap-video-clip');
/** Without the last digits, which depend on the order the times were added up in. */
const rounded = (timeline: EditTimeline): unknown =>
  JSON.parse(
    JSON.stringify(timeline, (_, value: unknown) =>
      typeof value === 'number' ? Number(value.toFixed(6)) : value,
    ),
  );
const clipOf = (timeline: EditTimeline, id: string) => clipPlaces(timeline).get(id)!.clip;

describe('another opponent', () => {
  it.each(
    (['same', 'fails', 'failsLast'] as const).flatMap((first) =>
      [
        { name: 'horizontal', layout: {}, clockRate: 1 },
        { name: 'vertical', layout: { shape: 'vertical' }, clockRate: 1 },
        { name: 'the second left', layout: { left: 2 }, clockRate: 1 },
        { name: 'horizontal', layout: {}, clockRate: 1.5 },
        { name: 'with cards', layout: { cards: CARDS }, clockRate: 1 },
        {
          name: 'vertical with cards',
          layout: { cards: CARDS, shape: 'vertical', left: 2 },
          clockRate: 1.5,
        },
      ].map((video) => ({ first, ...video }) as const),
    ),
  )(
    'gives a video nobody edited what a new one has: the first $first, $name, $clockRate×',
    ({ first, layout, clockRate }) => {
      const plays = playsAt(clockRate);
      const input = layout as Partial<BuildTwoPlaysInput>;
      for (const was of KINDS) {
        const video = newVideo(plays[first], plays[was], input);
        const before = structuredClone(video);
        for (const now of KINDS) {
          const changed = withOpponent(
            video,
            change(was, now, {
              facts: {
                was: twoPlays(plays[first], plays[was]),
                now: twoPlays(plays[first], plays[now]),
              },
            }),
          );
          const fresh = { ...input, players: NAMES.now, second: OTHER };
          expect(problemOf(changed), `${was} to ${now}`).toBeNull();
          expect(rounded(changed), `${was} to ${now}`).toEqual(
            rounded(newVideo(plays[first], plays[now], fresh)),
          );
        }
        expect(video).toEqual(before);
      }
    },
  );

  it.each(['same', 'fails'] as const)(
    'lasts as long as a new one with the storyboard and the video of the beatmap: the first %s',
    (first) => {
      for (const [clockRate, offsetMs] of [
        [1, 0],
        [1.5, 0],
        [1, -500],
        [1, 2500],
        [1, 500],
      ] as const) {
        const plays = playsAt(clockRate);
        for (const was of KINDS) {
          const video = withBeatmapMedia(plays[first], plays[was], offsetMs);
          expect(problemOf(video)).toBeNull();
          for (const now of KINDS) {
            const facts = {
              was: twoPlays(plays[first], plays[was]),
              now: twoPlays(plays[first], plays[now]),
            };
            const fresh = { players: NAMES.now, second: OTHER };
            expect(
              withOpponent(video, change(was, now, { facts })),
              `${was} to ${now}, ${clockRate}×, video from ${offsetMs}`,
            ).toEqual(withBeatmapMedia(plays[first], plays[now], offsetMs, fresh));
          }
        }
      }
    },
  );

  it.each([
    { effectMs: 3000, out: { kind: 'dipToBlack', durationMs: 900 } },
    { effectMs: 1000, out: null },
  ] satisfies TimelineRules['failure'][])(
    'fails as the settings say: $effectMs ms, out $out',
    (failure) => {
      const rules = { ...DEFAULT_TIMELINE_RULES, failure };
      for (const first of ['same', 'fails'] as const) {
        const facts = {
          was: twoPlays(PLAYS[first], PLAYS.same),
          now: twoPlays(PLAYS[first], PLAYS.failsLast),
        };
        expect(
          withOpponent(
            newVideo(PLAYS[first], PLAYS.same, { rules }),
            change('same', 'failsLast', { facts, rules }),
          ),
        ).toEqual(
          newVideo(PLAYS[first], PLAYS.failsLast, { rules, players: NAMES.now, second: OTHER }),
        );
      }
    },
  );

  it('keeps places, looks, skins, sounds and names of the user', () => {
    const edits: TimelineEdit[] = [
      { op: 'swapSides' },
      { op: 'setClipSkin', clips: ['playfield-2', 'gameplay-audio-2'], skinId: 'builtin:neon' },
      { op: 'setLook', clips: ['player-info-2-clip'], option: { key: 'avatar', value: false } },
      { op: 'setProperty', clip: 'accuracy-2-clip', property: 'opacity', value: 0.5, at: null },
      { op: 'setGroup', group: 'player-2', patch: { name: 'The champion' } },
      { op: 'setTrack', track: 'playfield-of-2', patch: { name: 'Mine' } },
    ];
    const video = editedAs('same', edits);
    const changed = withOpponent(video, change('same', 'same'));
    const expected = structuredClone(video);
    expected.others![0]!.replay = OTHER;
    expected.audio.find(({ id }) => id === 'gameplay-audio-of-2')!.name = 'Gameplay audio · Nobody';
    expect(changed).toEqual(expected);
  });

  it('puts the failure of the new play where and as the user has its picture', () => {
    const video = editedAs('same', [
      { op: 'setClipSkin', clips: ['playfield-2', 'gameplay-audio-2'], skinId: 'builtin:neon' },
      { op: 'setProperty', clip: 'playfield-2', property: 'scale', value: 0.5, at: 1000 },
      { op: 'setProperty', clip: 'playfield-2', property: 'scale', value: 0.7, at: 3000 },
    ]);
    const rect = { x: 960, y: 40, width: 640, height: 480 };
    (clipOf(video, 'playfield-2') as PlayfieldClip).transform.rect = rect;
    const changed = withOpponent(video, change('same', 'fails'));
    const field = clipOf(changed, 'playfield-2') as PlayfieldClip;
    expect(clipOf(changed, 'fail-2')).toMatchObject({
      play: 2,
      start: 39_000,
      look: field.look,
      transform: { rect, scale: { value: 0.7, keys: [] } },
    });
    expect(clipOf(changed, 'fail-audio-2')).toMatchObject({ play: 2, skinId: 'builtin:neon' });
  });

  it('gives no failure back that the user deleted, and none after a picture they cut', () => {
    const without = editedAs('fails', [{ op: 'delete', clips: ['fail-2'], alone: false }]);
    expect(clipPlaces(withOpponent(without, change('fails', 'failsSoon'))).has('fail-2')).toBe(
      false,
    );
    const cut = editedAs('same', [
      { op: 'trim', clips: ['playfield-2'], edge: 'end', to: 20_000, alone: true },
    ]);
    const changed = withOpponent(cut, change('same', 'fails'));
    expect(clipPlaces(changed).has('fail-2')).toBe(false);
    expect(clipOf(changed, 'playfield-2')).toEqual(clipOf(cut, 'playfield-2'));
  });

  it('leaves a background and a song name the user cut as they are', () => {
    const cut = editedAs('longer', [
      { op: 'trim', clips: ['background-gameplay'], edge: 'end', to: 30_000, alone: true },
      { op: 'trim', clips: ['map-info-clip'], edge: 'end', to: 30_000, alone: true },
    ]);
    const changed = withOpponent(cut, change('longer', 'fails'));
    for (const id of ['background-gameplay', 'map-info-clip']) {
      expect(clipOf(changed, id)).toEqual(clipOf(cut, id));
    }
  });

  it('moves the results and the fades the cards gave, and none of the user', () => {
    const made = (edits: readonly TimelineEdit[]) =>
      edits.reduce(
        (video, edit) => ok(video, edit, { ...CTX, facts: twoPlays(FIRST, PLAYS.longer) }).timeline,
        newVideo(FIRST, PLAYS.longer, { cards: CARDS }),
      );
    const later = made([{ op: 'move', clips: ['results'], delta: 4000, alone: false }]);
    const gap = clipOf(later, 'results').start - clipEnd(clipOf(later, 'playfield-2'), 1);
    expect(gap).toBe(4000);
    const moved = withOpponent(later, change('longer', 'fails'));
    expect(problemOf(moved)).toBeNull();
    expect(clipOf(moved, 'results').start).toBe(clipEnd(clipOf(moved, 'playfield-1'), 1) + gap);

    const video = made([]);
    const fields = video.video.find(({ clips }) => clips.some(({ id }) => id === 'playfield-2'))!;
    const fade = fields.transitions.find(({ at }) => at.edge === 'end')!;
    fade.durationMs = 900;
    const other = withOpponent(video, change('longer', 'shorter'));
    const kept = other.video.flatMap(({ transitions }) => transitions);
    expect(kept.filter(({ id }) => id === fade.id)).toEqual([fade]);
  });

  it('stops the background at the clip after it', () => {
    const video = newVideo(FIRST, PLAYS.longer);
    const { clips } = video.video.find(({ id }) => id === 'background')!;
    const last = clips.at(-1)!;
    clips.push({ ...structuredClone(last), id: 'after', start: clipEnd(last, 1) } as VideoClip);
    expect(problemOf(video)).toBeNull();
    const changed = withOpponent(video, change('longer', 'failsLast'));
    expect(problemOf(changed)).toBeNull();
    expect(clipOf(changed, last.id)).toEqual(last);
  });

  it('reads no file past its end, whatever was done to the pictures of the plays', () => {
    const next = random(574);
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    let shortened = 0;
    for (let round = 0; round < 1500; round++) {
      const [first, was, now] = [pick(KINDS), pick(KINDS), pick(KINDS)];
      const facts = {
        was: twoPlays(PLAYS[first], PLAYS[was]),
        now: twoPlays(PLAYS[first], PLAYS[now]),
      };
      let video = withBeatmapMedia(PLAYS[first], PLAYS[was], pick([0, -500, 2500, 500]), {
        ...(next() < 0.5 && { cards: CARDS }),
      });
      const results = clipPlaces(video).has('results') ? ['results', 'results-music'] : [];
      for (const id of ['playfield-1', ...(next() < 0.3 ? ['playfield-2', ...results] : [])]) {
        if (!clipPlaces(video).has(id)) continue;
        const clips = [id];
        const { start } = clipOf(video, id);
        const to = start + 500 + Math.floor(next() * 80) * 100;
        const edit = pick<TimelineEdit>([
          { op: 'trim', clips, edge: 'start', to, alone: true },
          { op: 'trim', clips, edge: 'end', to, alone: true },
          { op: 'setEnabled', clips, enabled: false, alone: true },
          { op: 'delete', clips, alone: true },
        ]);
        const done = applyEdit(video, edit, { ...CTX, facts: facts.was });
        if (done.ok) video = done.timeline;
      }
      const [before] = videosOf(video);
      const changed = withOpponent(video, change(was, now, { facts }));
      const what = `round ${round}: ${first}, ${was} to ${now}`;
      expect(problemOf(changed), what).toBeNull();
      for (const clip of videosOf(changed)) {
        const end = clip.media.inPoint + clip.duration * clip.media.speed;
        expect(end, what).toBeLessThanOrEqual(VIDEO_MS + 0.01);
        if (Math.abs(end - VIDEO_MS) < 0.01 && clip.duration < before!.duration) shortened++;
      }
    }
    expect(shortened).toBeGreaterThan(0);
  });

  it.each<[string, (track: AudioTrack) => AudioTrack]>([
    ['a volume of its own', (track) => ({ ...track, volumeDb: -6 })],
    [
      'a sound of the user on it',
      (track) => ({ ...track, clips: [...track.clips, media('mine', 80_000, 1000)] }),
    ],
  ])('keeps the track of the failure sound when it has %s', (_, edit) => {
    const facts = {
      was: twoPlays(PLAYS.fails, PLAYS.longer),
      now: twoPlays(PLAYS.fails, PLAYS.failsSoon),
    };
    const video = newVideo(PLAYS.fails, PLAYS.longer);
    const soundTracks = ({ audio }: EditTimeline) =>
      audio.filter(({ clips }) => clips.some(({ id }) => id === 'fail-audio' || id === 'mine'));
    const [own] = soundTracks(video);
    expect(own!.clips).toHaveLength(1);
    const opponent = change('longer', 'failsSoon', { facts });
    const joined = soundTracks(withOpponent(video, opponent));
    expect(joined.map(({ clips }) => clips.length)).toEqual([2]);
    Object.assign(own!, edit(own!));
    const [kept, ...rest] = soundTracks(withOpponent(video, opponent));
    expect(rest).toEqual([]);
    expect({ ...kept, clips: [] }).toEqual({ ...own, clips: [] });
    expect(kept!.clips.map(({ id }) => id)).toEqual(own!.clips.map(({ id }) => id));
  });

  it('leaves the last frame of the file as long as the user held it', () => {
    const video = withBeatmapMedia(FIRST, PLAYS.same, 0);
    videosOf(video)[0]!.duration += 5000;
    const held = videosOf(video)[0]!;
    expect(held.media.inPoint + held.duration).toBeGreaterThan(VIDEO_MS);
    expect(videosOf(withOpponent(video, change('same', 'shorter')))).toEqual([held]);
  });

  it.each(['a picture on black after the plays', 'results moved later'])(
    'ends the video of the beatmap with the plays, its file over before them, with %s',
    (ending) => {
      const [first, length] = [facts({ end: 30_000 }), 50_000];
      const plays = { was: twoPlays(first, PLAYS.same), now: twoPlays(first, first) };
      const hasResults = ending === 'results moved later';
      const made = withBeatmapMedia(first, PLAYS.same, 0, { ...(hasResults && { cards: CARDS }) });
      const [clip] = videosOf(made);
      clip!.duration = length - clip!.media.inPoint;
      const files = { styles: CTX.styles, mediaLengths: new Map([[CLIP_FILE.sha256, length]]) };
      const later: TimelineEdit = { op: 'move', clips: ['results'], delta: 5000, alone: false };
      const video = hasResults
        ? ok(made, later, { ...CTX, ...files, facts: plays.was }).timeline
        : made;
      const over = clipEnd(clipOf(video, 'playfield-2'), 1);
      const own = element('own', 'image', over, 10_000, { replay: null });
      if (!hasResults) video.video.push(videoTrack('own-track', [own]));
      expect(clipEnd(videosOf(video)[0]!, 1)).toBeLessThan(over);
      const changed = withOpponent(video, change('same', 'same', { facts: plays, files }));
      const end = clipEnd(clipOf(changed, 'playfield-2'), 1);
      expect(clipEnd(videosOf(changed)[0]!, 1)).toBe(end);
    },
  );

  it('takes the video of the beatmap away when its file is over before the plays start', () => {
    const length = 3500;
    const edit: TimelineEdit = { op: 'delete', clips: ['playfield-1'], alone: true };
    const context = { ...CTX, facts: twoPlays(FIRST, PLAYS.same) };
    const video = ok(withBeatmapMedia(FIRST, PLAYS.same, 0), edit, context).timeline;
    const [clip] = videosOf(video);
    clip!.duration = length - clip!.media.inPoint;
    const files = { styles: CTX.styles, mediaLengths: new Map([[CLIP_FILE.sha256, length]]) };
    const changed = withOpponent(video, change('same', 'later', { files }));
    expect(problemOf(changed)).toBeNull();
    expect(videosOf(changed)).toEqual([]);
  });

  it('is one edit, refused in a video of one play', () => {
    const { replay, names, rules } = change('same', 'fails');
    const edit = { op: 'setOpponent', replay, names, rules, facts: PLAYS.fails } as const;
    const video = newVideo(FIRST, PLAYS.same);
    const done = ok(video, edit, { ...CTX, facts: twoPlays(FIRST, PLAYS.same) });
    expect(done.timeline).toEqual(withOpponent(video, change('same', 'fails')));
    expect(done.label).toBe('Change Invented');
    expect(refused(scenario(), edit)).toContain('two plays');
    const long = { ...edit, facts: PLAYS.longer };
    const withVideo = withBeatmapMedia(FIRST, PLAYS.same, 0);
    const ctx = { ...CTX, facts: twoPlays(FIRST, PLAYS.same), mediaLengths: LENGTHS };
    expect(ok(withVideo, long, ctx).timeline).toEqual(
      withOpponent(withVideo, change('same', 'longer')),
    );
  });

  it('names two plays of one player anew, both of them', () => {
    const names = {
      was: ['Made Up', 'Invented'],
      now: ['Made Up · HD', 'Made Up · HR'],
    } as const;
    const changed = withOpponent(newVideo(FIRST, PLAYS.same), change('same', 'same', { names }));
    expect(changed.groups.map(({ name }) => name)).toEqual(names.now);
    const back = withOpponent(
      changed,
      change('same', 'same', { names: { was: names.now, now: names.was } }),
    );
    expect(back.groups.map(({ name }) => name)).toEqual(names.was);
  });

  it('gives a sound time line whatever was done to the video', () => {
    const next = random(2207);
    for (let round = 0; round < 400; round++) {
      const { value, now } = randomRound(next);
      const failTime = (end: number): number | null => (next() < 0.5 ? end : null);
      const factsNow = (range: { start: number; end: number }) =>
        facts({ ...range, failTime: failTime(range.end), clockRate: value.clockRate });
      const first = factsNow(value.playExtent);
      const { start, end } = now.others[0]!.facts.play;
      const changed = withOpponent(value, {
        ...change('same', 'same'),
        facts: {
          was: twoPlays(first, factsNow(extentOf(value, 2))),
          now: twoPlays(first, factsNow({ start, end })),
        },
      });
      expect(problemWithPlays(changed), `round ${round}`).toBeNull();
    }
  });
});
