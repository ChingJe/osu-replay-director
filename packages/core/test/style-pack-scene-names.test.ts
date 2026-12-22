/**
 * What a scene's pack may read: the values and lists only scenes have, the whole-play values of a
 * play, and what it needs. Every value of a play and every event of it is refused.
 */
import { describe, expect, it } from 'vitest';
import { SCENE_FIELDS } from '../src/scenes/scene-data.ts';
import {
  SCENE_FIELD_TYPES,
  SCENE_TEXT_INFO,
  SCENE_VALUE_INFO,
} from '../src/style-packs/scene-names.ts';
import { STYLE_PACK_FORMAT_VERSION } from '../src/style-packs/types.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

/** A pack of a scene: the whole frame, a natural length of 4.2 s and one text. */
function scenePack(change: Json = {}, text = '{player.name}'): Json {
  return {
    ...minimalPack(),
    id: 'test:playerCard.plain',
    type: 'playerCard',
    name: 'Plain card',
    box: { width: 1920, height: 1080, resize: 'scale' },
    place: { x: 0, y: 0 },
    scene: { natural: 4200 },
    root: [{ type: 'text', text, x: 100, y: 100, size: 40 }],
    ...change,
  };
}

function check(pack: Json) {
  return validateStylePack(pack, ['style.json']);
}

function problems(pack: Json): string[] {
  const result = check(pack);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

/** The problems of a scene pack whose single text is `text`. */
function textProblems(text: string, type = 'playerCard'): string[] {
  return problems(scenePack({ type, id: `test:${type}.plain` }, text));
}

describe('what a scene may read', () => {
  it('reads every value only scenes have, in the form its type needs', () => {
    const types = new Map<string, string>([
      ...Object.entries(SCENE_FIELD_TYPES),
      ...Object.entries(SCENE_TEXT_INFO).map(([name, info]) => [name, info.type] as const),
      ...Object.entries(SCENE_VALUE_INFO).map(([name, info]) => [name, info.type] as const),
    ]);
    expect(Object.keys(SCENE_FIELD_TYPES)).toHaveLength(SCENE_FIELDS.length);
    expect(Object.keys(SCENE_TEXT_INFO)).toHaveLength(SCENE_FIELDS.length);
    for (const [name, type] of types) {
      const form =
        type === 'number'
          ? `fixed(${name}, 1)`
          : type === 'boolean'
            ? `match(${name}, true, 'a', 'b')`
            : type === 'text'
              ? name
              : type === 'list'
                ? `fixed(length(${name}), 0)`
                : null;
      if (form === null) continue;
      const pack = scenePack({ formatVersion: STYLE_PACK_FORMAT_VERSION }, `{${form}}`);
      expect(problems(pack), name).toEqual([]);
    }
  });

  it('reads the colours of a card', () => {
    const colours = ['play.grade.colour', 'beatmap.stars.colour', 'beatmap.stars.textColour'];
    for (const name of colours) {
      const found = problems(
        scenePack({ root: [{ type: 'rect', width: 10, height: 10, fill: name }] }),
      );
      expect(found, name).toEqual([]);
    }
  });

  it('refuses the values of a play with a message that says so', () => {
    expect(textProblems('{fixed(hp, 1)}')).toEqual([
      'root[0].text: "hp" is a value of the play, not of a scene',
    ]);
    for (const name of [
      'combo',
      'time',
      'beat.phase',
      'count.great',
      'pp',
      'k1.pressed',
      'progress',
    ]) {
      const found = textProblems(`{${name}}`);
      expect(found.join('\n'), name).toContain(`"${name}" is a value of the play, not of a scene`);
    }
  });

  it('reads the whole-play values of a play that do not change', () => {
    for (const name of ['client', 'rate', 'player.name', 'player.country', 'play.modList']) {
      expect(textProblems(`{length(${name})}`).join('\n'), name).not.toContain('not of a scene');
    }
    expect(
      problems(
        scenePack({
          root: [
            { type: 'image', src: 'player.avatar', width: 10, height: 10 },
            { type: 'image', src: 'beatmap.background', width: 10, height: 10 },
          ],
        }),
      ),
    ).toEqual([]);
    expect(textProblems('{client}')).toEqual([]);
    expect(textProblems('{fixed(rate, 2)}')).toEqual([]);
  });

  it('refuses the scene’s values in a pack that is not for a scene', () => {
    const found = problems({
      ...minimalPack(),
      root: [{ type: 'text', text: '{scene.time}', x: 0, y: 0, size: 10 }],
    });
    expect(found.join('\n')).toContain('"scene.time" is not a value a style pack can read');
  });

  it('reads the scene’s clock and the theme', () => {
    expect(textProblems('{fixed(scene.time, 0)} {fixed(scene.length, 0)}')).toEqual([]);
    expect(textProblems('{fixed(theme.card.radius, 0)} {theme.card.plate}')).toEqual([]);
    expect(textProblems('{fixed(theme.faint, 0)}')).toEqual([
      'root[0].text: calls fixed() with colour where number is wanted (argument 1)',
    ]);
  });

  it('starts animations by the scene, and by nothing of the play', () => {
    const animated = (on: string): Json =>
      scenePack({
        keyframes: { pop: { '0%': { opacity: 0 }, '100%': { opacity: 1 } } },
        root: [
          {
            type: 'group',
            children: [],
            animations: [{ keyframes: 'pop', on, duration: 200 }],
          },
        ],
      });
    expect(problems(animated('scene.enter'))).toEqual([]);
    expect(problems(animated('scene.exit'))).toEqual([]);
    for (const event of ['hit', 'miss', 'fail', 'combo.break', 'break.start', 'key.down']) {
      expect(problems(animated(event)), event).toEqual([
        `root[0].animations[0].on: "${event}" is an event of the play, not of a scene`,
      ]);
    }
  });

  it('reads the times of the scene’s events, and refuses since() of a play’s event and transition()', () => {
    expect(textProblems('{fixed(since(scene.enter), 0)}')).toEqual([]);
    expect(textProblems('{fixed(since(scene.exit), 0)}')).toEqual([]);
    expect(textProblems('{fixed(since(hit), 0)}')).toEqual([
      'root[0].text: "hit" is an event of the play, not of a scene',
    ]);
    expect(textProblems('{fixed(transition(hp, 100, linear), 0)}')).toEqual([
      'root[0].text: calls transition(), which glides a value of the play, not of a scene',
    ]);
  });
});

describe('the lists of a scene', () => {
  const repeated = (each: string, text: string): Json =>
    scenePack({
      root: [{ type: 'repeat', each, max: 20, item: { type: 'text', text, x: 0, y: 0, size: 10 } }],
    });

  it('can be repeated, and their items read by field', () => {
    expect(
      problems(repeated('player.monthlyPlays', '{item.month} {fixed(item.count, 0)}')),
    ).toEqual([]);
    expect(problems(repeated('player.monthlyPlays.ticks', '{item.label}'))).toEqual([]);
    expect(problems(repeated('beatmap.strainCurve', '{fixed(item.x, 2)}'))).toEqual([]);
    expect(problems(repeated('play.judgements', '{item.name}: {item.text}'))).toEqual([]);
    expect(problems(repeated('online.topPlays', '{item.ago} {item.accuracy.text}'))).toEqual([]);
  });

  it('refuse a field the list does not have', () => {
    expect(problems(repeated('play.judgements', '{item.colour}'))).toEqual([
      'root[0].item.text: reads "item.colour", which the repeated list does not have',
    ]);
  });

  it('slice the mods of the rows with the range a row names', () => {
    expect(
      problems(
        scenePack({
          root: [
            {
              type: 'repeat',
              each: 'slice(online.topPlays, 0, 5)',
              max: 5,
              item: {
                type: 'repeat',
                max: 8,
                each: 'slice(online.topPlays.mods, item.modStart, item.modEnd)',
                item: { type: 'text', text: '{item.acronym}', x: 0, y: 0, size: 10 },
              },
            },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it('are not values of the play’s elements', () => {
    expect(
      problems({
        ...minimalPack(),
        root: [
          {
            type: 'repeat',
            each: 'play.judgements',
            max: 4,
            item: { type: 'rect', width: 1, height: 1 },
          },
        ],
      }).join('\n'),
    ).toContain('"play.judgements" is not a value a style pack can read');
  });
});

describe('what a scene’s pack needs', () => {
  const needsOf = (text: string): string[] => {
    const result = check(scenePack({}, text));
    if (!result.ok) throw new Error(result.errors.map(formatStylePackError).join('; '));
    return result.pack.needs;
  };

  it('is nothing for the data the replay and the beatmap have', () => {
    expect(needsOf('{player.name} {beatmap.title} {play.score.text}')).toEqual([]);
  });

  it('is the osu! API for the profile, the website and what is ranked against others', () => {
    expect(needsOf('{player.globalRank.text}')).toEqual(['online']);
    expect(needsOf('{beatmap.favourites.text}')).toEqual(['online']);
    expect(needsOf('{online.totalPp.text}')).toEqual(['online']);
    expect(needsOf("{match(scene.online, true, 'a', 'b')}")).toEqual(['online']);
  });

  it('is the pp calculator for pp, stars and the strain', () => {
    expect(needsOf('{play.pp.text}')).toEqual(['performance']);
    expect(needsOf('{beatmap.stars.text}')).toEqual(['performance']);
    expect(needsOf('{play.calculator}')).toEqual(['performance']);
  });

  it('is both together, in the order the application lists them', () => {
    expect(needsOf('{play.pp.text} {player.country}')).toEqual(['performance', 'online']);
  });

  it('records the values it reads, sorted', () => {
    const result = check(scenePack({}, '{player.name} {beatmap.title}'));
    expect(result.ok && result.pack.values).toEqual(['beatmap.title', 'player.name']);
  });
});
