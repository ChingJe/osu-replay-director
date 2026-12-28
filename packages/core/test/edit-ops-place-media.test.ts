import { onePlay } from '../src/edit/plays.ts';
import { DEFAULT_PLAYFIELD_SEED } from '../src/edit/playfield-look.ts';
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import { describe, expect, it } from 'vitest';
import { buildEditTimeline, DEFAULT_BACKGROUNDS } from '../src/edit/build-timeline.ts';
import { clipEnd } from '../src/edit/clips.ts';
import type { AudioTrack, EditTimeline } from '../src/edit/edit-timeline.ts';
import { applyEdit } from '../src/edit/ops/apply-edit.ts';
import type { EditContext, TimelineEdit } from '../src/edit/ops/timeline-edit.ts';
import { PROJECT_MEDIA, projectMediaUses } from '../src/edit/project-media.ts';
import type { ProjectMedia, ProjectMediaParams } from '../src/edit/project-media.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';
import { FACTS, facts } from './edit-fixtures.ts';
import { second } from './two-plays-fixtures.ts';
import { videoTrack } from '../src/edit/element-tracks.ts';

const PARAMS: ProjectMediaParams = {
  cards: builtinSceneChoices(),
  rules: DEFAULT_TIMELINE_RULES,
  gameplayBackground: DEFAULT_BACKGROUNDS.gameplay,
};

function context(play: PlayFacts): EditContext {
  return {
    styles: BUILTIN_STYLES,
    boxOnStyleChange: () => 'keep' as const,
    keepsAspect: () => false,
    fallbackTheme: CLASSIC_THEME,
    fallbackSkin: DEFAULT_PLAYFIELD_SEED,
    facts: onePlay(play),
    frameMs: 20,
    mediaLengths: new Map(),
    resolvedRects: new Map(),
  };
}

function project(play: PlayFacts = FACTS): EditTimeline {
  return buildEditTimeline({
    cards: builtinSceneChoices(),
    rules: DEFAULT_TIMELINE_RULES,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: play,
  });
}

function place(
  timeline: EditTimeline,
  item: ProjectMedia,
  at: number,
  track: string | null = null,
  play: PlayFacts = FACTS,
  params: ProjectMediaParams = PARAMS,
) {
  const edit: TimelineEdit = {
    op: 'placeMedia',
    item: { kind: 'project', item },
    at,
    track,
    params,
  };
  const result = applyEdit(timeline, edit, context(play));
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  return result;
}

function without(timeline: EditTimeline, ...ids: string[]): EditTimeline {
  const copy = structuredClone(timeline);
  for (const track of [...copy.video, ...copy.audio]) {
    (track as { clips: { id: string }[] }).clips = track.clips.filter(
      (clip) => !ids.includes(clip.id),
    );
  }
  copy.links = copy.links.filter((link) => link.clips.every((id) => !ids.includes(id)));
  return copy;
}

const trackOf = (timeline: EditTimeline, clip: string) =>
  [...timeline.video, ...timeline.audio].find((track) =>
    track.clips.some((candidate) => candidate.id === clip),
  )!;

describe('placeMedia: the tracks', () => {
  it('puts a deleted card back on the track that holds the cards, where it was', () => {
    const base = project();
    const card = base.video.find((track) => track.id === 'cards')!.clips[1]!;
    const cut = without(base, card.id);
    expect(projectMediaUses(cut, 'beatmapCard')).toBe(0);
    const placed = place(cut, 'beatmapCard', card.start);
    expect(projectMediaUses(placed.timeline, 'beatmapCard')).toBe(1);
    expect(trackOf(placed.timeline, placed.select![0]!).id).toBe('cards');
    expect(placed.timeline.video.length).toBe(base.video.length);
    const clip = placed.timeline.video
      .find((t) => t.id === 'cards')!
      .clips.find((c) => c.id === placed.select![0])!;
    expect(clip.start).toBe(card.start);
    expect(clipEnd(clip, 1)).toBe(card.start + DEFAULT_TIMELINE_RULES.intro.beatmapCard.duration);
    expect(placed.timeline.links).toEqual(cut.links);
  });

  it('opens a new track above the topmost card track when the time is taken, and is one step', () => {
    const base = project();
    const taken = base.video.find((track) => track.id === 'cards')!.clips[1]!;
    const placed = place(base, 'beatmapCard', taken.start + 1000);
    const made = trackOf(placed.timeline, placed.select![0]!);
    expect(made.id).not.toBe('cards');
    expect(made.name).toBe('Cards');
    const at = placed.timeline.video.findIndex((track) => track.id === made.id);
    expect(at).toBe(placed.timeline.video.findIndex((track) => track.id === 'cards') + 1);
    expect(placed.timeline.video.length).toBe(base.video.length + 1);
    // Nothing moved, nothing was overwritten.
    expect(placed.timeline.video.find((t) => t.id === 'cards')).toEqual(
      base.video.find((t) => t.id === 'cards'),
    );
    expect(placed.label).toContain('new track');
  });

  it('puts a card on the topmost card track that is free for it', () => {
    const first = place(project(), 'playerCard', 1000);
    const second = place(first.timeline, 'playerCard', 1000);
    const third = place(second.timeline, 'playerCard', 1000);
    // Each time the new track goes above the topmost one.
    const tracks = [first, second, third].map((r) => trackOf(r.timeline, r.select![0]!).id);
    expect(new Set(tracks).size).toBe(3);
    // Free for a card at 20 s on every card track: the topmost one takes it.
    const later = place(third.timeline, 'results', 20_000);
    expect(trackOf(later.timeline, later.select![0]!).id).toBe(tracks[2]);
  });

  it('puts the song on the empty card music track, and the next one on a new track after it', () => {
    const base = without(project(), 'results-music');
    expect(base.audio.find((t) => t.id === 'card-music')!.clips).toEqual([]);
    const placed = place(base, 'songPreview', 0);
    expect(trackOf(placed.timeline, placed.select![0]!).id).toBe('card-music');
    const again = place(placed.timeline, 'songStart', 500);
    const made = trackOf(again.timeline, again.select![0]!) as AudioTrack;
    expect(made.id).not.toBe('card-music');
    expect(made.name).toBe('Card music');
    expect(again.timeline.audio.indexOf(made)).toBe(
      again.timeline.audio.findIndex((t) => t.id === 'card-music') + 1,
    );
  });

  it('makes the song clips as long as the song from the preview point, or from the start', () => {
    const preview = place(project(), 'songPreview', 2000);
    const clip = trackOf(preview.timeline, preview.select![0]!).clips.find(
      (c) => c.id === preview.select![0],
    )!;
    expect(clip).toMatchObject({
      kind: 'song',
      start: 2000,
      inPoint: 30_000,
      duration: 90_000,
      speed: 'normal',
    });
    const start = place(project(), 'songStart', 0);
    const whole = trackOf(start.timeline, start.select![0]!).clips[0]!;
    expect(whole).toMatchObject({ kind: 'song', inPoint: 0, duration: 120_000 });
    const noPoint = place(
      project(facts({}, { previewTime: -1 })),
      'songPreview',
      0,
      null,
      facts({}, { previewTime: -1 }),
    );
    expect(trackOf(noPoint.timeline, noPoint.select![0]!).clips[0]).toMatchObject({
      inPoint: 48_000,
      duration: 72_000,
    });
  });

  it('puts a dropped clip on the pointed track when it is free and of the right kind', () => {
    const base = project();
    const ordinary = base.video.find((t) => t.id === 'playfield')!;
    const gap = clipEnd(ordinary.clips[0]!, 1) + 5000;
    const placed = place(base, 'playerCard', gap, 'playfield');
    expect(trackOf(placed.timeline, placed.select![0]!).id).toBe('playfield');
    // Busy: the cards track (first holding cards and free) takes it instead.
    const busy = place(base, 'playerCard', 20_000, 'background');
    expect(trackOf(busy.timeline, busy.select![0]!).id).toBe('cards');
  });

  it('ignores a pointed track of the other kind and a locked one', () => {
    const base = project();
    const wrong = place(base, 'gameplayAudio', 200_000, 'cards');
    expect(trackOf(wrong.timeline, wrong.select![0]!).id).toBe('gameplay-audio');
    const locked = structuredClone(base);
    locked.video.find((t) => t.id === 'cards')!.locked = true;
    const placed = place(locked, 'results', 500_000, 'cards');
    expect(trackOf(placed.timeline, placed.select![0]!).id).not.toBe('cards');
    expect(placed.timeline.video.find((t) => t.id === 'cards')!.clips.length).toBe(3);
  });

  it('drops the gameplay audio on a pointed sound track and opens a new one when the time is taken', () => {
    const base = project();
    const cut = without(base, 'gameplay-audio-1');
    const dropped = place(cut, 'gameplayAudio', 5000, 'card-music');
    expect(trackOf(dropped.timeline, dropped.select![0]!).id).toBe('card-music');
    const clip = trackOf(dropped.timeline, dropped.select![0]!).clips[0]!;
    expect(clip).toMatchObject({
      kind: 'gameplayAudio',
      part: 'play',
      inPoint: 1000,
      outPoint: 61_000,
      start: 5000,
    });
    const busy = place(base, 'gameplayAudio', 10_000, 'gameplay-audio');
    const made = trackOf(busy.timeline, busy.select![0]!);
    expect(made.id).not.toBe('gameplay-audio');
    expect(made.name).toBe('Gameplay audio');
    expect(made).not.toHaveProperty('stems');
    // The clip carries the levels: those of the rules, which are 0 dB by default.
    expect(made.clips[0]).toMatchObject({ stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 } });
  });

  it('gives new game sound of two plays the song as long as either play is there', () => {
    const base = project();
    base.others = second(500, 70_000);
    const placed = place(base, 'gameplayAudio', 100_000);
    expect(trackOf(placed.timeline, placed.select![0]!).clips.at(-1)).toMatchObject({
      inPoint: 500,
      outPoint: 70_000,
    });
  });

  it('gives new game sound the stems of the rules, on a track of its own or an old one', () => {
    const rules = structuredClone(DEFAULT_TIMELINE_RULES) as typeof DEFAULT_TIMELINE_RULES;
    (rules.mix.gameplay as { stems: object }).stems = {
      musicDb: -6,
      hitsoundsDb: -2,
      effectsDb: 3,
    };
    const busy = place(project(), 'gameplayAudio', 10_000, 'gameplay-audio', FACTS, {
      ...PARAMS,
      rules,
    });
    const made = trackOf(busy.timeline, busy.select![0]!);
    const levels = { musicDb: -6, hitsoundsDb: -2, effectsDb: 3 };
    expect(made.clips[0]).toMatchObject({ kind: 'gameplayAudio', stems: levels });
    // The rules' levels are copied: changing the clip does not change them.
    const clip = made.clips[0];
    if (clip?.kind === 'gameplayAudio') clip.stems.musicDb = 5;
    expect(rules.mix.gameplay.stems.musicDb).toBe(-6);
    // A failure effect brings its sound, with the same levels.
    const lost = facts({ failTime: 31_000, end: 61_000 });
    const failed = place(project(lost), 'failure', 10_000, null, lost, { ...PARAMS, rules });
    const sounds = failed.timeline.audio.flatMap((track) =>
      track.clips.filter((entry) => failed.select!.includes(entry.id)),
    );
    expect(sounds).toHaveLength(1);
    expect(sounds[0]).toMatchObject({ kind: 'gameplayAudio', part: 'fail', stems: levels });
  });

  it('does not overlap, push or link anything it did not bring', () => {
    const base = project();
    for (const item of PROJECT_MEDIA) {
      if (item === 'failure') continue;
      const placed = place(base, item, 6000, null, {
        ...FACTS,
        storyboard: { back: true, front: false, samples: [] },
      });
      expect(placed.timeline.links).toEqual(base.links);
      for (const track of [...placed.timeline.video, ...placed.timeline.audio]) {
        const clips = [...track.clips].sort((a, b) => a.start - b.start);
        clips.forEach((clip, i) => {
          if (i > 0) expect(clip.start).toBeGreaterThanOrEqual(clipEnd(clips[i - 1]!, 1) - 1e-6);
        });
        // What was on the track stays as it was.
        const was = [...base.video, ...base.audio].find((t) => t.id === track.id);
        if (was !== undefined) {
          for (const old of was.clips) expect(track.clips).toContainEqual(old);
        }
      }
    }
  });

  it('puts a card above the background when no track holds a card, the play or an element', () => {
    const base = project();
    const bare = structuredClone(base);
    bare.video = bare.video.filter((track) => track.id === 'background');
    bare.groups = [];
    bare.links = [];
    bare.audio = [];
    const placed = place(bare, 'playerCard', 0);
    const ids = placed.timeline.video.map((track) => track.id);
    expect(ids[0]).toBe('background');
    expect(ids.length).toBe(2);
    const empty = structuredClone(bare);
    empty.video = [];
    expect(place(empty, 'playerCard', 0).timeline.video).toHaveLength(1);
  });

  it('is one step: a new track and its clip arrive and go together', () => {
    const base = project();
    const taken = base.video.find((track) => track.id === 'cards')!.clips[0]!;
    const placed = place(base, 'playerCard', taken.start);
    expect(placed.timeline.video.length).toBe(base.video.length + 1);
    // The edit is one result of one call; undoing it is the history's return to `base`.
    expect(base.video.length).toBe(project().video.length);
    expect(placed.history).toBe(true);
  });

  it('makes the same clips as a new project does, apart from where they are', () => {
    const play = facts({ failTime: 31_000, end: 61_000 });
    const built = project(play);
    const all = [...built.video, ...built.audio].flatMap(
      (track) => track.clips as { id: string; start: number }[],
    );
    const strip = (clip: { id: string; start: number }) => {
      const { id: _id, start: _start, ...rest } = clip;
      return rest;
    };
    // The play's sound of a new project rises with the card before it (a clip placed by hand does not).
    const find = (id: string) => ({
      ...strip(all.find((clip) => clip.id === id)!),
      ...(id === 'gameplay-audio-1' ? { fadeInMs: 0 } : {}),
      // Only a card placed by hand tells a result shown before the play is over; each reads the
      // replay where it is put, here before the play.
      ...(id === 'results' ? { finalTag: true, replay: { inPoint: play.play.start } } : {}),
    });
    const cases: [ProjectMedia, string, string][] = [
      ['playerCard', 'player-card', 'video'],
      ['beatmapCard', 'beatmap-card', 'video'],
      ['results', 'results', 'video'],
      ['playfield', 'playfield-1', 'video'],
      ['gameplayAudio', 'gameplay-audio-1', 'audio'],
      ['failure', 'fail', 'video'],
    ];
    for (const [item, id, lane] of cases) {
      const emptied = without(built, id);
      const placed = place(emptied, item, 0, null, play);
      const made = [...placed.timeline.video, ...placed.timeline.audio]
        .flatMap((track) => track.clips as { id: string; start: number }[])
        .find((clip) => placed.select![0] === clip.id)!;
      expect(strip(made), `${item} (${lane})`).toEqual(find(id));
    }
    const sound = place(without(built, 'fail-audio'), 'failure', 0, null, play);
    const audio = [...sound.timeline.audio]
      .flatMap((track) => track.clips as { id: string; start: number }[])
      .find((clip) => clip.id === sound.select![1])!;
    expect(strip(audio)).toEqual(find('fail-audio'));
  });
  it('opens a new track beside, not inside, a group', () => {
    const base = project();
    const index = base.video.findIndex((t) => t.id === 'cards');
    const grouped = structuredClone(base);
    // The cards track and an empty one above it make a group: a new card track would be put
    // between them, which a group does not take.
    grouped.video.splice(index + 1, 0, videoTrack('extra', 'Extra', []));
    grouped.groups.push({
      id: 'g',
      kind: 'video',
      name: 'G',
      collapsed: false,
    });
    grouped.video[index]!.group = 'g';
    grouped.video[index + 1]!.group = 'g';
    const placed = place(grouped, 'playerCard', 1000);
    const list = placed.timeline.video;
    const made = list.findIndex((t) => t.id === trackOf(placed.timeline, placed.select![0]!).id);
    expect(list[made]!.group).toBeNull();
    expect(list[made - 1]!.group).toBe('g');
    expect(list[made]!.name).toBe('Cards');
  });
});

describe('placeMedia: the items', () => {
  it('puts the playfield over the whole range the time line was cut from', () => {
    const base = without(project(), 'playfield-1', 'link-playfield-1');
    const placed = place(base, 'playfield', 3000);
    const clip = trackOf(placed.timeline, placed.select![0]!).clips.find(
      (c) => c.id === placed.select![0],
    )!;
    expect(clip).toMatchObject({ kind: 'playfield', start: 3000, inPoint: 1000, outPoint: 61_000 });
    expect(trackOf(placed.timeline, placed.select![0]!).id).toBe('playfield');
  });

  it('makes a background as long as the play, under the gameplay look', () => {
    const base = project();
    const placed = place(base, 'background', 200_000);
    const clip = trackOf(placed.timeline, placed.select![0]!).clips.find(
      (c) => c.id === placed.select![0],
    )!;
    expect(clip).toMatchObject({
      kind: 'background',
      start: 200_000,
      duration: 60_000,
      dim: DEFAULT_BACKGROUNDS.gameplay.dim,
      blur: 0,
    });
  });

  it('refuses the failure effect of a play that did not fail', () => {
    const result = applyEdit(
      project(),
      {
        op: 'placeMedia',
        item: { kind: 'project', item: 'failure' },
        at: 0,
        track: null,
        params: PARAMS,
      },
      context(FACTS),
    );
    expect(result.ok).toBe(false);
  });

  it('puts the failure effect and its sound back together, linked', () => {
    const play = facts({ failTime: 31_000, end: 61_000 });
    const base = project(play);
    const cut = without(base, 'fail', 'fail-audio');
    expect(projectMediaUses(cut, 'failure')).toBe(0);
    const placed = place(cut, 'failure', 40_000, null, play);
    expect(placed.select!.length).toBe(2);
    const [video, sound] = placed.select!.map((id) => trackOf(placed.timeline, id));
    expect(video!.id).toBe('playfield');
    expect(sound!.id).toBe('gameplay-audio');
    expect(
      placed.timeline.links.find((link) => link.clips.every((id) => placed.select!.includes(id))),
    ).toBeDefined();
    expect(projectMediaUses(placed.timeline, 'failure')).toBe(1);
    const fail = video!.clips.find((c) => c.id === placed.select![0])!;
    expect(fail).toMatchObject({ kind: 'fail', duration: DEFAULT_TIMELINE_RULES.failure.effectMs });
  });
});

describe('projectMediaUses', () => {
  it('counts the clips of each item; the two songs share one count', () => {
    const base = project();
    expect(projectMediaUses(base, 'playerCard')).toBe(1);
    expect(projectMediaUses(base, 'results')).toBe(1);
    expect(projectMediaUses(base, 'songStart')).toBe(projectMediaUses(base, 'songPreview'));
    expect(projectMediaUses(base, 'songStart')).toBe(1);
    expect(projectMediaUses(base, 'gameplayAudio')).toBe(1);
    expect(projectMediaUses(base, 'playfield')).toBe(1);
    expect(projectMediaUses(base, 'background')).toBe(4);
    expect(projectMediaUses(base, 'failure')).toBe(0);
  });
});
