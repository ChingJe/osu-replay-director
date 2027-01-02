// What the application reads from each field of the 0.4.0 samples that is newer than 0.3.0: a field
// read otherwise than it was stored may still be written back unchanged, and fails here.
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_STYLES,
  projectWithAddedOptions,
  boardQueryOf,
  builtinLayoutPresetById,
  cardChangesOf,
  groupOutline,
  playerValues,
  readLayoutPresetJson,
  sceneDataForCard,
  builtinSceneLooks,
  sceneValues,
  shapeOfLayoutPreset,
  sourcedQuery,
  scoresFromOf,
  themeShadow,
} from '@ord/core';
import type { LayoutPreset } from '@ord/core';
import {
  cardClipsOf,
  elementClipsOf,
  framePlanAt,
  shapeOf,
  storedShapeOf,
  onePlay,
} from '@ord/core/edit';
import type { EditTimeline, ElementClipType, Layer, SceneClip } from '@ord/core/edit';
import { showsFinalTag } from '../../core/src/edit/final-tag.ts';
import { ONLINE } from '../../core/test/card-fixtures.ts';
import { lookChanges } from '../src/layout-presets/look-changes.ts';
import { keptAnswer, keptPictures, keptPlayerOf } from '../src/playback/kept-website.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import type { StudioProject } from '../src/project/project.ts';
import { verticalStart } from '../src/studio/versions/vertical-start.ts';
import { openSample, sampleJson, sampleText } from './format-sample-read.ts';
import { V040_FACTS, V040_LAYOUT_PRESET_ID } from './format-sample-v040.ts';
import { FRAME_MS, SAMPLE_SKINS } from './format-sample.ts';
import { editContext, loadProject } from './project-fixtures.ts';

const open = (name: string): StudioProject =>
  openSample(
    projectWithAddedOptions(sampleJson('v0.4.0', name).project, BUILTIN_STYLES),
    V040_FACTS,
  ).project;

const wide = open('project-horizontal.json');
const tall = open('project-vertical.json');

const elementsOf = (project: StudioProject, type: ElementClipType) =>
  elementClipsOf(project.timeline).filter((clip) => clip.type === type);
const element = (project: StudioProject, type: ElementClipType) => elementsOf(project, type)[0]!;
const cards = (project: StudioProject, scene: string): SceneClip[] =>
  cardClipsOf(project.timeline).filter((card) => card.scene === scene);
const card = (project: StudioProject, scene: string): SceneClip => cards(project, scene)[0]!;

const layersAt = (timeline: EditTimeline, time: number): Layer[] =>
  framePlanAt(
    {
      timeline,
      facts: onePlay(V040_FACTS),
      frameMs: FRAME_MS,
      offline: new Map(),
      resolvedRects: new Map(),
    },
    time,
    time,
  ).layers;

const layers = <K extends Layer['kind']>(timeline: EditTimeline, time: number, kind: K) =>
  layersAt(timeline, time).filter(
    (layer): layer is Extract<Layer, { kind: K }> => layer.kind === kind,
  );

/** What a card's style reads of the made-up play and player, as the card changes them. */
const readBy = (clip: SceneClip) =>
  sceneValues(sceneDataForCard(ONLINE, cardChangesOf(clip)), null, clip.hiddenMods ?? []);

describe('what the application reads from the 0.4.0 horizontal sample', () => {
  it('dims and blurs the picture under the cards that say so', () => {
    expect(layers(wide.timeline, 7500, 'behind')).toMatchObject([{ dim: 0.35, blur: 6 }]);
    expect(layers(wide.timeline, 33_000, 'behind')).toMatchObject([{ dim: 0.5, blur: 12 }]);
  });

  it('counts the first results card along with the play, and says the second is final', () => {
    const [counting, final] = cards(wide, 'results');
    expect(layers(wide.timeline, 32_000, 'scene')).toMatchObject([
      { clipId: counting!.id, data: { kind: 'replay' } },
    ]);
    // The beatmap time the card shows comes from the clip's own place in the replay.
    expect(layers(wide.timeline, 32_000, 'scene')[0]!.data).toMatchSnapshot();
    expect(layers(wide.timeline, 32_000, 'scene')[0]!.finalTag).toBeUndefined();
    const [shown] = layers(wide.timeline, 37_000, 'scene');
    expect(shown).toMatchObject({ clipId: final!.id, finalTag: true });
    expect(shown!.data).toBeUndefined();
    expect(showsFinalTag(wide.timeline, final!, onePlay(V040_FACTS))).toBe(true);
    expect(showsFinalTag(wide.timeline, counting!, onePlay(V040_FACTS))).toBe(false);
  });

  it('leaves the hidden mods out of what the cards draw', () => {
    for (const clip of [card(wide, 'playerCard'), card(wide, 'results')]) {
      const shown = String(readBy(clip).get('play.mods'));
      expect(shown).not.toMatch(/HD|DT/);
    }
    expect(String(sceneValues(ONLINE, null).get('play.mods'))).toMatch(/HD|DT/);
  });

  it('shows the values typed for the beatmap card', () => {
    const values = readBy(card(wide, 'beatmapCard'));
    expect([
      values.get('beatmap.status'),
      values.get('beatmap.favourites'),
      values.get('beatmap.playCount'),
      values.get('beatmap.rankedDate'),
    ]).toMatchSnapshot();
  });

  it('outlines the texts of the pp counter, each group of letters in its own way', () => {
    const { theme } = element(wide, 'pp');
    expect([theme.text.outline, theme.text.outlineColour]).toEqual([0.05, '#102a43']);
    expect(
      (['text', 'muted', 'accent', 'others'] as const).map((group) => groupOutline(theme, group)),
    ).toEqual([
      { width: 0.06, colour: '#5b2333' },
      { width: 0.09, colour: '#f7c948' },
      { width: 0.07, colour: '#1d6f42' },
      { width: 0.04, colour: '#8a4fbf' },
    ]);
  });

  it('casts the shadow of the caption as its five values say', () => {
    const { theme } = element(wide, 'text');
    expect(themeShadow(theme)).toEqual({
      opacity: 0.7,
      distance: 0.12,
      blur: 0.2,
      angle: 135,
      colour: '#3d1f5c',
    });
  });

  it('takes the leaderboard’s scores from where the user chose', () => {
    // Where nothing was chosen, the setting of the computer (here: the local scores) decides.
    const from = (project: StudioProject) =>
      scoresFromOf(
        sourcedQuery(
          boardQueryOf(BUILTIN_STYLES, {
            ...element(project, 'leaderboard'),
            shape: shapeOf(project.timeline),
          }),
          'local',
        ),
      );
    expect(from(wide)).toBe('osuWebsite');
    expect(from(tall)).toBe('local');
  });

  it('shows the filled-in player, with that player’s own badges and months only', () => {
    const clip = card(wide, 'playerCard');
    const values = readBy(clip);
    expect(clip.player).toMatchObject({ ownBadgesOnly: true, ownMonthlyOnly: true });
    expect([
      values.get('player.name'),
      values.get('player.globalRank'),
      values.get('player.playTime'),
      values.get('player.badgeImages'),
      values.get('player.monthlyPlays'),
    ]).toMatchSnapshot();
    // A website that has other badges and months changes neither.
    const online = {
      ...wide.website!.player!.value!,
      badges: 9,
      badgeList: [{ imageUrl: 'https://assets.ppy.sh/later.png', description: 'A later badge' }],
      monthlyPlayCounts: [{ month: '2025-01', count: 7 }],
    };
    const later = playerValues(clip.player, { name: 'Invented Player', online });
    expect(later.badges!.list.map(({ description }) => description)).toEqual([
      'A made-up cup',
      'A made-up moving ribbon',
    ]);
    expect(later.badges!.total).toBe(5);
    expect(later.monthly.map(({ month }) => month)).toEqual(['2026-08', '2026-09', '2026-10']);
    // An element is filled in with the fields its style shows, no more.
    expect(element(wide, 'playerInfo').player).toMatchObject({
      name: 'Invented Player',
      globalRank: 4321,
    });
    expect(element(wide, 'playerInfo').player).not.toHaveProperty('badges');
  });

  it('answers the website’s questions from the data the project keeps', () => {
    const kept = wide.website!;
    const answers = [
      keptAnswer(kept, 'osuApi.beatmap', {}),
      keptAnswer(kept, 'osuApi.user', {}),
      keptAnswer(kept, 'osuApi.userBest', {}),
      keptAnswer(kept, 'osuApi.leaderboard', { beatmapId: 4_200_000_011, mods: [] }),
      keptAnswer(kept, 'osuApi.leaderboard', { beatmapId: 4_200_000_011, mods: ['HD'] }),
    ];
    expect(answers.map((answer) => answer?.state)).toEqual([
      'fresh',
      'fresh',
      'fresh',
      'fresh',
      'none',
    ]);
    expect(
      keptAnswer(kept, 'osuApi.leaderboard', { beatmapId: 4_200_000_011, mods: ['DT'] }),
    ).toBeNull();
    // `Data of` is the oldest of these.
    const dates = answers.map((answer) => (answer as { fetchedAt: number }).fetchedAt);
    expect(Math.min(...dates)).toBe(Date.UTC(2026, 11, 23, 8, 30));
    expect(keptPlayerOf(kept, 1)!.user.username).toBe('Invented Player');
    expect([...keptPictures(kept).keys()]).toEqual([
      'https://assets.ppy.sh/user-profile-covers/4200000001/made-up.png',
      'https://a.ppy.sh/4200000001?1700000000.png',
    ]);
  });

  it('draws no storyboard while its clips are switched off', () => {
    const on = structuredClone(wide.timeline) as EditTimeline;
    for (const track of on.video) {
      for (const clip of track.clips)
        if (clip.kind === 'storyboard') Object.assign(clip, { disabled: false });
    }
    expect(layers(wide.timeline, 20_000, 'storyboard')).toEqual([]);
    expect(layers(on, 20_000, 'storyboard')).toHaveLength(2);
  });
});

describe('what the application reads from the 0.4.0 vertical sample', () => {
  const preset = (
    readLayoutPresetJson(sampleText('v0.4.0', 'layout-preset-vertical.json')) as {
      layoutPreset: LayoutPreset;
    }
  ).layoutPreset;

  it('is a vertical video, with the storyboard on', () => {
    expect(shapeOf(tall.timeline)).toBe('vertical');
    expect(storedShapeOf(tall.timeline)).toBe('vertical');
    expect(shapeOf(wide.timeline)).toBe('horizontal');
    expect(layers(tall.timeline, 10_000, 'storyboard')).toHaveLength(2);
  });

  it('has the user’s text, the edited options and what is under the results', () => {
    expect(element(tall, 'text').options.text).toBe('A made-up vertical caption');
    expect(element(tall, 'combo')).toMatchObject({
      styleId: 'builtin:combo.arc-vertical',
      options: { labels: true },
    });
    expect(element(tall, 'leaderboard').options.progress).toBe(false);
    expect(layers(tall.timeline, 31_000, 'behind')).toMatchObject([{ dim: 0.25, blur: 18 }]);
    expect(card(tall, 'results').hiddenMods).toEqual(['HD']);
    expect(element(tall, 'health').styleId).toBe('builtin:health.hairline-vertical');
    expect(groupOutline(element(tall, 'health').theme, 'text').colour).toBe('#123a5c');
  });

  it('remembers what it was made with: only the edits since are told as modified', () => {
    expect(tall.layoutPresetId).toBe('builtin:arc-vertical');
    const { parts } = builtinLayoutPresetById('builtin:arc-vertical')!;
    const changes = (project: StudioProject) =>
      lookChanges(parts, {
        project,
        prefs: DEFAULT_PREFS,
        skins: SAMPLE_SKINS,
        context: { frameMs: FRAME_MS, styles: BUILTIN_STYLES, facts: onePlay(V040_FACTS) },
        layoutPresets: { find: () => null },
      }).map(({ label, to }) => `${label}: ${to}`);
    expect(changes(tall)).toMatchSnapshot();
    expect(changes({ ...tall, madeChanges: null }).length).toBeGreaterThan(changes(tall).length);
    // A track the preset does not have, moved by the user: only the order kept from the making
    // tells that it moved.
    const moved = structuredClone(tall.timeline) as EditTimeline;
    const text = moved.video.findIndex((track) => track.id === 'text');
    moved.video.unshift(...moved.video.splice(text, 1));
    expect(changes({ ...tall, timeline: moved })).not.toEqual(changes(tall));
  });

  it('starts a vertical version in the saved layout preset with no notice', async () => {
    const start = verticalStart(
      {
        listSkins: async () => SAMPLE_SKINS,
        prefs: () => DEFAULT_PREFS,
        context: () => editContext(V040_FACTS),
      },
      null,
      { kind: 'saved', id: `layoutPreset:${V040_LAYOUT_PRESET_ID}`, preset },
    );
    expect(shapeOfLayoutPreset(preset)).toBe('vertical');
    await start.prepare();
    const base = loadProject('new', builtinSceneLooks(), null, V040_FACTS);
    const made = start.make(base)!;
    expect(made.notes).toEqual([]);
    expect(element(made.project, 'combo').options.labels).toBe(true);
    expect(element(made.project, 'leaderboard').options.progress).toBe(false);
    expect(card(made.project, 'results').behind).toEqual({ dim: 0.25, blur: 18 });
    expect(card(made.project, 'results').hiddenMods).toEqual(['HD']);
    expect(groupOutline(element(made.project, 'health').theme, 'text').colour).toBe('#123a5c');
    const playfield = made.project.timeline.video
      .flatMap((track) => track.clips)
      .find((clip) => clip.kind === 'playfield')!;
    expect(playfield.transform.rect).toEqual({ x: 108, y: 467, width: 864, height: 648 });
  });
});
