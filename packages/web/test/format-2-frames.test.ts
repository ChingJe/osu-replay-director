/**
 * The frames some clips of the format 2 sample project (`packages/core/test/fixtures/format-2`)
 * draw, as the frame trees their styles make from what the file stores (the style, the options,
 * the theme, the skin of the mod icons, the rows typed for the leaderboard), and the frame of its
 * thumbnail. The trees are in snapshot files made when the sample was made: a later version that
 * draws one of these clips differently shows up as a change to its file. The sample is never made
 * again after the release that first writes format 2, and these files are not to be accepted
 * (`vitest -u`) to make a test pass: a changed frame is a change to how an old file draws.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_STYLES, CLASSIC_THEME, projectWithAddedOptions } from '@ord/core';
import type { ComponentTheme } from '@ord/core';
import { elementClipsOf } from '@ord/core/edit';
import { cardFrame, ONLINE } from '../../core/test/card-fixtures.ts';
import { outline } from '../../core/test/set-pack-outline.ts';
import { thumbnailFrame } from '../../core/test/thumbnail-pack-fixtures.ts';
import { leaderboardRowItems, leaderboardRowMods } from '../src/render/pack/leaderboard-items.ts';
import {
  boardRowsOf,
  cardsOfScene,
  elementFrame,
  elementOfType,
  iconsOf,
  manifestOf,
} from './format-sample-frames.ts';
import { sampleJson } from './format-sample-read.ts';
import type { Json } from './format-sample-read.ts';

// Its looks completed as they are when the application reads it.
const project = projectWithAddedOptions(
  sampleJson('format-2', 'project.json').project,
  BUILTIN_STYLES,
) as Json;

const snapshot = (name: string) => `__snapshots__/format-2/${name}.txt`;

const clipOfType = (type: string): Json => elementOfType(project, type);

const sceneClip = (scene: string): Json => cardsOfScene(project, scene)[0]!;

describe('the frames of the format 2 sample', () => {
  it('leaderboard in the Arc look, with its options and the rows typed for it', async () => {
    const clip = clipOfType('leaderboard');
    const rows = boardRowsOf(clip);
    const icons = iconsOf(clip.skinId);
    const live = rows.findIndex((row) => row.live);
    const text = elementFrame(clip, {
      'leaderboard.rows': leaderboardRowItems(rows, null, 'stable', undefined, icons),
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

  it('the two caption texts the folder holds', async () => {
    const captions = elementClipsOf(project.timeline).filter((clip) => clip.type === 'text');
    expect(captions).toHaveLength(2);
    const text = captions.map((clip) => elementFrame(clip as unknown as Json)).join('\n');
    expect(text).toContain('First made-up caption');
    expect(text).toContain('Second made-up caption');
    await expect(text).toMatchFileSnapshot(snapshot('captions'));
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
      // The theme the file stores: the sets' thumbnails read their fonts and colours from it.
      thumbnail.theme,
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
