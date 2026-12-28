// Makes the 0.4.0 samples (see the README in packages/core/test/fixtures/v0.4.0). Everything is
// made up, and nothing may depend on the clock, a random number or the machine.
import { createHash } from 'node:crypto';
import { builtinSceneLooks, filledPlayer, layoutPresetOfShape, readKeptWebsite } from '@ord/core';
import type {
  AssetRef,
  FoundPlayer,
  KeptWebsite,
  LayoutPreset,
  OsuScore,
  OsuUser,
  ProjectMeta,
  ReplayInfo,
  SkinInfo,
} from '@ord/core';
import { cardClipsOf, elementClipsOf } from '@ord/core/edit';
import type { EditTimeline, PlayFacts, VideoClip } from '@ord/core/edit';
import { makeGif, solidPng } from '../../../test-support/images.ts';
import { currentParts, newLayoutPreset } from '../src/layout-presets/layout-preset-look.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { timelineWithStoryboard } from '../src/project/new-project-media.ts';
import type { StudioProject } from '../src/project/project.ts';
import type { StudioState } from '../src/project/studio-state.ts';
import { ProjectHost } from '../src/studio/versions/project-host.ts';
import { projectOfPlay } from '../src/studio/versions/project-meta.ts';
import { verticalStart } from '../src/studio/versions/vertical-start.ts';
import { LONG_INTRO_RULES } from '../../../test-support/long-intro-rules.ts';
import { FRAME_MS, SAMPLE_APP_VERSION, SAMPLE_SKINS, clipOf, must } from './format-sample.ts';
import { FACTS, editContext, loadProject, newState } from './project-fixtures.ts';

export const V040_HORIZONTAL_ID = 'sample040hor';
export const V040_VERTICAL_ID = 'sample040ver';
export const V040_LAYOUT_PRESET_ID = 'sample-040-vertical';

const MADE_AT = Date.UTC(2026, 11, 24, 12, 0, 0);
const ASKED_AT = Date.UTC(2026, 11, 23, 8, 30, 0);
const PLAYED_AT = Date.UTC(2026, 9, 5, 18, 0, 0);

/** A passed play of 30 s of a beatmap with a storyboard behind and in front of the objects. */
export const V040_FACTS: PlayFacts = {
  ...FACTS,
  play: { ...FACTS.play, end: 29_000 },
  decidedAt: 27_040,
  storyboard: { back: true, front: true, samples: [] },
};

const colour = (red: number, green: number, blue: number) => [red, green, blue, 255] as const;

function picture(type: 'png' | 'gif', name: string, bytes: Uint8Array): AssetRef {
  return {
    sha256: createHash('sha256').update(bytes).digest('hex'),
    type,
    name: `${name}.${type}`,
  };
}

const AVATAR = picture('png', 'made-up-avatar', solidPng(4, 4, colour(200, 80, 120)));
const COVER = picture('png', 'made-up-cover', solidPng(8, 3, colour(40, 90, 160)));
const BADGE = picture('png', 'made-up-badge', solidPng(6, 3, colour(230, 190, 60)));
const MOVING_BADGE = picture(
  'gif',
  'made-up-moving-badge',
  makeGif(
    4,
    2,
    [colour(0, 0, 0), colour(255, 255, 255), colour(90, 200, 140), colour(200, 90, 40)],
    [
      { pixels: () => 2, delayMs: 100 },
      { pixels: () => 3, delayMs: 100 },
    ],
  ),
);

/** Ids above any that the website has given. */
const PLAYER_ID = 4_200_000_001;
const BEATMAP_ID = 4_200_000_011;
const SCORE_IDS = 9_000_000_000_000;

const user: OsuUser = {
  userId: PLAYER_ID,
  username: 'Invented Player',
  countryCode: 'NZ',
  avatarUrl: `https://a.ppy.sh/${PLAYER_ID}?1700000000.png`,
  globalRank: 4321,
  countryRank: 21,
  pp: 7654.3,
  accuracy: 0.97531,
  playCount: 45_678,
  playTimeSeconds: 2_600_000,
  level: 100.25,
  badges: 5,
  badgeList: [
    {
      imageUrl: 'https://assets.ppy.sh/profile-badges/made-up-one.png',
      description: 'A made-up cup',
    },
  ],
  coverUrl: `https://assets.ppy.sh/user-profile-covers/${PLAYER_ID}/made-up.png`,
  countryName: 'New Zealand',
  monthlyPlayCounts: [
    { month: '2026-08', count: 120 },
    { month: '2026-09', count: 0 },
    { month: '2026-10', count: 340 },
  ],
  fetchedAt: ASKED_AT,
};

const FOUND: FoundPlayer = {
  user,
  avatar: AVATAR,
  cover: COVER,
  badges: [
    { picture: BADGE, description: 'A made-up cup' },
    { picture: MOVING_BADGE, description: 'A made-up moving ribbon' },
  ],
};

function score(nth: number, userId: number, username: string, pp: number): OsuScore {
  return {
    scoreId: SCORE_IDS + nth,
    legacyScoreId: null,
    user: { userId, username, countryCode: 'NZ', avatarUrl: null },
    beatmapId: BEATMAP_ID,
    mods: [{ acronym: 'HD' }],
    statistics: {
      great: 700,
      ok: 12,
      meh: 1,
      miss: 2,
      largeTickHit: 0,
      largeTickMiss: 0,
      smallTickHit: 0,
      smallTickMiss: 0,
      sliderTailHit: 0,
    },
    maxCombo: 990,
    accuracy: 0.9788,
    rank: 'A',
    pp,
    totalScore: 800_000 + nth,
    legacyTotalScore: 7_000_000 + nth,
    endedAt: PLAYED_AT,
    passed: true,
    hasReplay: false,
  };
}

function keptWebsite(): KeptWebsite {
  const part = <T>(value: T, later = 0) => ({ value, fetchedAt: ASKED_AT + later });
  const kept: KeptWebsite = {
    beatmap: part({
      beatmapId: BEATMAP_ID,
      beatmapsetId: 4_200_000_012,
      md5: BEATMAP_MD5,
      version: 'Made-up Difficulty',
      title: 'Made-up Song',
      artist: 'Made-up Artist',
      creator: 'Invented Mapper',
      status: 'ranked',
      maxCombo: 1100,
      playCount: 222_333,
      passCount: 44_555,
      favouriteCount: 678,
      rankedDate: Date.UTC(2024, 2, 9),
    }),
    player: part(user, 1000),
    topPlays: part(
      [
        {
          ...score(2001, user.userId, user.username, 420),
          beatmap: { title: 'Another Made-up Song', version: 'Invented', coverUrl: null },
        },
      ],
      2000,
    ),
    boards: [
      {
        mods: [],
        scores: [
          score(2100, 4_200_000_002, 'Pebble', 510),
          score(2101, 4_200_000_003, 'Lantern', 470),
        ],
        fetchedAt: ASKED_AT + 3000,
      },
      { mods: ['HD'], scores: null, fetchedAt: ASKED_AT + 4000 },
    ],
    avatars: [{ userId: user.userId, sha256: AVATAR.sha256 }],
    pictures: [{ url: user.coverUrl!, sha256: COVER.sha256 }],
  };
  if (readKeptWebsite(kept) === null) throw new Error('The made-up website data does not read');
  return kept;
}

function editor(state: StudioState) {
  return (op: Parameters<StudioState['edit']>[0], what: string): void => must(state.edit(op), what);
}

const clipsOf = (timeline: EditTimeline): VideoClip[] =>
  timeline.video.flatMap((track) => track.clips);

const storyboardClips = (timeline: EditTimeline): string[] =>
  clipsOf(timeline)
    .filter((clip) => clip.kind === 'storyboard')
    .map((clip) => clip.id);

/** A new project of the play, with the storyboard clips the studio puts in a new one. */
function newProject(key: string): StudioProject {
  const base = loadProject(key, builtinSceneLooks(), null, V040_FACTS);
  const placed = timelineWithStoryboard({
    project: base,
    prefs: DEFAULT_PREFS,
    rulesBase: LONG_INTRO_RULES,
    context: editContext(V040_FACTS),
  });
  if (placed === null) throw new Error('The storyboard was not put in');
  return { ...base, timeline: placed.timeline };
}

/** The horizontal project: what a project of 0.3.0 could not hold. */
function horizontalProject(): StudioProject {
  const state = newState(newProject('sample:040-wide'), V040_FACTS);
  const edit = editor(state);
  const id = (key: string): string => clipOf(state.timeline, key);
  const results = id('results');
  const beatmap = id('beatmapCard');

  edit(
    { op: 'setEnabled', clips: storyboardClips(state.timeline), enabled: false, alone: false },
    'storyboard off',
  );

  edit({ op: 'setBehind', clips: [beatmap], patch: { dim: 0.35, blur: 6 } }, 'beatmap behind');
  edit({ op: 'setBehind', clips: [results], patch: { dim: 0.5, blur: 12 } }, 'results behind');
  edit({ op: 'endVideoAt', at: 30_000 }, 'results over the play');
  const card = cardClipsOf(state.timeline).find((entry) => entry.id === results)!;
  edit(
    { op: 'split', clips: [results], at: card.start + card.duration / 2, alone: true },
    'two results cards',
  );
  const second = cardClipsOf(state.timeline).filter((card) => card.scene === 'results')[1]!.id;
  // Both halves came over the play counting along with it, with the tag on: the second goes back
  // to the result.
  edit({ op: 'setReplay', clips: [results], patch: { finalTag: false } }, 'no tag');
  edit({ op: 'setReplay', clips: [second], patch: { source: 'result' } }, 'result');

  edit({ op: 'setLook', clips: [id('pp')], styleId: 'builtin:pp.arc' }, 'pp style');
  edit(
    { op: 'setLook', clips: [id('playerInfo')], styleId: 'builtin:playerInfo.arc' },
    'info style',
  );
  edit(
    { op: 'setLook', clips: [id('leaderboard')], styleId: 'builtin:leaderboard.arc' },
    'board style',
  );
  edit({ op: 'addElement', type: 'text', at: 12_000 }, 'caption');
  const caption = id('text');
  edit(
    { op: 'setLook', clips: [caption], option: { key: 'text', value: 'A made-up caption' } },
    'words',
  );

  edit(
    {
      op: 'setHiddenMods',
      clips: [results, second, id('playerCard')],
      mods: ['HD', 'DT'],
      hidden: true,
    },
    'hidden mods',
  );
  for (const [field, value] of [
    ['status', 'loved'],
    ['favourites', 1234],
    ['playCount', 56_789],
    ['rankedDate', '2020-02-02'],
  ] as const) {
    edit({ op: 'setBeatmap', clips: [beatmap], field, value }, `beatmap ${field}`);
  }

  for (const [item, value] of [
    ['textOutline', 0.05],
    ['textOutlineColour', '#102a43'],
    ['textOutline.muted', 0.09],
    ['textOutlineColour.muted', '#f7c948'],
    ['textOutline.text', 0.06],
    ['textOutlineColour.text', '#5b2333'],
    ['textOutline.accent', 0.07],
    ['textOutlineColour.accent', '#1d6f42'],
    ['textOutline.others', 0.04],
    ['textOutlineColour.others', '#8a4fbf'],
  ] as const) {
    edit({ op: 'setThemeItem', clips: [id('pp')], item, value }, item);
  }
  for (const [item, value] of [
    ['textShadow', 0.7],
    ['shadowDistance', 0.12],
    ['shadowBlur', 0.2],
    ['shadowAngle', 135],
    ['shadowColour', '#3d1f5c'],
  ] as const) {
    edit({ op: 'setThemeItem', clips: [caption], item, value }, item);
  }

  edit(
    {
      op: 'setLook',
      clips: [id('leaderboard')],
      option: { key: 'scoresFrom', value: 'osuWebsite' },
    },
    'scores from',
  );
  edit(
    {
      op: 'fillPlayer',
      clips: [id('playerCard'), id('playerInfo')],
      player: filledPlayer(FOUND),
    },
    'fill in the player',
  );
  state.commit({ website: keptWebsite() }, 'Keep website data');
  state.setInOut({ in: 1000, out: 38_000 });
  return state.committed;
}

const ACCENT = '#2bb0a6';

/** A horizontal project with a text and a theme colour of the user's own, to make vertical. */
function sourceOfVertical(): StudioProject {
  const state = newState(newProject('sample:040-tall'), V040_FACTS);
  const edit = editor(state);
  edit({ op: 'addElement', type: 'text', at: 12_000 }, 'text');
  const text = elementClipsOf(state.timeline).find((clip) => clip.type === 'text')!.id;
  edit(
    { op: 'setLook', clips: [text], option: { key: 'text', value: 'A made-up vertical caption' } },
    'words',
  );
  const themed = elementClipsOf(state.timeline).map((clip) => clip.id);
  edit({ op: 'setThemeItem', clips: themed, item: 'accent', value: ACCENT }, 'accent');
  return state.committed;
}

/** The vertical version as the first press of 9:16 makes it, then edited. */
async function verticalProject(skins: readonly SkinInfo[]): Promise<StudioProject> {
  const source = sourceOfVertical();
  const start = verticalStart(
    {
      listSkins: async () => skins,
      prefs: () => DEFAULT_PREFS,
      context: () => editContext(V040_FACTS),
    },
    source.layoutPresetId,
  );
  await start.prepare();
  const made = start.make(source);
  if (made === null || made.notes.length > 0) {
    throw new Error(`The vertical version was made with notes: ${made?.notes.join('; ')}`);
  }
  const state = newState(made.project, V040_FACTS);
  const edit = editor(state);
  const id = (key: string): string => clipOf(state.timeline, key);
  edit(
    { op: 'setLook', clips: [id('combo')], option: { key: 'labels', value: true } },
    'combo labels',
  );
  edit(
    { op: 'setLook', clips: [id('leaderboard')], option: { key: 'progress', value: false } },
    'no rank bar',
  );
  edit({ op: 'setBehind', clips: [id('results')], patch: { dim: 0.25, blur: 18 } }, 'behind');
  edit({ op: 'setHiddenMods', clips: [id('results')], mods: ['HD'], hidden: true }, 'hidden mods');
  edit(
    { op: 'setLook', clips: [id('health')], styleId: 'builtin:health.hairline-vertical' },
    'thin health bar',
  );
  edit(
    { op: 'setThemeItem', clips: [id('health')], item: 'textOutlineColour', value: '#123a5c' },
    'edge colour',
  );
  return state.committed;
}

function verticalLayoutPreset(project: StudioProject): LayoutPreset {
  const parts = currentParts({
    project,
    prefs: DEFAULT_PREFS,
    skinName: SAMPLE_SKINS[1]!.name,
    skinNameOf: (id) => SAMPLE_SKINS.find((skin) => skin.id === id)?.name ?? null,
    rules: { base: DEFAULT_PREFS.export.timeline, failed: false },
    frameMs: FRAME_MS,
  });
  const preset = layoutPresetOfShape(
    newLayoutPreset(
      'Vertical format sample',
      parts,
      SAMPLE_APP_VERSION,
      project.layoutPresetId,
      [],
      new Date(MADE_AT),
    ),
    'vertical',
  );
  preset.manifest.author = 'Format sample';
  preset.manifest.description = 'Every part of a layout preset of a vertical video, made up.';
  return preset;
}

const BEATMAP_MD5 = 'fedcba9876543210fedcba9876543210';

/** What the project list shows of `project`, as the studio that has it open writes it. */
function meta(name: string, project: StudioProject): ProjectMeta {
  const replay = { id: 'stable:abcdef0123456789abcdef0123456789', playerName: user.username };
  const { play, describe } = projectOfPlay({
    replay: replay as ReplayInfo,
    beatmapMd5: BEATMAP_MD5,
    title: 'Made-up Artist - Made-up Song [Made-up Difficulty]',
  });
  const host = new ProjectHost(
    { play },
    builtinSceneLooks(),
    () => LONG_INTRO_RULES,
    () => FRAME_MS,
    (opened) => Promise.resolve(opened),
    describe,
  );
  const made = host['metaOf'](project);
  host.dispose();
  return { ...made, name, createdAt: MADE_AT };
}

export async function buildVersion040Samples() {
  const vertical = await verticalProject(SAMPLE_SKINS);
  const horizontal = horizontalProject();
  return {
    projects: [
      {
        file: 'project-horizontal.json',
        id: V040_HORIZONTAL_ID,
        meta: meta('Format sample', horizontal),
        project: horizontal,
      },
      {
        file: 'project-vertical.json',
        id: V040_VERTICAL_ID,
        meta: meta('Format sample (Vertical)', vertical),
        project: vertical,
      },
    ],
    layoutPresets: [
      {
        file: 'layout-preset-vertical.json',
        id: V040_LAYOUT_PRESET_ID,
        preset: verticalLayoutPreset(vertical),
      },
    ],
  };
}
