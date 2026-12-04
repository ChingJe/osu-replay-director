/**
 * The library's replays as rows of a leaderboard, on real replay files: a difficulty with several
 * replays lists each of them but the one being played, with what the file's own header says (read
 * here by a small reader of the `.osr` format, apart from the application's parser): the player,
 * the total score, the max combo, the misses, the mods and, from the counts, stable's accuracy.
 * The replays are local data (a replay set); the suite is skipped without them.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { localRowsOf, parseOsr } from '@ord/core';
import type { ReplayInfo } from '@ord/core';
import { expect, it } from 'vitest';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { describeReplay, replayIdOf } from '../src/model/replays.ts';

/** What the header of a stable `.osr` file says, read byte by byte. */
interface Header {
  version: number;
  md5: string | null;
  player: string | null;
  n300: number;
  n100: number;
  n50: number;
  miss: number;
  score: number;
  combo: number;
  mods: number;
}

/** Reads the header fields of an `.osr` file (the format's documented layout). */
function readHeader(bytes: Uint8Array): Header {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 1; // the game mode
  const version = view.getInt32(at, true);
  at += 4;
  const string = (): string | null => {
    const marker = view.getUint8(at++);
    if (marker === 0) return null;
    let length = 0;
    for (let shift = 0; ; shift += 7) {
      const byte = view.getUint8(at++);
      length |= (byte & 0x7f) << shift;
      if (byte < 0x80) break;
    }
    const text = new TextDecoder().decode(bytes.subarray(at, at + length));
    at += length;
    return text;
  };
  const md5 = string();
  const player = string();
  string(); // the replay's own MD5
  const n300 = view.getUint16(at, true);
  const n100 = view.getUint16(at + 2, true);
  const n50 = view.getUint16(at + 4, true);
  const miss = view.getUint16(at + 10, true);
  at += 12;
  const score = view.getInt32(at, true);
  const combo = view.getUint16(at + 4, true);
  const mods = view.getInt32(at + 7, true);
  return { version, md5, player, n300, n100, n50, miss, score, combo, mods };
}

/** Stable's mod bits and their acronyms (the ones that change a play's mods list). */
const MOD_BITS: readonly (readonly [number, string])[] = [
  [1, 'NF'],
  [2, 'EZ'],
  [4, 'TD'],
  [8, 'HD'],
  [16, 'HR'],
  [32, 'SD'],
  [64, 'DT'],
  [256, 'HT'],
  [512, 'NC'],
  [1024, 'FL'],
  [4096, 'SO'],
  [16384, 'PF'],
];

/** The acronyms of `bits` as a mods list shows them: NC stands for DT too, PF for SD. */
function acronymsOf(bits: number): string[] {
  const found = MOD_BITS.filter(([bit]) => (bits & bit) !== 0).map(([, name]) => name);
  return found.filter(
    (name) => !(name === 'DT' && found.includes('NC')) && !(name === 'SD' && found.includes('PF')),
  );
}

describeWithLocalData(
  'the library’s replays as leaderboard rows (local data)',
  [LOCAL_FILES.replaySetR1],
  () => {
    const folder = (): string => localPath(LOCAL_FILES.replaySetR1);

    /**
     * Every stable replay of the set that holds a header; its file's bytes are read when it is
     * listed.
     */
    function headers() {
      return readdirSync(folder())
        .filter((name) => name.endsWith('.osr'))
        .map((name) => ({ name, bytes: readFileSync(path.join(folder(), name)) }))
        .map(({ name, bytes }) => ({ name, bytes, header: readHeader(bytes) }))
        .filter(({ header }) => header.version < 30_000_000 && header.md5 !== null);
    }

    /** What the library would list of a replay file. */
    function listed(replay: ReturnType<typeof headers>[number]): ReplayInfo {
      return {
        id: `imported:${replayIdOf(replay.bytes)}`,
        ...describeReplay(parseOsr(replay.bytes), replay.name),
      };
    }

    it('lists each replay of a difficulty but the one played, with what its header says', () => {
      const replays = headers();
      const byMap = new Map<string, typeof replays>();
      for (const replay of replays) {
        byMap.set(replay.header.md5!, [...(byMap.get(replay.header.md5!) ?? []), replay]);
      }
      const [md5, group] = [...byMap].sort((a, b) => b[1].length - a[1].length)[0]!;
      expect(group.length).toBeGreaterThanOrEqual(3);
      // The library lists the replays of this difficulty and of a few others.
      const others = [...byMap]
        .filter(([other]) => other !== md5)
        .slice(0, 5)
        .flatMap(([, list]) => list.slice(0, 2));
      expect(others.length).toBeGreaterThan(0);
      const infos = [...group, ...others].map(listed);
      const played = infos[0]!;
      const rows = localRowsOf(infos, md5, played.id);
      // The other replays of the difficulty, none of another, and not the one played.
      expect(rows.map((row) => row.id).sort()).toEqual(
        infos
          .slice(1, group.length)
          .map((info) => `r:${info.id.slice('imported:'.length)}`)
          .sort(),
      );
      for (const [at, { header }] of group.slice(1).entries()) {
        const row = rows.find((candidate) => candidate.id === `r:${infos[at + 1]!.id.slice(9)}`)!;
        const judged = header.n300 + header.n100 + header.n50 + header.miss;
        expect(row).toMatchObject({
          name: (header.player ?? '').trim().slice(0, 40) || 'Unknown player',
          source: 'imported',
          client: 'stable',
          score: header.score,
          combo: header.combo,
          misses: header.miss,
        });
        expect(row.mods.sort()).toEqual(acronymsOf(header.mods).sort());
        // Stable's accuracy from the counts: 300s, 100s and 50s weighted 1, 1/3 and 1/6.
        const accuracy =
          judged === 0
            ? 1
            : (300 * header.n300 + 100 * header.n100 + 50 * header.n50) / (300 * judged);
        expect(row.accuracy).toBeCloseTo(accuracy, 12);
        // The pp is the library's own: whatever the table has, nothing is worked out here.
        expect(row.pp).toBeNull();
      }
    });

    it('takes the pp the library table holds, as it is', () => {
      const all = headers();
      const [first, second] = all.filter((replay) => replay.header.md5 === all[0]!.header.md5);
      expect(second).toBeDefined();
      const infos = [listed(first!), { ...listed(second!), pp: 321.5 }];
      const rows = localRowsOf(infos, first!.header.md5!, null);
      expect(rows.map((row) => row.pp)).toEqual([null, 321.5]);
    });
  },
);
