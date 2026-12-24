/** What the thumbnail and the YouTube text draw of the website, by what was typed. */
import { describe, expect, it } from 'vitest';
import { newThumbnailDesign } from '@ord/core';
import type { ThumbnailDesign, YoutubeTemplates } from '@ord/core';
import { thumbnailPlayerNeeds, youtubeNeeds } from '../src/thumbnail/website-places.ts';

const design = newThumbnailDesign();

const typed = (token: string, text: string): ThumbnailDesign => ({
  ...design,
  fields: { ...design.fields, [token]: { kind: 'manual', text } },
});

const templates = (title: string): YoutubeTemplates => ({ title, description: '' });

describe('the thumbnail’s Player section', () => {
  it('reads the profile while nothing of the player is typed', () => {
    expect(thumbnailPlayerNeeds(design)).toMatchObject({ player: true, untyped: true });
  });

  it('is no longer left to Auto once a value of the player is typed', () => {
    expect(thumbnailPlayerNeeds(typed('player', 'Made Up')).untyped).toBe(false);
  });
});

describe('the YouTube text', () => {
  it('reads nothing of templates that write no website value', () => {
    const needs = youtubeNeeds(design, templates('{player} - {title}'));
    expect(needs).toMatchObject({ player: false, boards: [] });
  });

  it('reads the profile for the country, until it is typed', () => {
    expect(youtubeNeeds(design, templates('{country}')).player).toBe(true);
    expect(youtubeNeeds(typed('country', 'NZ'), templates('{country}')).player).toBe(false);
  });

  it('reads the website’s scores for the place, until it is typed', () => {
    const board = { ...design, options: { ...design.options, scoresFrom: 'osuWebsite' } };
    expect(youtubeNeeds(board, templates('#{rank}')).boards).toHaveLength(1);
    const own = { ...board, fields: { ...board.fields, rank: { kind: 'manual', text: '3' } } };
    expect(youtubeNeeds(own as ThumbnailDesign, templates('#{rank}')).boards).toEqual([]);
  });
});
