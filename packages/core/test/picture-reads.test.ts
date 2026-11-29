import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS, packPictureReads } from '@ord/core';

const manifestOf = (id: string) => BUILTIN_PACKS.find((pack) => pack.manifest.id === id)!.manifest;

describe('the pictures a style pack reads', () => {
  it('finds the player’s picture and the rows’ pictures where the nodes read them', () => {
    expect(packPictureReads(manifestOf('builtin:leaderboard.arc'))).toEqual({
      player: false,
      rows: true,
    });
    expect(packPictureReads(manifestOf('builtin:playerInfo.arc'))).toEqual({
      player: true,
      rows: false,
    });
    // Variables count too: the health bar reads the picture in one.
    expect(packPictureReads(manifestOf('builtin:health.avatar')).player).toBe(true);
  });

  it('finds none in a style that draws no picture', () => {
    for (const id of ['builtin:leaderboard.classic', 'builtin:leaderboard.hairline']) {
      expect(packPictureReads(manifestOf(id)), id).toEqual({ player: false, rows: false });
    }
  });

  it('reads whole names only', () => {
    const { keyframes: _none, ...base } = manifestOf('builtin:score.classic');
    const reading = (text: string) =>
      packPictureReads({ ...base, vars: { shown: text }, root: [] });
    expect(reading('player.avatar == null').player).toBe(true);
    expect(reading('other.player.avatar').player).toBe(false);
    expect(reading('player.avatars').player).toBe(false);
    expect(reading('item.avatar').rows).toBe(true);
    expect(reading('myitem.avatar').rows).toBe(false);
  });
});
