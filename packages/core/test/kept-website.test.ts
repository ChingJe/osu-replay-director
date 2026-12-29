import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MAX_KEPT_BOARDS,
  MAX_KEPT_PICTURES,
  MAX_PROJECT_BYTES,
  keptBoardKey,
  readKeptWebsite,
} from '../src/index.ts';
import type { KeptWebsite } from '../src/index.ts';

/** The format as first written: every later version must read it. */
const stored = (): KeptWebsite =>
  JSON.parse(
    readFileSync(new URL('./fixtures/kept-website-1.json', import.meta.url), 'utf-8'),
  ) as KeptWebsite;

/** `change` applied to the stored sample reads as nothing. */
function refused(change: (kept: KeptWebsite) => void): void {
  const kept = stored();
  change(kept);
  expect(readKeptWebsite(kept)).toBeNull();
}

describe('readKeptWebsite', () => {
  it('reads the stored sample as it is', () => {
    const kept = stored();
    expect(readKeptWebsite(kept)).toBe(kept);
  });

  it('takes a part that was not had as absent, and one the website has not as null', () => {
    const none = { boards: [], avatars: [], pictures: [] };
    expect(readKeptWebsite(none)).toEqual(none);
    const hasNo = { value: null, fetchedAt: 1 };
    const kept = { ...none, beatmap: hasNo, player: hasNo, topPlays: hasNo };
    expect(readKeptWebsite(kept)).toEqual(kept);
  });

  it('refuses what is not the format', () => {
    for (const value of [undefined, null, 'x', [], {}, { boards: [], avatars: [] }]) {
      expect(readKeptWebsite(value)).toBeNull();
    }
    refused((kept) => Object.assign(kept, { extra: 1 }));
    refused((kept) => Reflect.deleteProperty(kept.beatmap!, 'fetchedAt'));
    refused((kept) => Object.assign(kept.beatmap!.value!, { status: 'gone' }));
    refused((kept) => Object.assign(kept.player!.value!, { username: 'x'.repeat(65) }));
    refused((kept) => (kept.player!.fetchedAt = -1));
    refused((kept) => (kept.topPlays!.value![0]!.accuracy = 2));
    refused((kept) => (kept.boards[0]!.mods = ['hd']));
    refused((kept) => kept.boards.push({ mods: ['DT', 'HD'], scores: null, fetchedAt: 1 }));
    refused((kept) => (kept.avatars[1]!.userId = kept.avatars[0]!.userId));
    refused((kept) => (kept.avatars[0]!.sha256 = '../x'));
    refused((kept) => (kept.pictures[0]!.url = 'https://example.com/a.png'));
    refused((kept) => kept.pictures.push({ ...kept.pictures[0]! }));
  });

  it('takes the players of the other plays, each play once', () => {
    const { player, topPlays } = stored();
    const others = [{ play: 2 as const, player: player!, topPlays: topPlays! }];
    const kept = { ...stored(), others };
    expect(readKeptWebsite(kept)).toBe(kept);
    refused((data) => (data.others = [...others, ...others]));
    refused((data) => Object.assign(data, { others: [{ ...others[0], play: 1 }] }));
    refused((data) => Object.assign(data, { others: [{ ...others[0], boards: [] }] }));
    refused((data) => Object.assign(data, { others: [{ play: 2, player: { value: 'x' } }] }));
  });

  it('holds as many boards and pictures as a project may, and no more', () => {
    const board = (i: number) => ({ mods: [`M${i}`], scores: null, fetchedAt: 1 });
    const avatar = (i: number) => ({ userId: i + 1, sha256: 'a'.repeat(64) });
    const full = {
      boards: Array.from({ length: MAX_KEPT_BOARDS }, (_, i) => board(i)),
      avatars: Array.from({ length: MAX_KEPT_PICTURES }, (_, i) => avatar(i)),
      pictures: [],
    };
    expect(readKeptWebsite(full)).toEqual(full);
    expect(
      readKeptWebsite({ ...full, boards: [...full.boards, board(MAX_KEPT_BOARDS)] }),
    ).toBeNull();
    expect(
      readKeptWebsite({ ...full, avatars: [...full.avatars, avatar(MAX_KEPT_PICTURES)] }),
    ).toBeNull();
  });

  it('fits in a project file with every board full', () => {
    const sample = stored();
    const score = sample.boards[0]!.scores![0]!;
    const scores = Array.from({ length: 100 }, (_, i) => ({ ...score, scoreId: i + 1 }));
    const full = {
      ...sample,
      boards: Array.from({ length: MAX_KEPT_BOARDS }, (_, i) => ({
        mods: [`M${i}`],
        scores,
        fetchedAt: 1,
      })),
    };
    const text = JSON.stringify(full);
    expect(text.length).toBeLessThan(MAX_PROJECT_BYTES);
    expect(readKeptWebsite(JSON.parse(text))!.boards).toHaveLength(MAX_KEPT_BOARDS);
  });

  it('names a board by its mods whatever their order', () => {
    expect(keptBoardKey(['HD', 'DT'])).toBe(keptBoardKey(['DT', 'HD']));
    expect(keptBoardKey([])).not.toBe(keptBoardKey(['HD']));
  });
});
