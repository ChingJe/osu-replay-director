/**
 * What the cards read of a profile and a list of best scores, from real answers of the website
 * (the recordings in `api-fixtures/`, a profile with a preset cover and no badges, and
 * `api-fixtures-badges/`, one with a custom cover and many badges), mapped as the client maps
 * them and laid in a made-up play. Every expectation is read from the recorded JSON here, never
 * from the code it checks, and no name, id or badge of a player is written in this file: the
 * answers are picked by the step the manifest gives them.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  MAX_BADGE_LIST,
  isWebsitePictureUrl,
  scenePictureUrls,
  sceneValues,
  websitePictureKind,
} from '@ord/core';
import type { Item, OsuScore, OsuUser, SceneData } from '@ord/core';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  LOCAL_FILES,
  describeWithLocalData,
  localPath,
} from '../../../../test-support/local-data.ts';
import { sampleSceneData } from '../../../../test-support/scene-data.ts';
import { mapScore, mapUser } from '../../src/osu-api/mapping.ts';

interface Manifest {
  requests: { file: string; step: string }[];
}

/** The parts of a recorded profile this test reads. */
interface RawUser {
  cover: { url: string; custom_url: string | null };
  country: { code: string; name: string };
  badges: {
    description: string;
    image_url: string;
    'image@2x_url'?: string;
  }[];
}

/** The parts of a recorded best score this test reads. */
interface RawScore {
  beatmap: { version: string };
  beatmapset: { title: string; covers: { card: string } };
}

/** A recording: its answers by step, read from its manifest. */
function recording(manifestFile: string): { read(step: string): unknown } {
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as Manifest;
  return {
    read(step) {
      const entry = manifest.requests.find((request) => request.step === step);
      if (entry === undefined) throw new Error(`The recording has no ${step}`);
      return JSON.parse(readFileSync(path.join(path.dirname(manifestFile), entry.file), 'utf8'));
    },
  };
}

/** A made-up hash for an address, as the picture store would give it. */
function hashOf(url: string): string {
  return [...url]
    .reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 7)
    .toString(16)
    .padStart(8, '0')
    .repeat(8);
}

const SETS = [
  { name: 'the profile with a preset cover', file: LOCAL_FILES.apiFixturesManifest, custom: false },
  {
    name: 'the profile with a custom cover and badges',
    file: LOCAL_FILES.apiFixturesBadgesManifest,
    custom: true,
  },
] as const;

for (const set of SETS) {
  describeWithLocalData(`the cards’ data of ${set.name}`, [set.file], () => {
    let rawUser: RawUser;
    let rawBest: RawScore[];
    let user: OsuUser;
    let best: OsuScore[];

    beforeAll(() => {
      const recorded = recording(localPath(set.file));
      rawUser = recorded.read('userByName') as RawUser;
      rawBest = recorded.read('userBest') as RawScore[];
      user = mapUser(rawUser, 0);
      best = rawBest.map((score) => mapScore(score));
    });

    it('gives the cover the profile shows, of the kind the website gives it', () => {
      expect(user.coverUrl).toBe(rawUser.cover.url);
      expect(isWebsitePictureUrl(user.coverUrl!)).toBe(true);
      expect(websitePictureKind(user.coverUrl!)).toBe('cover');
      // A custom cover is the player's own photograph; the other is one of the website's presets.
      expect(rawUser.cover.custom_url !== null).toBe(set.custom);
      expect(
        user.coverUrl!.includes(set.custom ? '/user-profile-covers/' : '/user-cover-presets/'),
      ).toBe(true);
    });

    it('gives the country by the name the website writes', () => {
      expect(user.countryName).toBe(rawUser.country.name);
      expect(user.countryName!.length).toBeGreaterThan(0);
    });

    it('counts all the badges and lists the first eight, in the website’s order', () => {
      expect(user.badges).toBe(rawUser.badges.length);
      const expected = rawUser.badges.slice(0, MAX_BADGE_LIST);
      expect(user.badgeList).toHaveLength(expected.length);
      expected.forEach((badge, index) => {
        const mapped = user.badgeList[index]!;
        expect(mapped.description).toBe(badge.description);
        // The larger picture when the website has one.
        expect(mapped.imageUrl).toBe(badge['image@2x_url'] ?? badge.image_url);
        expect(websitePictureKind(mapped.imageUrl)).toBe('badge');
      });
    });

    it('gives each best score the title, difficulty and card cover of its beatmap', () => {
      expect(best).toHaveLength(rawBest.length);
      expect(best.length).toBeGreaterThan(0);
      rawBest.forEach((raw, index) => {
        expect(best[index]!.beatmap, `score ${index}`).toEqual({
          title: raw.beatmapset.title,
          version: raw.beatmap.version,
          coverUrl: raw.beatmapset.covers.card,
        });
        expect(websitePictureKind(raw.beatmapset.covers.card)).toBe('beatmapCover');
      });
    });

    describe('in a made-up play', () => {
      let data: SceneData;
      let values: Map<string, unknown>;
      const list = (name: string): readonly Item[] => values.get(name) as readonly Item[];

      beforeAll(() => {
        data = sampleSceneData({ online: true, failed: false });
        data.player.online = user;
        const index = best.filter((score) => (score.pp ?? 0) > data.play.pp!).length;
        data.online = { ...data.online!, topPlays: best, topPlayIndex: index };
        // Every picture the scene asks for is had.
        const urls = scenePictureUrls({ user, topPlays: best, topPlayIndex: index });
        data.pictures = Object.fromEntries(urls.map((url) => [url, hashOf(url)]));
        values = sceneValues(data);
      });

      it('shows the cover and the badges by the hash of their downloaded pictures', () => {
        expect(values.get('player.cover')).toEqual({
          kind: 'image',
          source: 'picture',
          id: hashOf(rawUser.cover.url),
        });
        const badges = list('player.badgeImages');
        expect(badges).toHaveLength(Math.min(MAX_BADGE_LIST, rawUser.badges.length));
        badges.forEach((badge, index) => {
          const raw = rawUser.badges[index]!;
          expect(badge.description).toBe(raw.description);
          expect(badge.image).toEqual({
            kind: 'image',
            source: 'picture',
            id: hashOf(raw['image@2x_url'] ?? raw.image_url),
          });
        });
        expect(values.get('player.badges')).toBe(String(rawUser.badges.length));
        expect(values.get('player.countryName')).toBe(rawUser.country.name);
      });

      it('lists the rows in view with their titles and covers, and no others', () => {
        const rows = list('online.topPlays');
        const first = values.get('online.topPlays.first') as number;
        expect(rows).toHaveLength(rawBest.length + 1);
        let covered = 0;
        for (const row of rows.filter((entry) => entry.live === false)) {
          const raw = rawBest[row.at as number]!;
          expect(row.title).toBe(raw.beatmapset.title);
          expect(row.version).toBe(raw.beatmap.version);
          const place = (row.rank as number) - 1;
          const inView = place >= first && place < first + 9;
          expect(row.cover !== null, `place ${place + 1}`).toBe(inView);
          if (inView) {
            covered++;
            expect(row.cover).toEqual({
              kind: 'image',
              source: 'picture',
              id: hashOf(raw.beatmapset.covers.card),
            });
          }
        }
        // Nine places are in view (fewer at the end of the list), one of them this play's own.
        const index = data.online!.topPlayIndex!;
        const places = Math.min(9, rows.length - first);
        const ownInView = index >= first && index < first + 9;
        expect(covered).toBe(places - (ownInView ? 1 : 0));
        // The first row in view is this play's place less three, or less when the list ends.
        expect(first).toBe(Math.min(Math.max(0, index - 3), Math.max(0, rows.length - 8)));
      });

      it('asks the website for no more pictures than a card shows', () => {
        const urls = scenePictureUrls({
          user,
          topPlays: best,
          topPlayIndex: data.online!.topPlayIndex,
        });
        expect(urls.length).toBeLessThanOrEqual(1 + MAX_BADGE_LIST + 9);
        expect(new Set(urls).size).toBe(urls.length);
        expect(urls.every(isWebsitePictureUrl)).toBe(true);
      });
    });
  });
}
