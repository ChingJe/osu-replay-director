/**
 * The built-in cards, HUD sets and thumbnail styles drawn from real answers of the osu! API
 * (players of every rank tier and name shape, beatmaps of every kind, scores with unusual mods,
 * leaderboard places; recorded in the local data folder) and run through the text box checker
 * with the measurer that knows the widths of the shipped fonts. The cases are named by their
 * category in the recording, never by a player, a beatmap or a score. What the looks do wrong with
 * them is in `variety-looks-known.ts`.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { shapeProblems, staleEntries, unlisted } from '../../../test-support/look-allowlist.ts';
import type { Checked } from '../../../test-support/look-allowlist.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { varietyCases } from '../../../test-support/variety-looks.ts';
import type { VarietyCase } from '../../../test-support/variety-case.ts';
import { lookCases } from '../../core/test/look-cases.ts';
import type { LookCase } from '../../core/test/look-cases.ts';
import { checkVariety, varietyLookCases } from '../../core/test/variety-look-checks.ts';
import { VARIETY_KNOWN } from '../../core/test/variety-looks-known.ts';

/** The parts of the recording's manifest whose facts the cases are compared with. */
interface Manifest {
  players: {
    categories: string[];
    username: string;
    globalRank: number | null;
    countryCode: string;
    playCount: number;
    pp: number;
  }[];
  beatmaps: { category: string; title: string; version: string; artist: string }[];
  scores: { category: string; modAcronyms: string[]; username: string }[];
  positions: { category: string }[];
}

describeWithLocalData(
  'the looks drawn from real answers of many kinds of players',
  [LOCAL_FILES.apiFixturesVarietyManifest],
  () => {
    let manifest: Manifest;
    let cases: VarietyCase[];
    let looks: LookCase[];
    let checked: Checked[];

    beforeAll(() => {
      manifest = JSON.parse(
        readFileSync(localPath(LOCAL_FILES.apiFixturesVarietyManifest), 'utf8'),
      );
      cases = varietyCases();
      looks = varietyLookCases(cases);
      checked = checkVariety(looks);
      // Every look in every case is a few thousand frames: seconds alone, longer on a busy machine.
    }, 120_000);

    it('has a case for every player, beatmap, score and leaderboard place of the recording, named by category', () => {
      const names = cases.map((one) => one.name);
      expect(new Set(names).size).toBe(names.length);
      expect(names).toHaveLength(
        manifest.players.length +
          manifest.beatmaps.length +
          manifest.scores.length +
          manifest.positions.length,
      );
      for (const name of names) expect(name).toMatch(/^[a-z0-9+-]+$/);
      for (const one of manifest.players) {
        expect(names.some((name) => name.startsWith(one.categories[0]!))).toBe(true);
      }
    });

    it('gives the cards what the answers say of each player, beatmap and score', () => {
      const players = cases.slice(0, manifest.players.length);
      manifest.players.forEach((one, at) => {
        const { scene } = players[at]!;
        expect(scene.player.name).toBe(one.username);
        expect(scene.player.online?.globalRank ?? null).toBe(one.globalRank);
        expect(scene.player.online?.countryCode).toBe(one.countryCode);
        expect(scene.player.online?.playCount).toBe(one.playCount);
        expect(scene.player.online?.pp).toBe(one.pp);
        expect(scene.online?.topPlays.length).toBeGreaterThan(0);
      });
      const maps = cases.slice(
        manifest.players.length,
        manifest.players.length + manifest.beatmaps.length,
      );
      manifest.beatmaps.forEach((one, at) => {
        const { beatmap } = maps[at]!.scene;
        expect(beatmap.title).toBe(one.title);
        expect(beatmap.artist).toBe(one.artist);
        expect(beatmap.version).toBe(one.version);
      });
      const start = manifest.players.length + manifest.beatmaps.length;
      manifest.scores.forEach((one, at) => {
        const { scene } = cases[start + at]!;
        expect(scene.player.name).toBe(one.username);
        // The replay of a stable score carries Classic; the website's list does not.
        const mods = scene.play.mods
          .map((mod) => mod.acronym)
          .filter((acronym) => acronym !== 'CL');
        expect([...mods].sort()).toEqual(
          one.modAcronyms.filter((acronym) => acronym !== 'CL').sort(),
        );
      });
    });

    it('draws every look in every case', () => {
      const wanted = new Set(
        lookCases()
          .filter((one) => one.tier === 'extreme')
          .map((one) => one.pack),
      );
      expect(wanted.size).toBeGreaterThan(60);
      for (const one of cases) {
        const drawn = new Set(
          looks.filter((look) => look.where === one.name).map((look) => look.pack),
        );
        expect(
          [...wanted].filter((pack) => !drawn.has(pack)),
          one.name,
        ).toEqual([]);
      }
      // The leaderboards are drawn with the players' pictures and without them.
      for (const one of cases) {
        const names = new Set(
          looks
            .filter((look) => look.pack.startsWith('builtin:leaderboard.'))
            .map((look) => look.where),
        );
        expect(names.has(one.name), one.name).toBe(true);
        expect(names.has(`${one.name}, no picture`), one.name).toBe(true);
      }
      // A frame with no text would pass every check: the looks do draw the cases' texts.
      for (const kind of ['playerCard', 'beatmapCard', 'results', 'leaderboard', 'thumbnail']) {
        const texts = checked.filter((entry) => entry.pack.startsWith(`builtin:${kind}.`));
        expect(texts.length, kind).toBeGreaterThan(0);
        const empty = texts.filter((entry) => entry.report.texts.length === 0);
        expect(
          empty.map((entry) => `${entry.pack} | ${entry.where}`),
          kind,
        ).toEqual([]);
      }
    });

    it('have no overlap, overflow or squeeze that is not on the list of known ones', () => {
      expect(unlisted(checked, VARIETY_KNOWN, true)).toEqual([]);
    });

    it('leave no entry of the list of known ones that does not match where it says it does', () => {
      expect(staleEntries(checked, VARIETY_KNOWN, process.platform)).toEqual([]);
    });

    it('give every known one a reason, a measurer and a tier', () => {
      expect(shapeProblems(VARIETY_KNOWN, ['font-widths'])).toEqual([]);
    });
  },
);
