import { describe, expect, it } from 'vitest';
import { SCENE_FIELDS, sceneText } from '../src/index.ts';
import type { SceneData, SceneField } from '../src/index.ts';
import { sceneValues } from '../src/style-packs/run/scene-values.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';

const ONLINE = sampleSceneData({ online: true, failed: false });
const OFFLINE = sampleSceneData({ online: false, failed: false });
const FAILED = sampleSceneData({ online: true, failed: true });

/** The text of every field for the sample online play (the date in local time). */
const EXPECTED: Record<SceneField, string | null> = {
  'player.name': 'Sample Player',
  'player.playedAt': '2026-10-12',
  'player.country': 'FI',
  'player.countryName': 'Finland',
  'player.globalRank': '#1,284',
  'player.countryRank': '#42',
  'player.pp': '9,872pp',
  'player.accuracy': '98.41%',
  'player.playCount': '84,231',
  'player.playTime': '1,203 h',
  'player.level': '102',
  'player.badges': '3',
  'beatmap.title': 'Velvet Horizon',
  'beatmap.artist': 'Lumen Drift',
  'beatmap.version': 'Crimson Insane',
  'beatmap.creator': 'Kaelin',
  'beatmap.stars': '7.21',
  'beatmap.bpm': '270',
  'beatmap.length': '2:08',
  'beatmap.maxCombo': '1,284x',
  'beatmap.cs': '4.0',
  'beatmap.ar': '10.33',
  'beatmap.od': '9.78',
  'beatmap.hp': '6.0',
  'beatmap.arMs': '400 ms',
  'beatmap.odMs': '±21 ms',
  'beatmap.csPx': '36 px',
  'beatmap.base.cs': '4.0',
  'beatmap.base.ar': '9.0',
  'beatmap.base.od': '8.0',
  'beatmap.base.hp': '6.0',
  'beatmap.base.bpm': '180',
  'beatmap.base.length': '3:12',
  'beatmap.favourites': '2,931',
  'beatmap.playCount': '1,204,331',
  'beatmap.passRate': '12.00%',
  'beatmap.rankedDate': '2025-03-14',
  'beatmap.status': 'Ranked',
  'play.score': '52,418,270',
  'play.accuracy': '98.71%',
  'play.maxCombo': '1,201x',
  'play.grade': 'S',
  'play.mods': 'HD DT',
  'play.pp': '584pp',
  'play.fcPp': '617pp',
  'play.ssPp': '703pp',
  'play.count300': '912',
  'play.count100': '18',
  'play.count50': '0',
  'play.countMiss': '0',
  'play.failedAt': null,
  'play.failedFraction': null,
  'play.calculator': 'official calculator, 2026.718.0',
  'online.leaderboardRank': '#1',
  'online.leaderboardFilter': null,
  'online.totalPp': '9,872 → 9,901pp',
};

/** `data` changed by `edit` (on a copy). */
function edited(data: SceneData, edit: (copy: SceneData) => void): SceneData {
  const copy = structuredClone(data);
  edit(copy);
  return copy;
}

describe('sceneText', () => {
  it('formats every field of a passed play with the API', () => {
    for (const field of SCENE_FIELDS)
      expect([field, sceneText(ONLINE, field)]).toEqual([field, EXPECTED[field]]);
  });

  it('has no text for the online fields without the API', () => {
    const online = SCENE_FIELDS.filter(
      (field) =>
        field.startsWith('online.') ||
        [
          'player.country',
          'player.countryName',
          'player.globalRank',
          'player.countryRank',
          'player.pp',
        ].includes(field) ||
        ['player.accuracy', 'player.playCount', 'player.playTime', 'player.level'].includes(
          field,
        ) ||
        field === 'player.badges' ||
        ['beatmap.favourites', 'beatmap.playCount', 'beatmap.passRate'].includes(field) ||
        ['beatmap.rankedDate', 'beatmap.status'].includes(field),
    );
    for (const field of SCENE_FIELDS) {
      const text = sceneText(OFFLINE, field);
      if (online.includes(field)) expect([field, text]).toEqual([field, null]);
      else if (!field.startsWith('play.failed'))
        expect([field, text]).toEqual([field, EXPECTED[field]]);
    }
  });

  it('writes the ranked date in the same zone as the date of the play', () => {
    const at = Date.UTC(2024, 0, 15, 11);
    for (const [utcOffset, date] of [
      [14 * 60, '2024-01-16'],
      [-12 * 60, '2024-01-14'],
    ] as const) {
      const data = edited(ONLINE, (copy) => {
        copy.player.utcOffset = utcOffset;
        copy.player.playedAt = at;
        copy.beatmap.online!.rankedDate = at;
      });
      expect(sceneText(data, 'player.playedAt')).toBe(date);
      expect(sceneText(data, 'beatmap.rankedDate')).toBe(date);
      expect(sceneValues(data).get('beatmap.rankedDate')).toBe(date);
    }
  });

  it('writes where a failed play failed and how far it got', () => {
    expect(sceneText(FAILED, 'play.failedAt')).toBe('1:29');
    expect(sceneText(FAILED, 'play.failedFraction')).toBe('70%');
    expect(sceneText(FAILED, 'play.grade')).toBe('F');
    expect(sceneText(FAILED, 'play.pp')).toBeNull();
    expect(sceneText(FAILED, 'online.totalPp')).toBeNull();
    expect(sceneText(FAILED, 'online.leaderboardRank')).toBeNull();
    // Rounded down: 99.9 % of the map is not all of it.
    const almost = edited(FAILED, (data) => {
      data.play.failed = { atMs: 0, fraction: 0.999 };
    });
    expect(sceneText(almost, 'play.failedFraction')).toBe('99%');
    expect(sceneText(almost, 'play.failedAt')).toBe('0:00');
  });

  it('writes grades as the game shows them', () => {
    const grades = { XH: 'SS', X: 'SS', SH: 'S', S: 'S', A: 'A', B: 'B', C: 'C', D: 'D', F: 'F' };
    for (const [grade, letter] of Object.entries(grades)) {
      const data = edited(ONLINE, (copy) => {
        copy.play.grade = grade as SceneData['play']['grade'];
      });
      expect(sceneText(data, 'play.grade')).toBe(letter);
    }
  });

  it('writes mods as acronyms, leaving out Classic, NM for none', () => {
    const withMods = (acronyms: string[]): string | null =>
      sceneText(
        edited(ONLINE, (data) => {
          data.play.mods = acronyms.map((acronym) => ({ acronym }));
        }),
        'play.mods',
      );
    expect(withMods([])).toBe('NM');
    expect(withMods(['CL'])).toBe('NM');
    expect(withMods(['hd', 'CL', 'HR'])).toBe('HD HR');
  });

  it('writes a BPM range when the tempo changes', () => {
    const bpm = (main: number, min: number, max: number): string | null =>
      sceneText(
        edited(ONLINE, (data) => {
          data.beatmap.bpm = { main, min, max };
        }),
        'beatmap.bpm',
      );
    expect(bpm(180, 180, 180)).toBe('180');
    expect(bpm(180.4, 179.6, 180.2)).toBe('180');
    expect(bpm(200, 180, 270)).toBe('180–270');
  });

  it('rounds numbers and rounds a lazer accuracy down', () => {
    const data = edited(ONLINE, (copy) => {
      copy.play.score = 999.5;
      copy.play.pp = 0.4;
      copy.beatmap.lengthMs = 59_999;
      copy.beatmap.cs = 9.5;
      copy.beatmap.ar = 10;
      copy.beatmap.od = 8.125;
      copy.play.client = 'lazer';
      copy.play.accuracy = 0.29;
    });
    expect(sceneText(data, 'play.score')).toBe('1,000');
    expect(sceneText(data, 'play.pp')).toBe('0pp');
    expect(sceneText(data, 'beatmap.length')).toBe('0:59');
    expect(sceneText(data, 'beatmap.cs')).toBe('9.5');
    expect(sceneText(data, 'beatmap.ar')).toBe('10.0');
    expect(sceneText(data, 'beatmap.od')).toBe('8.13');
    expect(sceneText(data, 'play.accuracy')).toBe('29.00%');
    expect(
      sceneText(
        edited(ONLINE, (copy) => {
          copy.play.client = 'lazer';
          copy.play.accuracy = 0.99999;
        }),
        'play.accuracy',
      ),
    ).toBe('99.99%');
  });

  it('writes the accuracies as the play’s client does', () => {
    // A stable play with 1144/36/0/3 judgements: 97.7176…%.
    const longPlay = (1144 * 300 + 36 * 100) / (1183 * 300);
    const accuracyIn = (client: 'stable' | 'lazer', field: 'play.accuracy' | 'player.accuracy') =>
      sceneText(
        edited(ONLINE, (copy) => {
          copy.play.client = client;
          copy.play.accuracy = longPlay;
          if (copy.player.online) copy.player.online.accuracy = longPlay;
        }),
        field,
      );
    expect(accuracyIn('stable', 'play.accuracy')).toBe('97.72%');
    expect(accuracyIn('lazer', 'play.accuracy')).toBe('97.71%');
    expect(accuracyIn('stable', 'player.accuracy')).toBe('97.72%');
    expect(accuracyIn('lazer', 'player.accuracy')).toBe('97.71%');
  });

  it('has no text for missing values', () => {
    const data = edited(ONLINE, (copy) => {
      copy.player.playedAt = null;
      copy.beatmap.stars = null;
      copy.beatmap.maxCombo = null;
      copy.play.calculator = null;
      copy.play.ssPp = null;
      copy.play.fcPp = null;
      if (copy.player.online) {
        copy.player.online.globalRank = null;
        copy.player.online.countryCode = null;
      }
      if (copy.beatmap.online) {
        copy.beatmap.online.rankedDate = null;
        copy.beatmap.online.playCount = 0;
      }
      if (copy.online) copy.online.totalPpAfter = null;
    });
    for (const field of [
      'player.playedAt',
      'beatmap.stars',
      'beatmap.maxCombo',
      'play.calculator',
      'play.ssPp',
      'play.fcPp',
      'player.globalRank',
      'player.country',
      'beatmap.rankedDate',
      'beatmap.passRate',
      'online.totalPp',
    ] as const)
      expect([field, sceneText(data, field)]).toEqual([field, null]);
  });
});
