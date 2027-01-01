/** A card with `"plays": 2`: what it may read of each of two plays, and what it is drawn with. */
import { describe, expect, it } from 'vitest';
import { schemaAccepts } from '../../../test-support/json-schema.ts';
import { STYLE_SCHEMA_TEXT } from '../src/style-folders/style-schema-text.ts';
import { SAMPLE_SCENE_DATA } from '../src/scenes/sample-scene-data.ts';
import { packStyleDefinition } from '../src/style-packs/pack-style.ts';
import { packPictureReads } from '../src/style-packs/picture-reads.ts';
import { packPlayerFields } from '../src/style-packs/player-reads.ts';
import { sceneValues, setSidedValues } from '../src/style-packs/run/scene-values.ts';
import { COMPARED_VALUES, SIDED_SCENE_NAMES } from '../src/style-packs/sided-scene-names.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { LEFT_PLAY_KEY } from '../src/styles/comparison-option.ts';
import { minimalPack } from './style-pack-fixtures.ts';
import { frameOf, programOf } from './style-pack-run-fixtures.ts';

type Json = Record<string, unknown>;

const text = (value: string): Json => ({ type: 'text', id: 'text', text: value, size: 40 });

function card(root: Json[], change: Json = {}): Json {
  return {
    ...minimalPack(),
    formatVersion: 6,
    id: 'test:results.pair',
    type: 'results',
    name: 'Pair',
    box: { width: 1920, height: 1080, resize: 'scale' },
    place: { x: 0, y: 0 },
    scene: { natural: 4200 },
    plays: 2,
    root,
    ...change,
  };
}

function problems(pack: Json): string[] {
  const result = validateStylePack(pack, ['style.json']);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

const checked = (root: Json[], change?: Json): StylePackManifest => {
  const result = validateStylePack(card(root, change), ['style.json']);
  if (!result.ok) throw new Error(result.errors.map(formatStylePackError).join('\n'));
  return result.pack.manifest;
};

describe('a card of two plays', () => {
  it('reads the player and the play of each side', () => {
    expect(SIDED_SCENE_NAMES).toEqual(
      expect.arrayContaining([
        'player.name',
        'player.avatar',
        'player.flag',
        'player.playedAt',
        'play.accuracy.text',
        'play.grade.colour',
        'play.modBadges',
        'play.unstableRate',
      ]),
    );
    const reads = (name: string): string[] =>
      problems(card([text(`{match(${name}, 1, 'a', 'b')}`)]));
    expect(reads('left.play.accuracy')).toEqual([]);
    for (const name of COMPARED_VALUES) expect(reads(`right.${name}`), name).toEqual([]);
  });

  it('has one beatmap, no side of the boards, and no score of one client beside another’s', () => {
    for (const name of ['beatmap.title', 'online.leaderboardRank', 'play.score', 'scene.time']) {
      expect(SIDED_SCENE_NAMES, name).not.toContain(name);
      expect(problems(card([text(`{left.${name}}`)])), name).toEqual([
        expect.stringContaining(`left.${name}`),
      ]);
    }
  });

  it('lists the mods of a side', () => {
    const list = {
      type: 'repeat',
      each: 'right.play.modBadges',
      max: 5,
      layout: { direction: 'row' },
      item: { type: 'text', text: '{item.acronym}', size: 20 },
    };
    expect(problems(card([list]))).toEqual([]);
    expect(problems(card([{ ...list, item: text('{item.nothing}') }]))).not.toEqual([]);
  });

  it('is what a card says with plays, from version 6, and nothing else is', () => {
    const sided = [text('{left.player.name}')];
    expect(problems(card(sided))).toEqual([]);
    const { plays: _, ...alone } = card(sided);
    expect(problems(alone)).toEqual([expect.stringMatching(/left\.player\.name.*"plays": 2/)]);
    expect(problems(card([text('a')], { formatVersion: 5 }))).toEqual([
      expect.stringMatching(/plays.*6/),
    ]);
    expect(problems(card([text('a')], { plays: 3 }))).toEqual([expect.stringMatching(/plays/)]);
    expect(problems({ ...minimalPack(), formatVersion: 6, plays: 2 })).toEqual([
      expect.stringMatching(/plays.*only for a card/),
    ]);
  });

  it('is in the JSON Schema', () => {
    const schema = JSON.parse(STYLE_SCHEMA_TEXT) as Json;
    expect(schemaAccepts(schema, schema, card([text('a')]))).toBe(true);
    expect(schemaAccepts(schema, schema, card([text('a')], { plays: 1 }))).toBe(false);
  });

  it('has the choice of the play on the left, beside an option a pack names left', () => {
    const own = { key: 'left', label: 'Left', kind: 'boolean', default: true };
    const pack = checked([text("{var(--left) ? left.player.name : ''}")], { params: [own] });
    const style = packStyleDefinition(pack, [], 'a'.repeat(64));
    expect(style.options.map(({ key }) => key)).toEqual(['left', LEFT_PLAY_KEY]);
    expect(style.plays).toBe(2);
    const again = { ...own, key: LEFT_PLAY_KEY };
    expect(problems(card([text('a')], { params: [again] }))).toEqual([
      expect.stringMatching(/must start with a lower-case letter/),
    ]);
  });

  it('reads the players it shows, whichever side they are on', () => {
    const pack = checked([
      text('{right.player.name}'),
      { type: 'image', src: 'left.player.avatar', width: 10, height: 10 },
    ]);
    expect(packPlayerFields(pack)).toEqual(['name', 'avatar']);
    expect(packPictureReads(pack).player).toBe(true);
    expect(programOf(checked([text('{length(left.play.modList)}')])).values).toContain(
      'play.modList',
    );
  });

  it('is drawn with the values of each side', () => {
    const left = SAMPLE_SCENE_DATA;
    const right = {
      ...left,
      player: { ...left.player, name: 'Somebody Else' },
      play: {
        ...left.play,
        accuracy: 0.9512,
        unstableRate: null,
      },
    };
    const values = sceneValues(left);
    setSidedValues(values, 'left', sceneValues(left), {
      pp: null,
      score: 0,
      failedAt: null,
    });
    setSidedValues(values, 'right', sceneValues(right), {
      pp: 88.4,
      score: 412_000,
      failedAt: 84_000,
    });
    const drawn = (value: string): unknown =>
      frameOf(checked([text(value)]), { values: Object.fromEntries(values) as never });
    const writes = (written: string): unknown => [expect.objectContaining({ text: written })];
    expect(drawn('{left.player.name} {right.player.name}')).toEqual(
      writes(`${left.player.name} Somebody Else`),
    );
    expect(drawn('{player.name}')).toEqual(writes(left.player.name));
    expect(drawn('{right.play.accuracy.text}')).toEqual(writes('95.12%'));
    expect(drawn('{left.play.unstableRate.text}')).toEqual(writes('98.2'));
    expect(drawn("{right.play.unstableRate == null ? 'none' : 'some'}")).toEqual(writes('none'));
    expect(
      drawn('{fixed(right.pp, 1)} {fixed(right.score, 0)} {right.failed.time / 1000}'),
    ).toEqual(writes('88.4 412000 84'));
    expect(drawn("{left.pp == null ? 'none' : 'some'}")).toEqual(writes('none'));
  });
});
