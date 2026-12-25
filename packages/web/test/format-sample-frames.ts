// What the tests of the frames of the stored samples share.
import { boardRows as appBoardRows, modIconRef, paramValues } from '@ord/core';
import type {
  ComponentTheme,
  LeaderboardRow,
  ModIconLookup,
  OptionValues,
  StylePackManifest,
  Value,
} from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import type { FrameNode } from '../../core/src/style-packs/run/frame-types.ts';
import { frameIn } from '../../core/test/set-pack-states.ts';
import { outline } from '../../core/test/set-pack-outline.ts';
import { packSourceOf } from '../src/render/pack/installed-packs.ts';
import type { Json } from './format-sample-read.ts';

export const manifestOf = (styleId: string): StylePackManifest => {
  const source = packSourceOf(styleId);
  if (source === undefined) throw new Error(`No style ${styleId}`);
  return source.manifest;
};

/** The icons of the skin a clip names: one for each mod, the picture the skin has (made up). */
export const iconsOf = (skinId: string | undefined): ModIconLookup | null =>
  skinId === undefined
    ? null
    : (acronym) => (acronym === 'CL' ? null : { image: modIconRef(skinId, acronym), aspect: 1.25 });

export const elementOfType = (project: Json, type: string): Json =>
  elementClipsOf(project.timeline).find((clip) => clip.type === type) as unknown as Json;

export const cardsOfScene = (project: Json, scene: string): Json[] =>
  (project.timeline.video as Json[])
    .flatMap((track) => track.clips as Json[])
    .filter((clip) => clip.kind === 'scene' && clip.scene === scene);

/** Made-up scores of other players, as the website gives them (best first). */
const WEBSITE_ROWS: readonly LeaderboardRow[] = [8_800_000, 8_200_000, 7_900_000, 7_000_000].map(
  (score, index): LeaderboardRow => ({
    rank: null,
    username: `Rival ${index + 1}`,
    userId: 4_200_000_101 + index,
    pp: 700 - index * 40,
    score,
    total: score,
    accuracy: 0.99 - index * 0.01,
    maxCombo: 1500 - index * 100,
    misses: index,
    mods: [['HD', 'DT'], ['HD'], ['HR'], []][index]!,
    grade: index < 2 ? 'S' : 'A',
    live: false,
  }),
);

/**
 * The rows the leaderboard clip shows over the made-up website scores: the clip's own rows as the
 * application reads them from what the file stores (`boardRows`, the list the inspector shows:
 * the rows added, the values typed for them, which are ticked), the made-up scores of other
 * players, and the play's own row, placed by score. The website scores and the play's row are
 * made up here because the function that places the play among the rows is not public.
 */
export function boardRowsOf(clip: Json): LeaderboardRow[] {
  const added = appBoardRows(
    { scores: [], order: clip.options.order, rows: clip.rows },
    { client: 'stable' },
  )
    .filter((entry) => entry.shown)
    .map((entry) => entry.row);
  const live: LeaderboardRow = {
    rank: null,
    username: 'Sample Player',
    userId: null,
    pp: 512,
    score: 8_000_000,
    total: 8_000_000,
    accuracy: 0.97,
    maxCombo: 1400,
    misses: 2,
    mods: ['HD', 'DT'],
    grade: 'S',
    live: true,
  };
  return [...WEBSITE_ROWS, ...added, live]
    .sort((a, b) => b.score - a.score)
    .map((row, index) => ({ ...row, rank: index + 1 }));
}

/** The nodes of the element clip `clip` (an HUD style) with `values` over the sample play's. */
export function elementNodes(clip: Json, values: Record<string, Value> = {}): FrameNode[] {
  const manifest = manifestOf(clip.styleId);
  const theme = clip.theme as ComponentTheme;
  const params = Object.fromEntries(paramValues(manifest, clip.options as OptionValues, theme));
  return frameIn(manifest, { name: 'sample', values, params }, theme);
}

export const elementFrame = (clip: Json, values: Record<string, Value> = {}): string =>
  outline(elementNodes(clip, values));
