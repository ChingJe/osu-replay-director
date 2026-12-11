/**
 * The extreme data set (`test-support/extreme-data.ts`): the variants are what they say, so that
 * the checks that run on them are looking at the extremes they name.
 */
import { describe, expect, it } from 'vitest';
import { EXTREME_VARIANTS, extremeFor } from '../../../test-support/extreme-data.ts';

const named = (name: string) => EXTREME_VARIANTS.find((variant) => variant.name === name)!;

describe('the extreme data set', () => {
  it('has variants with their own names, each for at least one surface', () => {
    const names = EXTREME_VARIANTS.map((variant) => variant.name);
    expect(new Set(names).size).toBe(names.length);
    for (const variant of EXTREME_VARIANTS) expect(variant.surfaces.length).toBeGreaterThan(0);
    for (const surface of ['card', 'hud', 'thumbnail'] as const) {
      expect(extremeFor(surface).length).toBeGreaterThan(3);
    }
  });

  it('has the longest texts osu! lets through, and a thumbnail that carries them', () => {
    const { scene, thumbnail } = named('long-latin');
    expect(scene.beatmap.title).toHaveLength(80);
    expect(scene.beatmap.artist).toHaveLength(80);
    expect(scene.beatmap.version).toHaveLength(80);
    expect(scene.beatmap.creator).toHaveLength(15);
    expect(scene.player.name).toHaveLength(15);
    expect(thumbnail.values.title).toHaveLength(80);
    expect(thumbnail.values.player).toHaveLength(15);
  });

  it('has full-width titles in three languages, and a player name of ASCII only', () => {
    const { scene } = named('cjk');
    for (const text of [scene.beatmap.title, scene.beatmap.artist, scene.beatmap.version]) {
      expect(text).toMatch(/[぀-ヿ㐀-鿿가-힯]/);
    }
    expect(scene.player.name).toMatch(/^[\x20-\x7e]+$/);
    expect(scene.player.name).toMatch(/[[\]_ -]/);
  });

  it('has the widest numbers every field holds', () => {
    const { scene, hud } = named('big-numbers');
    expect(scene.play.pp).toBeCloseTo(1_234.56);
    expect(scene.play.score).toBe(2_147_483_647);
    expect(scene.play.maxCombo).toBe(99_999);
    expect(scene.player.online!.globalRank).toBe(9_999_999);
    expect(scene.beatmap.stars).toBeCloseTo(15.99);
    expect(scene.beatmap.bpm).toEqual({ main: 999, min: 0.5, max: 999 });
    expect(scene.beatmap.lengthMs).toBeGreaterThan(3_600_000);
    expect(scene.online!.topPlays.some((score) => score.pp! > 1000)).toBe(true);
    expect(scene.online!.topPlays.every((score) => score.pp! <= 1500)).toBe(true);
    expect(hud.score).toBe(2_147_483_647);
  });

  it('has a heavy set of mods that lazer allows together, out of order, with settings', () => {
    const { scene } = named('heavy-mods');
    const acronyms = scene.play.mods.map((mod) => mod.acronym);
    expect(new Set(acronyms).size).toBe(acronyms.length);
    expect(acronyms.length).toBeGreaterThanOrEqual(8);
    expect(acronyms.length).toBeLessThanOrEqual(10);
    expect(acronyms).not.toEqual([...acronyms].sort());
    // Sets of which lazer lets at most one be played (`MultiMod` groups and `IncompatibleMods`).
    const exclusive = [
      ['EZ', 'HR', 'DA'],
      ['HR', 'MR'],
      ['NF', 'SD', 'PF', 'AC'],
      ['HT', 'DC', 'DT', 'NC'],
      ['HD', 'TC'],
      ['FL', 'BL'],
      ['RX', 'AP', 'AT', 'CN'],
      ['SO', 'RX', 'AP', 'AT', 'CN'],
      ['CL', 'ST'],
    ];
    for (const group of exclusive) {
      expect(acronyms.filter((acronym) => group.includes(acronym)).length).toBeLessThanOrEqual(1);
    }
    expect(scene.play.mods.find((mod) => mod.acronym === 'DT')!.settings).toEqual({
      speed_change: 1.37,
    });
  });

  it('has a card without the website, six mods that go together and a name of 15 wide letters', () => {
    const { scene, surfaces } = named('offline-six-mods');
    expect(surfaces).toEqual(['card']);
    expect(scene).toMatchObject({ online: null, player: { online: null } });
    expect(scene.player.name).toBe('W'.repeat(15));
    const acronyms = scene.play.mods.map((mod) => mod.acronym);
    expect(acronyms).toHaveLength(6);
    expect(new Set(acronyms).size).toBe(6);
    for (const group of [
      ['NF', 'SD', 'PF', 'AC'],
      ['FL', 'BL'],
      ['HT', 'DC', 'DT', 'NC'],
    ]) {
      expect(acronyms.filter((acronym) => group.includes(acronym)).length).toBeLessThanOrEqual(1);
    }
  });

  it('has a play older than the best scores it is shown with, and one with nothing known', () => {
    const old = named('old-replay').scene;
    expect(new Date(old.player.playedAt!).getFullYear()).toBe(2012);
    expect(old.online!.topPlays.every((score) => score.endedAt > old.player.playedAt!)).toBe(true);
    const empty = named('empty').scene;
    expect(empty).toMatchObject({ online: null, player: { online: null }, play: { auto: true } });
    expect(empty.beatmap.title).toBe('');
  });

  it('has boards with the play first, last, outside, tied and alone', () => {
    const live = (name: string) =>
      (named(name).hud['leaderboard.rows'] as { live: boolean; rank: number | null }[]).findIndex(
        (row) => row.live,
      );
    expect(live('board-first')).toBe(0);
    expect(live('board-last')).toBe(49);
    expect(named('board-last').hud['leaderboard.rows']).toHaveLength(50);
    expect(named('board-outside').scene.online!.leaderboardRank).toBeNull();
    const tied = named('board-tied').hud['leaderboard.rows'] as { score: number }[];
    expect(new Set(tied.map((row) => row.score)).size).toBeLessThan(tied.length - 1);
    expect(named('board-one-row').hud['leaderboard.rows']).toHaveLength(1);
  });

  it('has perfect plays: 100.00 % and SS, in gold and in silver with Hidden', () => {
    for (const name of ['perfect', 'perfect-silver']) {
      const { scene, hud, thumbnail } = named(name);
      expect(scene.play.accuracy).toBe(1);
      expect(scene.play.counts).toMatchObject({ count100: 0, count50: 0, countMiss: 0 });
      expect(hud).toMatchObject({ 'accuracy.text': '100.00', grade: 'SS' });
      expect(thumbnail.values.acc).toBe('100.00');
    }
    expect(named('perfect').scene.play.grade).toBe('X');
    expect(named('perfect-silver').scene.play.grade).toBe('XH');
    expect(named('perfect-silver').scene.play.mods.map((mod) => mod.acronym)).toEqual(['HD']);
    expect(named('perfect').hud['grade.colour']).not.toEqual(
      named('perfect-silver').hud['grade.colour'],
    );
  });

  it('has a failed play with values of 1 to 5', () => {
    const { scene, thumbnail } = named('failed');
    expect(scene.play).toMatchObject({ grade: 'F', pp: null });
    expect(Object.values(scene.play.counts).sort()).toEqual([1, 2, 3, 5]);
    expect(thumbnail.status.failed).toBe(true);
  });
});
