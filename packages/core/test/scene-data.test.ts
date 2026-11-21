import { describe, expect, it } from 'vitest';
import { SCENE_ELEMENT_TYPES, SCENE_FIELDS, SCENE_KINDS, sceneText } from '../src/index.ts';
import type { SceneData, SceneField, SceneRequirement, SceneTemplate } from '../src/index.ts';
import { sampleSceneData } from '../../../test-support/scene-data.ts';
import { builtinSceneTemplate } from '../../../test-support/scene-templates.ts';

const ONLINE = sampleSceneData({ online: true, failed: false });
const OFFLINE = sampleSceneData({ online: false, failed: false });
const FAILED = sampleSceneData({ online: true, failed: true });

/** The text of every field for the sample online play (the date in local time). */
const EXPECTED: Record<SceneField, string | null> = {
  'player.name': 'Sample Player',
  'player.playedAt': '2026-10-12',
  'player.country': 'FI',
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
        ['player.country', 'player.globalRank', 'player.countryRank', 'player.pp'].includes(
          field,
        ) ||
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

/** The scenes that are drawn from a template (the player card is a style pack). */
const TEMPLATE_KINDS = SCENE_KINDS.filter((kind) => kind !== 'playerCard');

/** Every template the built-in set has. */
function allTemplates(): SceneTemplate[] {
  const templates: SceneTemplate[] = [];
  for (const align of ['center', 'left'] as const) {
    for (const kind of TEMPLATE_KINDS) templates.push(builtinSceneTemplate(kind, { align }));
  }
  return templates;
}

describe('builtinSceneTemplate', () => {
  it('has a template of the asked kind', () => {
    for (const kind of TEMPLATE_KINDS)
      expect(builtinSceneTemplate(kind, { align: 'center' }).kind).toBe(kind);
    const ids = new Set(allTemplates().map((template) => template.id));
    expect([...ids].sort()).toEqual(['beatmap-card', 'beatmap-card-left', 'results']);
  });

  it('builds a new template each time, so that callers can change it', () => {
    const first = builtinSceneTemplate('results', { align: 'center' });
    first.elements.length = 0;
    expect(builtinSceneTemplate('results', { align: 'center' }).elements.length).toBeGreaterThan(0);
  });

  it('uses only the fonts the program ships', () => {
    for (const template of allTemplates())
      for (const element of template.elements)
        expect(element.style.font, `${template.id}/${element.id}`).not.toBe('mono');
  });

  it('has valid elements in the frame, in time', () => {
    for (const template of allTemplates()) {
      const ids = new Set<string>();
      expect(template.inMs + template.outMs).toBeLessThan(template.idealMs);
      for (const element of template.elements) {
        const where = `${template.id}/${element.id}`;
        expect(ids.has(element.id), where).toBe(false);
        ids.add(element.id);
        expect(SCENE_ELEMENT_TYPES, where).toContain(element.type);
        const { x, y, width, height } = element.rect;
        expect(width > 0 && height > 0, where).toBe(true);
        expect(x >= 0 && y >= 0 && x + width <= 1920 && y + height <= 1080, where).toBe(true);
        // Everything has appeared by the ideal length, before the card fades out.
        expect(element.enter.delayMs + element.enter.durationMs, where).toBeLessThanOrEqual(
          template.idealMs - template.outMs,
        );
        for (const match of (element.text ?? '').matchAll(/\{([^}]*)\}/g))
          expect(SCENE_FIELDS, where).toContain(match[1]);
        if (element.type === 'text') expect(element.text, where).toBeTruthy();
        if (element.type === 'statGrid') {
          expect(element.fields?.length, where).toBeGreaterThan(0);
          for (const { field } of element.fields ?? [])
            expect(SCENE_FIELDS, where).toContain(field);
        }
      }
    }
  });

  it('marks what needs the API, and shows it only with the API', () => {
    const onlineFields = new Set<SceneField>(
      SCENE_FIELDS.filter(
        (field) => sceneText(ONLINE, field) !== null && sceneText(OFFLINE, field) === null,
      ),
    );
    const onlineTypes = new Set(['topPlays', 'leaderboardPlace']);
    for (const template of allTemplates()) {
      for (const element of template.elements) {
        const fields = [
          ...[...(element.text ?? '').matchAll(/\{([^}]*)\}/g)].map((match) => match[1]),
          ...(element.type === 'statGrid' && element.fields?.every((f) => onlineFields.has(f.field))
            ? element.fields.map((f) => f.field)
            : []),
        ];
        const needsOnline =
          onlineTypes.has(element.type) ||
          fields.some((field) => onlineFields.has(field as SceneField));
        if (needsOnline)
          expect(element.requires, `${template.id}/${element.id}`).toContain('online');
      }
    }
  });

  it('moves the beatmap card to the left with the left layout', () => {
    for (const kind of ['beatmapCard'] as const) {
      const centred = builtinSceneTemplate(kind, { align: 'center' });
      const left = builtinSceneTemplate(kind, { align: 'left' });
      const card = (template: SceneTemplate) =>
        template.elements.find((e) => e.id === 'card')!.rect;
      expect(card(centred).x + card(centred).width / 2).toBe(960);
      expect(card(left).x).toBeLessThan(1920 / 3 - card(left).x);
      expect(card(left).x + card(left).width).toBeLessThan(1920);
      // The same elements, only placed differently.
      expect(left.elements.map((e) => e.id)).toEqual(centred.elements.map((e) => e.id));
    }
    // The other scenes do not change.
    expect(builtinSceneTemplate('results', { align: 'left' })).toEqual(
      builtinSceneTemplate('results', { align: 'center' }),
    );
  });

  it('shows a failed play on the results with the beatmap’s strain and where it failed instead of pp', () => {
    const results = builtinSceneTemplate('results', { align: 'center' });
    const ids = (...requirements: SceneRequirement[]) =>
      results.elements
        .filter((e) => requirements.every((requirement) => e.requires.includes(requirement)))
        .map((e) => e.id);
    // With the strain: the curve with the failure point; without it: the line and the bar.
    expect(ids('failed', 'strains')).toEqual(['failed-curve', 'failed-at', 'failed-fraction']);
    expect(ids('failed', 'noStrains')).toEqual(['failed', 'failed-progress']);
    expect(ids('passed')).toEqual(['pp-box', 'pp', 'fc-pp']);
    expect(results.elements.find((e) => e.id === 'failed-curve')).toMatchObject({
      type: 'strainGraph',
      failPoint: true,
    });
    expect(results.elements.some((e) => e.type === 'grade')).toBe(true);
  });
});
