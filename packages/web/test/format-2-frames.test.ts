/**
 * The frames some clips of the format 2 sample project (`packages/core/test/fixtures/format-2`)
 * draw, as the frame trees their styles make from what the file stores (the style, the options,
 * the theme, the skin of the mod icons, the rows typed for the leaderboard), and the frame of its
 * thumbnail. The trees are in snapshot files made when the sample was made: a later version that
 * draws one of these clips differently shows up as a change to its file. The sample is never made
 * again after the release that first writes format 2, and these files are not to be accepted
 * (`vitest -u`) to make a test pass: a changed frame is a change to how an old file draws.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { modIconRef } from '@ord/core';
import type {
  ComponentTheme,
  LeaderboardRow,
  ModIconLookup,
  OptionValues,
  RowId,
  StylePackManifest,
  Value,
} from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import { CLASSIC_THEME } from '@ord/core';
import { frameIn } from '../../core/test/set-pack-states.ts';
import { cardFrame, ONLINE } from '../../core/test/card-fixtures.ts';
import { outline } from '../../core/test/set-pack-outline.ts';
import { thumbnailFrame } from '../../core/test/thumbnail-pack-fixtures.ts';
import { leaderboardRowItems, leaderboardRowMods } from '../src/render/pack/leaderboard-items.ts';
import { paramValues } from '../src/render/pack/pack-params.ts';
import { packSourceOf } from '../src/render/pack/installed-packs.ts';

// biome-ignore lint/suspicious/noExplicitAny: parsed JSON of the sample file.
type Json = Record<string, any>;

const project = (
  JSON.parse(
    readFileSync(
      fileURLToPath(new URL('../../core/test/fixtures/format-2/project.json', import.meta.url)),
      'utf-8',
    ),
  ) as Json
).project as Json;

const manifestOf = (styleId: string): StylePackManifest => {
  const source = packSourceOf(styleId);
  if (source === undefined) throw new Error(`No style ${styleId}`);
  return source.manifest;
};

/** The icons of the skin a clip names: one for each mod, the picture the skin has (made up). */
const iconsOf = (skinId: string | undefined): ModIconLookup | null =>
  skinId === undefined
    ? null
    : (acronym) => (acronym === 'CL' ? null : { image: modIconRef(skinId, acronym), aspect: 1.25 });

const snapshot = (name: string) => `__snapshots__/format-2/${name}.txt`;

const clipOfType = (type: string): Json =>
  elementClipsOf(project.timeline).find((clip) => clip.type === type) as unknown as Json;

const sceneClip = (scene: string): Json =>
  (project.timeline.video as Json[])
    .flatMap((track) => track.clips as Json[])
    .find((clip) => clip.kind === 'scene' && clip.scene === scene)!;

/** Made-up scores of other players, as the website gives them (best first). */
const WEBSITE_ROWS: readonly LeaderboardRow[] = [8_800_000, 8_200_000, 7_900_000, 7_000_000].map(
  (score, index): LeaderboardRow => ({
    rank: null,
    username: `Rival ${index + 1}`,
    userId: 1000 + index,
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
 * The rows the leaderboard clip shows over the made-up website scores: the rows its file added,
 * with the values typed for them, and the play's own row, placed by score. (What the file stores is
 * the data; the merging of the website's scores with it is the application's and is not what this
 * checks.)
 */
function boardRows(clip: Json): LeaderboardRow[] {
  const typed = (clip.rows.edits ?? {}) as Record<string, Json>;
  const added = (clip.rows.added as Json[]).map((row): LeaderboardRow => {
    const edit = typed[`a:${row.id}`] ?? {};
    return {
      rank: null,
      username: edit.name ?? row.name,
      userId: null,
      pp: edit.pp ?? row.pp,
      score: edit.score ?? row.score,
      total: edit.score ?? row.score,
      accuracy: edit.accuracy ?? row.accuracy,
      maxCombo: edit.combo ?? row.combo,
      misses: edit.misses ?? row.misses ?? 0,
      mods: ((edit.mods ?? row.mods) as string).match(/.{2}/g) ?? [],
      grade: edit.grade ?? row.grade ?? 'A',
      live: false,
      id: `a:${row.id}` as RowId,
    };
  });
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
    .filter((row) => typed[row.id ?? '']?.shown !== false)
    .sort((a, b) => b.score - a.score)
    .map((row, index) => ({ ...row, rank: index + 1 }));
}

/** The frame of the element clip `clip` (an HUD style) with `values` over the sample play's. */
function elementFrame(clip: Json, values: Record<string, Value> = {}) {
  const manifest = manifestOf(clip.styleId);
  const theme = clip.theme as ComponentTheme;
  const params = Object.fromEntries(paramValues(manifest, clip.options as OptionValues, theme));
  return outline(frameIn(manifest, { name: 'format-2', values, params }, theme));
}

describe('the frames of the format 2 sample', () => {
  it('leaderboard in the Arc look, with its options and the rows typed for it', async () => {
    const clip = clipOfType('leaderboard');
    const rows = boardRows(clip);
    const icons = iconsOf(clip.skinId);
    const live = rows.findIndex((row) => row.live);
    const text = elementFrame(clip, {
      'leaderboard.rows': leaderboardRowItems(rows, null, 'stable', undefined, null, icons),
      'leaderboard.rowMods': leaderboardRowMods(rows, icons),
      'leaderboard.order': 'score',
      'leaderboard.liveRank': live + 1,
    });
    // The rows typed for the clip are what the frame shows.
    expect(text).toContain('Renamed Sample');
    expect(text).toContain('Rival 1');
    await expect(text).toMatchFileSnapshot(snapshot('leaderboard-arc'));
  });

  it('pp counter with its option, theme, place and size', async () => {
    const text = elementFrame(clipOfType('pp'));
    await expect(text).toMatchFileSnapshot(snapshot('pp-counter'));
  });

  it('player card and results card with the skin of their mod icons', async () => {
    const sections = ['playerCard', 'results'].map((scene) => {
      const clip = sceneClip(scene);
      const manifest = manifestOf(clip.styleId);
      const frame = cardFrame(
        manifest,
        ONLINE,
        clip.options as Record<string, boolean | string>,
        manifest.scene!.settle!,
        clip.theme as ComponentTheme,
        undefined,
        iconsOf(clip.skinId),
      );
      return `## ${scene}\n${outline(frame)}`;
    });
    await expect(sections.join('\n')).toMatchFileSnapshot(snapshot('cards'));
  });

  it('thumbnail with its Mods size and the skin of its mod icons', async () => {
    const { thumbnail } = project;
    const frame = thumbnailFrame(
      manifestOf(thumbnail.styleId),
      thumbnail.options,
      undefined,
      { avatar: false, background: false },
      thumbnail.fields,
      undefined,
      iconsOf(thumbnail.skinId),
    );
    const text = outline(frame);
    expect(thumbnail.options.modsSize).toBe(64);
    await expect(text).toMatchFileSnapshot(snapshot('thumbnail'));
  });

  it('is drawn in the theme the file stores, not the classic one', () => {
    // A control for the snapshots: the pp counter's accent is the one the file stores.
    const clip = clipOfType('pp');
    expect(clip.theme.accent).not.toBe(CLASSIC_THEME.accent);
    expect(elementFrame(clip)).toContain('#ff7a59');
  });
});
