import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { describe, expect, it } from 'vitest';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { elementCategory, elementClipsOf } from '../src/edit/element-look.ts';
import { checkEditTimeline } from '../src/edit/check-edit-timeline.ts';
import { clipEnd } from '../src/edit/clips.ts';
import type { EditTimeline, VideoClip } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { DEFAULT_SKIN_ID } from '../src/library/ids.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { firstProblem } from '../src/field-checks.ts';
import type { LayoutPresetTracks } from '../src/edit/preset-tracks.ts';
import { FACTS, facts } from './edit-fixtures.ts';
import { PROJECT_TRACKS } from './project-fixtures.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';

function rules(change: (rules: TimelineRules) => void = () => {}): TimelineRules {
  const copy = structuredClone(LONG_INTRO_RULES) as TimelineRules;
  change(copy);
  return copy;
}

function build(
  tracks: Readonly<LayoutPresetTracks> = DEFAULT_PRESET_TRACKS,
  options: { rules?: TimelineRules; facts?: PlayFacts } = {},
): EditTimeline {
  const built = buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: options.rules ?? rules(),
    tracks,
    facts: options.facts ?? FACTS,
  });
  // Every time line it builds is a valid one.
  expect(
    firstProblem(() => checkEditTimeline(built, 'timeline', { looks: 'stored', assets: [] })),
  ).toBe(null);
  return built;
}

/** Rules that play the song's preview under the intro cards (not the default). */
const withPreview = (r: TimelineRules): void => {
  r.intro.music = 'preview';
};

/** The cards and the play (and the failure effect) in the order of the video. */
const sequence = (value: EditTimeline): VideoClip[] =>
  ['playfield', 'cards']
    .flatMap((id) => value.video.find((track) => track.id === id)!.clips)
    .sort((a, b) => a.start - b.start);
const span = (clip: VideoClip, rate = 1) => [clip.start, clipEnd(clip, rate)];
const audioTrack = (value: EditTimeline, id: string) => value.audio.find((t) => t.id === id)!;

/** Every link joins clips that start together (the default time line is built that way). */
function expectLinksTogether(value: EditTimeline): void {
  const starts = new Map(
    [...value.video, ...value.audio].flatMap((track) =>
      track.clips.map((clip): [string, number] => [clip.id, clip.start]),
    ),
  );
  for (const link of value.links) {
    expect(link.clips.length, link.id).toBeGreaterThanOrEqual(2);
    for (const id of link.clips) expect(starts.get(id), link.id).toBe(starts.get(link.clips[0]!));
  }
}

describe('buildEditTimeline: the mix and the fades', () => {
  it('starts every fader at 0 dB and every fade off but the music’s, with the master normalised to -14 LUFS', () => {
    const value = build(DEFAULT_PRESET_TRACKS, { rules: rules(withPreview) });
    expect(value.master).toEqual({ volumeDb: 0, normalize: true, targetLufs: -14 });
    for (const track of value.audio) expect(track.volumeDb).toBe(0);
    const clips: { id: string; fadeInMs: number; fadeOutMs: number }[] = [
      ...value.video.flatMap((track) => track.clips),
      ...value.audio.flatMap((track) => track.clips),
    ];
    // The songs follow the transitions of their cards, which do not touch the sound: the first
    // intro card's rises over the dip at its start, the last's falls over the card's fade out, the
    // results song (which carries on from the play) falls over the results card's last. The play's
    // sound rises over the card's fade out before it.
    const faded = new Map([
      ['player-card-music', [500, 0]],
      ['beatmap-card-music', [0, 500]],
      ['results-music', [0, 1000]],
      ['gameplay-audio-1', [500, 0]],
    ]);
    for (const clip of clips) {
      expect([clip.id, clip.fadeInMs, clip.fadeOutMs]).toEqual([
        clip.id,
        ...(faded.get(clip.id) ?? [0, 0]),
      ]);
    }
    for (const link of value.links) expect(link.fadesLinked).toBe(true);
    expect(value.links.length).toBeGreaterThan(2);
  });

  it('writes the mix rules on the sound tracks, the game sound clips and the master', () => {
    const failed = facts({ end: 31_000, failTime: 31_000 });
    const value = build(DEFAULT_PRESET_TRACKS, {
      facts: failed,
      rules: rules((r) => {
        withPreview(r);
        r.mix.gameplay = {
          volumeDb: -3,
          stems: { musicDb: -6, hitsoundsDb: -2, effectsDb: 1.5 },
        };
        r.mix.cardMusic.volumeDb = -9;
        r.mix.master = { volumeDb: 2, normalize: false, targetLufs: -16 };
      }),
    });
    expect(audioTrack(value, 'gameplay-audio').volumeDb).toBe(-3);
    expect(audioTrack(value, 'card-music').volumeDb).toBe(-9);
    const game = audioTrack(value, 'gameplay-audio');
    expect(game.clips.map((clip) => clip.id)).toEqual(['gameplay-audio-1', 'fail-audio']);
    // Every game sound clip, the play's and the failure's, starts at the rules' levels; the track keeps none.
    expect(game).not.toHaveProperty('stems');
    for (const clip of game.clips) {
      expect(clip).toHaveProperty('stems', { musicDb: -6, hitsoundsDb: -2, effectsDb: 1.5 });
    }
    expect(value.master).toEqual({ volumeDb: 2, normalize: false, targetLufs: -16 });
  });

  it('gives each game sound clip stems of its own, not shared with the rules or each other', () => {
    const base = rules();
    const value = build(DEFAULT_PRESET_TRACKS, {
      facts: facts({ end: 31_000, failTime: 31_000 }),
      rules: base,
    });
    const [first, second] = audioTrack(value, 'gameplay-audio').clips;
    if (first?.kind !== 'gameplayAudio' || second?.kind !== 'gameplayAudio') {
      throw new Error('two game sound clips');
    }
    first.stems.musicDb = -5;
    expect(base.mix.gameplay.stems.musicDb).toBe(0);
    expect(second.stems.musicDb).toBe(0);
  });
});

describe('buildEditTimeline', () => {
  it('lays out the cards, the whole play and the results on the cards and playfield tracks', () => {
    const value = build();
    const clips = sequence(value);
    expect(clips.map((clip) => clip.id)).toEqual([
      'player-card',
      'beatmap-card',
      'playfield-1',
      'results',
    ]);
    expect(clips.map((clip) => span(clip))).toEqual([
      [0, 5000],
      [5000, 10_000],
      [10_000, 70_000],
      [70_000, 79_000],
    ]);
    expect(clips[2]).toMatchObject({
      kind: 'playfield',
      inPoint: 1000,
      outPoint: 61_000,
    });
    expect(value.video.find((track) => track.id === 'playfield')!.name).toBe('Playfield');
    expect(value.video.find((track) => track.id === 'cards')!.name).toBe('Cards');
    expect(value.clockRate).toBe(1);
  });

  it('stacks the tracks bottom to top: background, playfield, HUD and widgets, cards, overlays', () => {
    const value = build(PROJECT_TRACKS);
    const ids = value.video.map((track) => track.id);
    const at = (id: string) => ids.indexOf(id);
    expect(ids.slice(0, 2)).toEqual(['background', 'playfield']);
    const first = (group: string) => value.video.findIndex((track) => track.group === group);
    const last = (group: string) =>
      ids.length - 1 - [...value.video].reverse().findIndex((track) => track.group === group);
    expect(first('skin-hud')).toBeGreaterThan(at('playfield'));
    expect(last('widgets')).toBeLessThan(at('cards'));
    expect(first('overlays')).toBeGreaterThan(at('cards'));
    expect(ids.filter((id) => id === 'cards')).toHaveLength(1);
  });

  it('keeps a cards track with no clip when every card is off', () => {
    const value = build(DEFAULT_PRESET_TRACKS, {
      rules: rules((r) => {
        r.intro.playerCard.enabled = false;
        r.intro.beatmapCard.enabled = false;
        r.outro.results.enabled = false;
      }),
    });
    expect(value.video.find((track) => track.id === 'cards')).toMatchObject({
      name: 'Cards',
      clips: [],
    });
  });

  it('leaves out the cards switched off, and their music', () => {
    const value = build(DEFAULT_PRESET_TRACKS, {
      rules: rules((r) => {
        withPreview(r);
        r.intro.playerCard.enabled = false;
        r.outro.results.enabled = false;
      }),
    });
    expect(sequence(value).map((clip) => clip.id)).toEqual(['beatmap-card', 'playfield-1']);
    expect(sequence(value).map((clip) => span(clip))).toEqual([
      [0, 5000],
      [5000, 65_000],
    ]);
    const music = audioTrack(value, 'card-music').clips;
    expect(music.map((clip) => clip.id)).toEqual(['beatmap-card-music']);
    // The first card with music starts the preview.
    expect(music[0]).toMatchObject({ start: 0, inPoint: 30_000, duration: 5000, speed: 'normal' });
    expect(value.links.map((link) => link.id)).toEqual(['link-beatmap-card', 'link-playfield-1']);
  });

  it('plays the failure effect and then the results after a failed play', () => {
    const failed = facts({ end: 31_000, failTime: 31_000 });
    const value = build(DEFAULT_PRESET_TRACKS, { facts: failed, rules: rules(withPreview) });
    const clips = sequence(value);
    expect(clips.map((clip) => clip.id)).toEqual([
      'player-card',
      'beatmap-card',
      'playfield-1',
      'fail',
      'results',
    ]);
    expect(clips[2]).toMatchObject({ inPoint: 1000, outPoint: 31_000 });
    expect(clips[3]).toMatchObject({
      kind: 'fail',
      style: 'classic',
      start: 40_000,
      duration: 1500,
    });
    expect(clips[4]).toMatchObject({
      kind: 'scene',
      scene: 'results',
      start: 41_500,
      duration: 9000,
    });
    const sounds = audioTrack(value, 'gameplay-audio').clips;
    expect(sounds.map((clip) => clip.id)).toEqual(['gameplay-audio-1', 'fail-audio']);
    expect(sounds[1]).toMatchObject({ part: 'fail', start: 40_000, duration: 1500 });
    expect(value.links.find((link) => link.clips.includes('fail'))).toEqual({
      id: 'link-fail',
      clips: ['fail', 'fail-audio'],
      fadesLinked: true,
    });
    expectLinksTogether(value);
  });

  it('has no song under the results of a failed play, whatever the rules’ outro music', () => {
    const failed = facts({ end: 31_000, failTime: 31_000 });
    for (const music of ['continue', 'none'] as const) {
      const value = build(DEFAULT_PRESET_TRACKS, {
        facts: failed,
        rules: rules((r) => {
          withPreview(r);
          r.outro.music = music;
        }),
      });
      expect(audioTrack(value, 'card-music').clips.map((clip) => clip.id)).toEqual([
        'player-card-music',
        'beatmap-card-music',
      ]);
      // The results card is linked to its background only.
      expect(value.links.find((link) => link.clips.includes('results'))?.clips).toEqual([
        'background-results',
        'results',
      ]);
    }
    // The same rules under a passed play do put the song under the results.
    const passed = build(DEFAULT_PRESET_TRACKS, { rules: rules(withPreview) });
    expect(audioTrack(passed, 'card-music').clips.map((clip) => clip.id)).toContain(
      'results-music',
    );
  });

  it('ends a failed play with the failure effect when the results are off, in the rules’ style and length', () => {
    const failed = facts({ end: 31_000, failTime: 31_000 });
    const noResults = build(DEFAULT_PRESET_TRACKS, {
      facts: failed,
      rules: rules((r) => {
        r.outro.results.enabled = false;
        r.failure.style = 'freeze';
        r.failure.effectMs = 2000;
      }),
    });
    expect(sequence(noResults).map((clip) => clip.id)).toEqual([
      'player-card',
      'beatmap-card',
      'playfield-1',
      'fail',
    ]);
    expect(sequence(noResults)[3]).toMatchObject({ style: 'freeze', duration: 2000 });
    expectLinksTogether(noResults);
  });

  it('lays one song clip per card with music, continuing the preview, and links each to its card', () => {
    const value = build(DEFAULT_PRESET_TRACKS, { rules: rules(withPreview) });
    const music = audioTrack(value, 'card-music');
    expect(music.name).toBe('Card music');
    expect(music.clips).toMatchObject([
      { id: 'player-card-music', start: 0, inPoint: 30_000, duration: 5000, speed: 'normal' },
      { id: 'beatmap-card-music', start: 5000, inPoint: 35_000, duration: 5000, speed: 'normal' },
      { id: 'results-music', start: 70_000, inPoint: 61_000, duration: 9000, speed: 'play' },
    ]);
    expect(value.links).toEqual([
      {
        id: 'link-beatmap-card',
        clips: ['background-beatmap-card', 'beatmap-card', 'beatmap-card-music'],
        fadesLinked: true,
      },
      {
        id: 'link-player-card',
        clips: ['background-player-card', 'player-card', 'player-card-music'],
        fadesLinked: true,
      },
      {
        id: 'link-playfield-1',
        clips: ['gameplay-audio-1', 'playfield-1'],
        fadesLinked: true,
      },
      {
        id: 'link-results',
        clips: ['background-results', 'results', 'results-music'],
        fadesLinked: true,
      },
    ]);
    expectLinksTogether(value);
  });

  it('links each card to the background clip under it, whether or not the play passed', () => {
    const backgrounds = (value: EditTimeline) =>
      value.video.find((track) => track.id === 'background')!.clips;
    for (const failTime of [null, 31_000]) {
      const value = build(DEFAULT_PRESET_TRACKS, {
        facts: facts({ end: 31_000, failTime }),
        rules: rules(withPreview),
      });
      const places = new Map(
        value.video.flatMap((track) =>
          track.clips.map((clip): [string, VideoClip] => [clip.id, clip]),
        ),
      );
      for (const card of ['player-card', 'beatmap-card', 'results']) {
        const link = value.links.find((l) => l.clips.includes(card))!;
        const background = places.get(`background-${card}`)!;
        expect(link.clips, `${failTime} ${card}`).toContain(background.id);
        // The linked background covers exactly the card's time.
        expect(span(background)).toEqual(span(places.get(card)!));
      }
      // The gameplay's background is not linked to anything.
      expect(value.links.some((l) => l.clips.includes('background-gameplay'))).toBe(false);
      expect(backgrounds(value).map((clip) => clip.id)).toContain('background-gameplay');
      expectLinksTogether(value);
    }
  });

  it('links the cards that are on and no background of a card that is off', () => {
    const value = build(DEFAULT_PRESET_TRACKS, {
      rules: rules((r) => {
        r.intro.playerCard.enabled = false;
        r.intro.beatmapCard.enabled = false;
        r.outro.results.enabled = false;
      }),
    });
    expect(value.links.map((link) => link.id)).toEqual(['link-playfield-1']);
    const background = value.video.find((track) => track.id === 'background')!;
    expect(background.clips.map((clip) => clip.id)).toEqual(['background-gameplay']);
  });

  it('starts the preview 40 % into the song when the beatmap has no preview point', () => {
    // null, and -1 as osu! files write it.
    for (const previewTime of [null, -1, -500]) {
      const value = build(DEFAULT_PRESET_TRACKS, {
        facts: facts({}, { previewTime }),
        rules: rules(withPreview),
      });
      expect(audioTrack(value, 'card-music').clips[0], String(previewTime)).toMatchObject({
        inPoint: 48_000,
      });
    }
  });

  it('keeps a preview point at 0', () => {
    const value = build(DEFAULT_PRESET_TRACKS, {
      facts: facts({}, { previewTime: 0 }),
      rules: rules(withPreview),
    });
    expect(audioTrack(value, 'card-music').clips[0]).toMatchObject({ inPoint: 0 });
  });

  it('has no music under the intro cards by default, and plays on under the results', () => {
    const value = build();
    expect(audioTrack(value, 'card-music').clips.map((clip) => clip.id)).toEqual(['results-music']);
    expect(value.links.map((link) => link.id)).toEqual([
      'link-beatmap-card',
      'link-player-card',
      'link-playfield-1',
      'link-results',
    ]);
    expect(rules().intro.music).toBe('none');
    expect(rules().outro.music).toBe('continue');
  });

  it('has no card music when the rules have none', () => {
    const value = build(DEFAULT_PRESET_TRACKS, {
      rules: rules((r) => {
        r.intro.music = 'none';
        r.outro.music = 'none';
      }),
    });
    expect(audioTrack(value, 'card-music').clips).toEqual([]);
    // The cards still go with the background under them.
    expect(value.links.map((link) => link.id)).toEqual([
      'link-beatmap-card',
      'link-player-card',
      'link-playfield-1',
      'link-results',
    ]);
  });

  it('pairs the play with its gameplay audio: same time and range', () => {
    const value = build();
    const sounds = audioTrack(value, 'gameplay-audio');
    expect(sounds.name).toBe('Gameplay audio');
    expect(sounds.clips).toEqual([
      {
        id: 'gameplay-audio-1',
        kind: 'gameplayAudio',
        start: 10_000,
        disabled: false,
        name: null,
        gainDb: 0,
        // Rises as the intro card fades out before it.
        fadeInMs: 500,
        fadeOutMs: 0,
        volume: [],
        stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 },
        ignoreBeatmapHitsounds: false,
        // The skin whose sounds it plays: a copy of the playfield's.
        skinId: DEFAULT_SKIN_ID,
        part: 'play',
        inPoint: 1000,
        outPoint: 61_000,
      },
    ]);
  });

  it('gives each element of the preset a track over the play, reading the replay from the playfield', () => {
    const value = build();
    const saved = DEFAULT_PRESET_TRACKS.video.filter((track) => 'clips' in track);
    const structure = ['background', 'playfield', 'cards'];
    const tracks = value.video.filter((track) => !structure.includes(track.id));
    expect(tracks.map((track) => track.id)).toEqual(saved.map((track) => track.id));
    // The background is at the bottom and the playfield over it.
    expect(value.video.slice(0, 2).map((track) => track.id)).toEqual(['background', 'playfield']);
    for (const track of tracks) {
      const clip = track.clips[0]!;
      // The skip button and the countdown are cut to the times the play shows them (none here).
      if (clip.kind === 'element' && (clip.type === 'skip' || clip.type === 'countdown')) continue;
      expect(track.clips).toHaveLength(1);
      expect(clip).toMatchObject({
        kind: 'element',
        start: 10_000,
        duration: 60_000,
        media: { inPoint: 0, speed: 1 },
      });
    }
    const pp = tracks.find((track) => track.id === 'pp')!;
    expect(pp.name).toBe('pp counter');
    expect(pp.clips[0]!.transform.rect).toEqual({ x: 1710, y: 134, width: 190, height: 40 });
  });

  it('ends every element clip where the play ends, and not over the failure effect', () => {
    const failed = facts({ end: 31_000, failTime: 31_000 });
    const value = build(DEFAULT_PRESET_TRACKS, { facts: failed });
    for (const clip of elementClipsOf(value)) {
      expect(clip.start + clip.duration, clip.id).toBeLessThanOrEqual(40_000);
    }
    const leaderboard = elementClipsOf(value).find((clip) => clip.type === 'leaderboard')!;
    expect(span(leaderboard)).toEqual([10_000, 40_000]);
  });

  it('puts element tracks in category folders only when a category has two tracks or more', () => {
    const value = build();
    const byGroup = (id: string) => value.video.filter((track) => track.group === id);
    const clips = elementClipsOf(value);
    const skin = clips.filter((c) => elementCategory(c) === 'skinHud');
    const widgets = clips.filter((c) => elementCategory(c) === 'widgets');
    expect(skin.length).toBeGreaterThanOrEqual(2);
    expect(widgets.length).toBeGreaterThanOrEqual(2);
    expect(value.groups.map((group) => [group.id, group.name, group.collapsed])).toEqual([
      ['skin-hud', 'Skin HUD', true],
      ['widgets', 'Widgets', true],
    ]);
    expect(byGroup('skin-hud').map((t) => t.clips[0]!.id)).toEqual(skin.map((c) => c.id));
    expect(byGroup('widgets').map((t) => t.clips[0]!.id)).toEqual(widgets.map((c) => c.id));
    // A group is a folder: an id, a kind, a name and whether it is collapsed.
    expect(Object.keys(value.groups[0]!).sort()).toEqual(['collapsed', 'id', 'kind', 'name']);
  });

  it('builds at the play’s rate: gameplay lasts its range over the rate, and linked clips start together', () => {
    const fast = facts({ clockRate: 1.5 });
    const value = build(DEFAULT_PRESET_TRACKS, { facts: fast });
    expect(value.clockRate).toBe(1.5);
    const gameplay = sequence(value)[2]!;
    expect(span(gameplay, 1.5)).toEqual([10_000, 50_000]);
    expect(sequence(value)[3]!.start).toBe(50_000);
    expectLinksTogether(value);
  });

  it('has only the elements of the preset', () => {
    const value = build();
    const shown = new Set(elementClipsOf(value).map((clip) => clip.type));
    expect(shown.has('stars')).toBe(false);
    expect(shown.has('keys')).toBe(true);
  });

  it('refuses a play too short to show', () => {
    expect(() => build(DEFAULT_PRESET_TRACKS, { facts: facts({ end: 1200 }) })).toThrow(RangeError);
  });

  it('builds the same time line from the same input, and it survives JSON', () => {
    const one = build();
    const two = build();
    expect(two).toStrictEqual(one);
    expect(JSON.parse(JSON.stringify(one))).toStrictEqual(one);
  });

  it('builds a valid time line for every combination of rules, and keeps it valid when fitted', () => {
    const cards = [true, false];
    const music = ['preview', 'none'] as const;
    const rates = [0.75, 1, 1.5];
    const previews = [30_000, -1, null];
    let built = 0;
    for (const failed of [false, true]) {
      for (const on of cards) {
        for (const withMusic of music) {
          for (const rate of rates) {
            for (const previewTime of previews) {
              const play = failed
                ? { end: 31_000, failTime: 31_000, clockRate: rate }
                : { clockRate: rate };
              const value = buildEditTimeline({
                cards: builtinSceneChoices(),
                rules: rules((r) => {
                  r.intro.playerCard.enabled = on;
                  r.intro.beatmapCard.enabled = on;
                  r.outro.results.enabled = on;
                  r.intro.music = withMusic;
                  r.outro.music = withMusic === 'preview' ? 'continue' : 'none';
                }),
                tracks: DEFAULT_PRESET_TRACKS,
                facts: facts(play, { previewTime }),
              });
              const label = JSON.stringify({ failed, on, withMusic, rate, previewTime });
              const context = { looks: 'stored' as const, assets: [] };
              const check = (timeline: EditTimeline) =>
                firstProblem(() => checkEditTimeline(timeline, 'timeline', context));
              expect(check(value), label).toBe(null);
              expectLinksTogether(value);
              // The same time line cut for another play: another rate, a later start, and
              // the failure switched.
              const other = facts(
                {
                  start: 3000,
                  end: failed ? 45_000 : 33_000,
                  failTime: failed ? null : 33_000,
                  clockRate: rate === 1 ? 1.5 : 1,
                },
                { previewTime },
              );
              const fitted = fitTimelineToPlay(value, other);
              expect(check(fitted), label).toBe(null);
              built++;
            }
          }
        }
      }
    }
    expect(built).toBe(2 * 2 * 2 * 3 * 3);
  });
});
