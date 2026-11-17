import { describe, expect, it } from 'vitest';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import { elementCategory } from '../src/edit/element-tracks.ts';
import { checkEditTimeline } from '../src/edit/check-edit-timeline.ts';
import { clipEnd } from '../src/edit/clips.ts';
import type { EditTimeline, VideoClip } from '../src/edit/edit-timeline.ts';
import { fitTimelineToPlay } from '../src/edit/fit-play.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { firstProblem } from '../src/field-checks.ts';
import { defaultLayout } from '../src/layout/layout.ts';
import type { VideoLayout } from '../src/layout/layout.ts';
import { FACTS, addedElement, facts, layoutWithMedia } from './edit-fixtures.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';

function rules(change: (rules: TimelineRules) => void = () => {}): TimelineRules {
  const copy = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
  change(copy);
  return copy;
}

function build(
  layout: VideoLayout = defaultLayout(),
  options: { rules?: TimelineRules; facts?: PlayFacts } = {},
): EditTimeline {
  const built = buildEditTimeline({
    rules: options.rules ?? rules(),
    layout,
    tracks: null,
    facts: options.facts ?? FACTS,
  });
  // Every time line it builds is a valid one.
  expect(firstProblem(() => checkEditTimeline(built, 'timeline', { layout, assets: [] }))).toBe(
    null,
  );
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
    const value = build(layoutWithMedia(), { rules: rules(withPreview) });
    expect(value.master).toEqual({ volumeDb: 0, normalize: true, targetLufs: -14 });
    for (const track of value.audio) expect(track.volumeDb).toBe(0);
    const clips: { id: string; fadeInMs: number; fadeOutMs: number }[] = [
      ...value.video.flatMap((track) => track.clips),
      ...value.audio.flatMap((track) => track.clips),
    ];
    // The songs follow the transitions of their cards, which do not touch the sound: the first
    // intro card's rises over the dip at its start, the last's falls over the card's fade out, the
    // results song rises and falls over the results card's two.
    const faded = new Map([
      ['player-card-music', [500, 0]],
      ['beatmap-card-music', [0, 1000]],
      ['results-music', [1000, 1000]],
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
    const value = build(defaultLayout(), {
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
    const game = audioTrack(value, 'gameplay-audio').clips;
    expect(game.map((clip) => clip.id)).toEqual(['gameplay-audio-1', 'fail-audio']);
    for (const clip of game) {
      expect(clip).toMatchObject({ stems: { musicDb: -6, hitsoundsDb: -2, effectsDb: 1.5 } });
    }
    expect(value.master).toEqual({ volumeDb: 2, normalize: false, targetLufs: -16 });
  });

  it('gives each game sound clip stems of its own, not shared with the rules', () => {
    const base = rules();
    const value = build(defaultLayout(), { rules: base });
    const [first] = audioTrack(value, 'gameplay-audio').clips;
    if (first?.kind !== 'gameplayAudio') throw new Error('expected game sound');
    first.stems.musicDb = -5;
    expect(base.mix.gameplay.stems.musicDb).toBe(0);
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
    const value = build(layoutWithMedia());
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
    const value = build(defaultLayout(), {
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

  it('cuts an element in the scenes of the play and of the results where its data changes', () => {
    const layout = defaultLayout();
    layout.elements.push(
      addedElement('custom-both', 'text', { scenes: ['gameplay', 'results'] }),
      addedElement('custom-picture', 'image', { scenes: ['gameplay', 'results'] }),
    );
    const value = build(layout);
    const clipsOf = (id: string) =>
      value.video.flatMap((t) => t.clips).filter((c) => c.kind === 'element' && c.elementId === id);
    // A text reads the replay over the play and the result over the card.
    expect(
      clipsOf('custom-both').map((clip) => [span(clip), clip.kind === 'element' && clip.replay]),
    ).toEqual([
      [[10_000, 70_000], { inPoint: 1000 }],
      [[70_000, 79_000], null],
    ]);
    // A picture reads nothing: one clip across, as the file keeps playing.
    expect(clipsOf('custom-picture').map((clip) => span(clip))).toEqual([[10_000, 79_000]]);
  });

  it('leaves out the cards switched off, and their music', () => {
    const value = build(defaultLayout(), {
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
    const value = build(defaultLayout(), { facts: failed, rules: rules(withPreview) });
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
      const value = build(defaultLayout(), {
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
    const passed = build(defaultLayout(), { rules: rules(withPreview) });
    expect(audioTrack(passed, 'card-music').clips.map((clip) => clip.id)).toContain(
      'results-music',
    );
  });

  it('ends a failed play with the failure effect when the results are off, in the rules’ style and length', () => {
    const failed = facts({ end: 31_000, failTime: 31_000 });
    const noResults = build(defaultLayout(), {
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
    const value = build(defaultLayout(), { rules: rules(withPreview) });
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
      const value = build(defaultLayout(), {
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
    const value = build(defaultLayout(), {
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
      const value = build(defaultLayout(), {
        facts: facts({}, { previewTime }),
        rules: rules(withPreview),
      });
      expect(audioTrack(value, 'card-music').clips[0], String(previewTime)).toMatchObject({
        inPoint: 48_000,
      });
    }
  });

  it('keeps a preview point at 0', () => {
    const value = build(defaultLayout(), {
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
    const value = build(defaultLayout(), {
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
        fadeInMs: 0,
        fadeOutMs: 0,
        volume: [],
        stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 },
        part: 'play',
        inPoint: 1000,
        outPoint: 61_000,
      },
    ]);
  });

  it('gives each shown element a track over the clips of its scenes, reading the replay from the playfield', () => {
    const layout = defaultLayout();
    const value = build(layout);
    const shown = layout.elements.filter((e) => e.visible && e.type !== 'playfield');
    const structure = ['background', 'playfield', 'cards'];
    const tracks = value.video.filter((track) => !structure.includes(track.id));
    expect(tracks).toHaveLength(shown.length);
    // The background is at the bottom and the playfield over it: the playfield is the layout's
    // first element.
    expect(value.video.slice(0, 2).map((track) => track.id)).toEqual(['background', 'playfield']);
    for (const track of tracks) {
      expect(track.clips).toHaveLength(1);
      expect(track.clips[0]).toMatchObject({
        kind: 'element',
        start: 10_000,
        duration: 60_000,
        replay: { inPoint: 1000 },
        media: { inPoint: 0, speed: 1 },
      });
    }
    const pp = tracks.find(
      (track) => track.clips[0]!.kind === 'element' && track.clips[0]!.elementId === 'pp',
    )!;
    expect(pp.name).toBe('pp counter');
    const ppElement = layout.elements.find((e) => e.id === 'pp')!;
    expect(pp.clips[0]!.transform.rect).toEqual(ppElement.rect);
  });

  it('joins an element’s touching scenes into one clip and leaves gaps between apart', () => {
    const layout = defaultLayout();
    layout.elements.push(
      addedElement('custom-intro', 'text', { scenes: ['playerCard', 'beatmapCard'] }),
      addedElement('custom-both', 'text', { scenes: ['playerCard', 'gameplay'] }),
    );
    const failed = facts({ end: 31_000, failTime: 31_000 });
    const value = build(layout, { facts: failed });
    const clipsOf = (id: string) =>
      value.video.flatMap((t) => t.clips).filter((c) => c.kind === 'element' && c.elementId === id);
    expect(clipsOf('custom-intro').map((clip) => span(clip))).toEqual([[0, 10_000]]);
    expect(clipsOf('custom-both').map((clip) => span(clip))).toEqual([
      [0, 5000],
      [10_000, 40_000],
    ]);
    // The leaderboard of the default layout shows only in the gameplay: never over the failure effect.
    expect(clipsOf('leaderboard').map((clip) => span(clip))).toEqual([[10_000, 40_000]]);
  });

  it('puts elements before the playfield under the playfield track, out of any group', () => {
    const layout = defaultLayout();
    layout.elements.unshift(
      addedElement('custom-back', 'image'),
      addedElement('custom-back2', 'image'),
    );
    const value = build(layout);
    expect(value.video.map((track) => track.id).slice(0, 4)).toEqual([
      'background',
      'element-1',
      'element-2',
      'playfield',
    ]);
    expect(value.video[1]!.group).toBe(null);
    expect(value.video[2]!.group).toBe(null);
    // Two overlays, but both under the playfield track: no overlays group.
    expect(value.groups.some((group) => group.id === 'overlays')).toBe(false);
  });

  it('puts element tracks in category folders only when a category has two tracks or more', () => {
    const layout = defaultLayout();
    const value = build(layout);
    const byGroup = (id: string) => value.video.filter((track) => track.group === id);
    const shown = layout.elements.filter((e) => e.visible && e.type !== 'playfield');
    const skin = shown.filter((e) => elementCategory(e) === 'skinHud');
    const widgets = shown.filter((e) => elementCategory(e) === 'widgets');
    expect(skin.length).toBeGreaterThanOrEqual(2);
    expect(widgets.length).toBeGreaterThanOrEqual(2);
    expect(value.groups.map((group) => [group.id, group.name, group.collapsed])).toEqual([
      ['skin-hud', 'Skin HUD', true],
      ['widgets', 'Widgets', true],
    ]);
    expect(byGroup('skin-hud').map((t) => (t.clips[0] as { elementId: string }).elementId)).toEqual(
      skin.map((e) => e.id),
    );
    expect(byGroup('widgets').map((t) => (t.clips[0] as { elementId: string }).elementId)).toEqual(
      widgets.map((e) => e.id),
    );
    // A group is a folder: an id, a kind, a name and whether it is collapsed.
    expect(Object.keys(value.groups[0]!).sort()).toEqual(['collapsed', 'id', 'kind', 'name']);
    // One overlay: no folder.
    const single = defaultLayout();
    single.elements.push(addedElement('custom-text', 'text'));
    const one = build(single);
    expect(one.groups.map((group) => group.id)).toEqual(['skin-hud', 'widgets']);
    expect(one.video[one.video.length - 1]!.group).toBe(null);
    // Two overlays: an open folder.
    const two = build(layoutWithMedia());
    expect(two.groups.find((group) => group.id === 'overlays')).toMatchObject({
      name: 'Overlays',
      collapsed: false,
    });
    expect(two.video.filter((t) => t.group === 'overlays')).toHaveLength(2);
  });

  it('brings the tracks of a category together at the place of its first one', () => {
    const layout = defaultLayout();
    layout.elements.push(
      addedElement('custom-a', 'text'),
      { ...layout.elements.find((e) => e.id === 'pp')!, id: 'pp-2' },
      addedElement('custom-b', 'text'),
    );
    const value = build(layout);
    const order = value.video.map((track) => track.group);
    // Each group's tracks are adjacent (the check above would refuse it otherwise).
    for (const group of value.groups) {
      const first = order.indexOf(group.id);
      const last = order.lastIndexOf(group.id);
      expect(order.slice(first, last + 1).every((id) => id === group.id)).toBe(true);
    }
    const overlays = value.video.filter((t) => t.group === 'overlays');
    expect(overlays.map((t) => t.name)).toEqual(['Text', 'Text']);
  });

  it('gives a video element with sound a sound track, linked clip by clip', () => {
    const layout = layoutWithMedia();
    const value = build(layout);
    const videoAt = layout.elements.findIndex((e) => e.id === 'custom-video') + 1;
    const sound = value.audio.find((track) => track.id === `element-${videoAt}-audio`)!;
    expect(value.audio.map((track) => track.id)).toEqual([
      'gameplay-audio',
      'card-music',
      `element-${videoAt}-audio`,
    ]);
    expect(sound.name).toBe('Video');
    expect(sound.clips).toMatchObject([
      {
        id: `element-${videoAt}-audio-1`,
        kind: 'media',
        start: 10_000,
        duration: 60_000,
        inPoint: 0,
        stream: 0,
        loop: true,
        speed: 1,
        keepPitch: true,
        source: { kind: 'element', elementId: 'custom-video' },
      },
    ]);
    const link = value.links.find((l) => l.clips.includes(`element-${videoAt}-audio-1`))!;
    expect(link).toEqual({
      id: `link-element-${videoAt}-1`,
      clips: [`element-${videoAt}-1`, `element-${videoAt}-audio-1`].sort(),
      fadesLinked: true,
    });
    // A video element whose sound is muted gets no sound track.
    const muted = layoutWithMedia();
    muted.elements.find((e) => e.id === 'custom-video')!.options = { audio: 'muted' };
    expect(build(muted).audio).toHaveLength(2);
  });

  it('builds at the play’s rate: gameplay lasts its range over the rate, and linked clips start together', () => {
    const fast = facts({ clockRate: 1.5 });
    const value = build(defaultLayout(), { facts: fast });
    expect(value.clockRate).toBe(1.5);
    const gameplay = sequence(value)[2]!;
    expect(span(gameplay, 1.5)).toEqual([10_000, 50_000]);
    expect(sequence(value)[3]!.start).toBe(50_000);
    expectLinksTogether(value);
  });

  it('leaves hidden elements out', () => {
    const value = build(defaultLayout());
    const shown = new Set(
      value.video
        .flatMap((t) => t.clips)
        .flatMap((c) => (c.kind === 'element' ? [c.elementId] : [])),
    );
    expect(shown.has('skinKeys')).toBe(false);
    expect(shown.has('stars')).toBe(false);
  });

  it('refuses a play too short to show', () => {
    expect(() => build(defaultLayout(), { facts: facts({ end: 1200 }) })).toThrow(RangeError);
  });

  it('builds the same time line from the same input, and it survives JSON', () => {
    const one = build(layoutWithMedia());
    const two = build(layoutWithMedia());
    expect(two).toStrictEqual(one);
    expect(JSON.parse(JSON.stringify(one))).toStrictEqual(one);
  });

  it('builds a valid time line for every combination of rules, and keeps it valid when fitted', () => {
    const layouts = [defaultLayout, layoutWithMedia];
    const cards = [true, false];
    const music = ['preview', 'none'] as const;
    const rates = [0.75, 1, 1.5];
    const previews = [30_000, -1, null];
    let built = 0;
    for (const makeLayout of layouts) {
      for (const failed of [false, true]) {
        for (const on of cards) {
          for (const withMusic of music) {
            for (const rate of rates) {
              for (const previewTime of previews) {
                const layout = makeLayout();
                const play = failed
                  ? { end: 31_000, failTime: 31_000, clockRate: rate }
                  : { clockRate: rate };
                const value = buildEditTimeline({
                  rules: rules((r) => {
                    r.intro.playerCard.enabled = on;
                    r.intro.beatmapCard.enabled = on;
                    r.outro.results.enabled = on;
                    r.intro.music = withMusic;
                    r.outro.music = withMusic === 'preview' ? 'continue' : 'none';
                  }),
                  layout,
                  tracks: null,
                  facts: facts(play, { previewTime }),
                });
                const label = JSON.stringify({ failed, on, withMusic, rate, previewTime });
                const context = { layout, assets: [] };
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
    }
    expect(built).toBe(2 * 2 * 2 * 2 * 3 * 3);
  });
});
