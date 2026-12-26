/**
 * The pack of a thumbnail: what makes it a still picture (its box, no animations, keyframes,
 * clock, events or values of a play), what it may read, and the values `thumbnailValues` gives
 * for the thumbnail's data.
 */
import { describe, expect, it } from 'vitest';
import { tokensFor } from '../src/text-template.ts';
import type { StatusFacts } from '../src/text-status.ts';
import type { TextValues } from '../src/text-template.ts';
import { thumbnailData } from '../src/thumbnail/thumbnail-data.ts';
import type { ThumbnailData } from '../src/thumbnail/thumbnail-data.ts';
import { defaultStyleId } from '../src/styles/registry.ts';
import { THUMBNAIL_VALUE_INFO, THUMBNAIL_VALUES } from '../src/style-packs/thumbnail-names.ts';
import { thumbnailValues } from '../src/style-packs/run/thumbnail-values.ts';
import {
  PACK_TYPES,
  formatStylePackError,
  validateStylePack,
} from '../src/style-packs/validate.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { frameOf, only, packWith } from './style-pack-run-fixtures.ts';
import { minimalPack } from './style-pack-fixtures.ts';

type Json = Record<string, unknown>;

/** A pack of a thumbnail: the whole 1280 × 720 picture and one text. */
function thumbnailPack(change: Json = {}, text = '{token.player}'): Json {
  return {
    ...minimalPack(),
    id: 'test:thumbnail.plain',
    type: 'thumbnail',
    name: 'Plain thumbnail',
    box: { width: 1280, height: 720, resize: 'scale' },
    place: { x: 0, y: 0 },
    root: [{ type: 'text', text, x: 100, y: 100, size: 40 }],
    ...change,
  };
}

function problems(pack: Json): string[] {
  const result = validateStylePack(pack, ['style.json']);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

/** The problems of a thumbnail pack whose single text is `text`. */
function textProblems(text: string): string[] {
  return problems(thumbnailPack({}, text));
}

describe('the type and the box of a thumbnail pack', () => {
  it('is a type a pack can style, with its own default style', () => {
    expect(PACK_TYPES).toContain('thumbnail');
    expect(defaultStyleId('thumbnail')).toBe('builtin:thumbnail.arc');
    expect(problems(thumbnailPack())).toEqual([]);
  });

  it('is the id of a thumbnail', () => {
    expect(problems(thumbnailPack({ id: 'test:score.plain' }))).toEqual([
      'type: is "thumbnail", but the id says "score"',
    ]);
  });

  it('has the whole 1280 × 720 picture that scales, at its corner', () => {
    expect(problems(thumbnailPack({ box: { width: 1280, height: 720 } }))).toEqual([]);
    for (const box of [
      { width: 1920, height: 1080, resize: 'scale' },
      { width: 1280, height: 719, resize: 'scale' },
      { width: 1281, height: 720, resize: 'scale' },
      { width: 1280, height: 720, resize: 'fill' },
    ]) {
      expect(problems(thumbnailPack({ box })), JSON.stringify(box)).toEqual([
        'box: must be 1280 × 720 and scale, the whole picture at its natural size',
      ]);
    }
    expect(problems(thumbnailPack({ place: { x: 0, y: 4 } }))).toEqual([
      'place: must be { x: 0, y: 0 } for a thumbnail',
    ]);
    expect(problems(thumbnailPack({ place: { x: 8, y: 0 } }))).toEqual([
      'place: must be { x: 0, y: 0 } for a thumbnail',
    ]);
  });

  it('has no `scene`, which is for the pack of a scene', () => {
    expect(problems(thumbnailPack({ scene: { natural: 4000 } }))).toEqual([
      'scene: is only for the pack of a scene',
    ]);
  });
});

describe('what makes a thumbnail a still picture', () => {
  const animated = (): Json =>
    thumbnailPack({
      keyframes: { fade: { '0%': { opacity: 0 }, '100%': { opacity: 1 } } },
      root: [
        {
          type: 'text',
          text: 'a',
          animations: [{ keyframes: 'fade', while: 'true', duration: 100 }],
        },
      ],
    });

  it('has no animations and no keyframes', () => {
    expect(problems(animated())).toEqual([
      'keyframes: a thumbnail is a still picture: it has no keyframes',
      'root[0].animations: a thumbnail is a still picture: it has no animations',
    ]);
  });

  it('may not read the time of a play, an event or since() and transition()', () => {
    expect(textProblems('{time}')).toEqual([
      'root[0].text: "time" is a value of the play, not of a thumbnail (its texts are the token.… values)',
    ]);
    expect(textProblems('{since(hit)}')[0]).toContain(
      'calls since(), but a thumbnail is a still picture with no time',
    );
    expect(textProblems('{fixed(transition(hp, 100, linear), 0)}')[0]).toContain(
      'calls transition(), but a thumbnail is a still picture with no time',
    );
  });

  it('may not read a value of a play', () => {
    for (const name of ['hp', 'combo', 'score', 'player.name', 'beatmap.maxCombo', 'accuracy']) {
      const found = textProblems(`{${name}}`);
      expect(found, name).toHaveLength(1);
      expect(found[0], name).toContain('is a value of the play, not of a thumbnail');
    }
  });

  it('may not read the clock or a field of a scene', () => {
    for (const name of ['scene.time', 'scene.length', 'play.score']) {
      expect(textProblems(`{${name}}`)[0], name).toContain('is not a value a style pack can read');
    }
  });
});

describe('what a thumbnail may read', () => {
  it('reads every token and every value only thumbnails have, in the form its type needs', () => {
    expect(Object.keys(THUMBNAIL_VALUES)).toEqual(Object.keys(THUMBNAIL_VALUE_INFO));
    for (const [name, type] of Object.entries(THUMBNAIL_VALUES)) {
      const node =
        type === 'list'
          ? { type: 'repeat', each: name, max: 3, item: { type: 'text', text: 'a' } }
          : type === 'image'
            ? { type: 'image', src: name, width: 10, height: 10 }
            : null;
      const version = { formatVersion: THUMBNAIL_VALUE_INFO[name]!.since ?? 1 };
      const pack =
        node === null
          ? thumbnailPack(version, `{${name}}`)
          : thumbnailPack({ ...version, root: [node] });
      expect(problems(pack), name).toEqual([]);
    }
  });

  it('needs the pp calculator for the figures and the osu! API for the place on the map', () => {
    const needs = (text: string) => {
      const result = validateStylePack(thumbnailPack({}, text), ['style.json']);
      return result.ok ? result.pack.needs : null;
    };
    expect(needs('{token.title} {token.mods}')).toEqual([]);
    expect(needs('{token.pp}')).toEqual(['performance']);
    expect(needs('{token.rank}')).toEqual(['online', 'board']);
    expect(needs('{status.top}')).toEqual(['performance', 'online']);
  });

  it('has a token for each short token of a thumbnail’s text, and none for the file name’s', () => {
    // The flag and its shape are pictures of `token.country`, not words a text can hold.
    const names = Object.keys(THUMBNAIL_VALUES).filter(
      (name) => name.startsWith('token.') && !name.startsWith('token.flag'),
    );
    expect(names.map((name) => name.slice('token.'.length)).sort()).toEqual(
      [...tokensFor('thumbnail')].sort(),
    );
    expect(names).not.toContain('token.range');
    expect(tokensFor('thumbnail')).toHaveLength(23);
  });

  it('reads the mods, the avatar and the background of the general values', () => {
    expect(
      problems(
        thumbnailPack({
          root: [
            { type: 'image', src: 'player.avatar', width: 10, height: 10 },
            { type: 'image', src: 'beatmap.background', width: 10, height: 10 },
            {
              type: 'repeat',
              each: 'play.modList',
              max: 8,
              item: { type: 'text', text: '{item.acronym}' },
            },
          ],
        }),
      ),
    ).toEqual([]);
  });

  it('reads the fields of the status list per item', () => {
    const repeat = (text: string): Json =>
      thumbnailPack({
        root: [{ type: 'repeat', each: 'status.list', max: 3, item: { type: 'text', text } }],
      });
    expect(problems(repeat('{item.text} {item.kind}'))).toEqual([]);
    expect(problems(repeat('{item.nothing}'))[0]).toContain(
      '"item.nothing", which the repeated list does not have',
    );
  });

  it('is not given to any other type: a score pack reading a token is refused', () => {
    expect(
      problems({
        ...minimalPack(),
        root: [{ type: 'text', text: '{token.player}', x: 0, y: 0, size: 10 }],
      })[0],
    ).toContain('is not a value a style pack can read');
  });

  it('may use a template parameter for the thumbnail’s texts', () => {
    expect(
      problems(
        thumbnailPack({
          params: [
            {
              key: 'line',
              label: 'Line',
              kind: 'template',
              default: '{player} {mods}',
              maxLength: 80,
              purpose: 'thumbnail',
            },
          ],
        }),
      ),
    ).toEqual([]);
  });
});

/** A thumbnail's data for a play with `values`, the status `status` and the typed `fields`. */
function dataOf(
  values: TextValues,
  status: StatusFacts,
  fields: Parameters<typeof thumbnailData>[1] = {},
): ThumbnailData {
  return thumbnailData({ values, status }, fields);
}

const BASIC: TextValues = {
  player: 'Example',
  title: 'A title',
  mods: 'HDDT',
  acc: '98.76',
  pp: '412',
  rank: '3',
};

describe('thumbnailValues', () => {
  it('gives the text of every token, and no value for an empty one', () => {
    const values = thumbnailValues(
      dataOf(BASIC, { rank: 3, topPlay: false, misses: 1, sliderBreaks: null }),
    );
    expect(values.get('token.player')).toBe('Example');
    expect(values.get('token.acc')).toBe('98.76');
    expect(values.get('token.artist')).toBeNull();
    expect(values.get('token.maxcombo')).toBeNull();
    for (const token of tokensFor('thumbnail')) expect(values.has(`token.${token}`)).toBe(true);
    expect(values.has('token.range')).toBe(false);
  });

  it('gives exactly the names the checker knows (and the mods)', () => {
    const values = thumbnailValues(
      dataOf(BASIC, { rank: 1, topPlay: true, misses: 0, sliderBreaks: null }),
    );
    expect([...values.keys()].sort()).toEqual(
      [...Object.keys(THUMBNAIL_VALUES), 'play.modList', 'play.hasModIcons'].sort(),
    );
    for (const [name, value] of values) {
      // The mods are lists, and whether the thumbnail's skin has an icon for one is a flag.
      const type = THUMBNAIL_VALUES[name] ?? (name === 'play.hasModIcons' ? 'other' : 'list');
      if (value === null) continue;
      const actual = Array.isArray(value)
        ? 'list'
        : typeof value === 'string'
          ? 'text'
          : typeof value === 'number'
            ? 'number'
            : typeof value === 'object'
              ? 'image'
              : 'other';
      expect(actual, name).toBe(type);
    }
  });

  it('gives the status, the most notable fact first, and its kinds', () => {
    const values = thumbnailValues(
      dataOf(BASIC, { rank: 1, topPlay: true, misses: 0, sliderBreaks: null }),
    );
    expect(values.get('status.top')).toBe('#1');
    expect(values.get('status.topKind')).toBe('first');
    expect(values.get('status.misses')).toBe('FC');
    expect(values.get('status.list')).toEqual([
      { text: '#1', kind: 'first' },
      { text: 'NEW TOP PLAY', kind: 'topPlay' },
      { text: 'FC', kind: 'fc' },
    ]);
    // The `{status}` token is the least notable fact.
    expect(values.get('token.status')).toBe('FC');
  });

  it('gives the misses of a play that is not a full combo', () => {
    const values = thumbnailValues(
      dataOf(BASIC, { rank: null, topPlay: null, misses: 2, sliderBreaks: null }),
    );
    expect(values.get('status.top')).toBe('2 MISSES');
    expect(values.get('status.topKind')).toBe('miss');
    expect(values.get('status.misses')).toBe('2 MISSES');
    expect(values.get('status.list')).toEqual([{ text: '2 MISSES', kind: 'miss' }]);
  });

  it('gives no status where nothing is known', () => {
    const values = thumbnailValues(
      dataOf(BASIC, { rank: null, topPlay: null, misses: null, sliderBreaks: null }),
    );
    expect(values.get('status.top')).toBeNull();
    expect(values.get('status.topKind')).toBeNull();
    expect(values.get('status.misses')).toBeNull();
    expect(values.get('status.list')).toEqual([]);
    expect(values.get('token.status')).toBeNull();
  });

  it('lists at most three facts, and a typed status as the one fact', () => {
    const typed = thumbnailValues(
      dataOf(
        BASIC,
        { rank: 1, topPlay: true, misses: 0, sliderBreaks: null },
        {
          status: { kind: 'manual', value: 'WORLD RECORD' },
        },
      ),
    );
    expect(typed.get('status.list')).toEqual([{ text: 'WORLD RECORD', kind: null }]);
    expect(typed.get('status.top')).toBe('WORLD RECORD');
    expect(typed.get('status.topKind')).toBeNull();
    expect(typed.get('token.status')).toBe('WORLD RECORD');
  });

  it('takes what was typed in place of the source’s value', () => {
    const values = thumbnailValues(
      dataOf(
        BASIC,
        { rank: 3, topPlay: false, misses: 0, sliderBreaks: null },
        {
          player: { kind: 'manual', value: 'Typed' },
          rank: { kind: 'manual', value: '#1' },
        },
      ),
    );
    expect(values.get('token.player')).toBe('Typed');
    // A typed rank decides the status as it does for the thumbnail's own badges.
    expect(values.get('status.top')).toBe('#1');
  });

  it('lists the mods, none for no mods', () => {
    expect(
      thumbnailValues(
        dataOf(BASIC, { rank: null, topPlay: null, misses: null, sliderBreaks: null }),
      ).get('play.modList'),
    ).toEqual([{ acronym: 'HD' }, { acronym: 'DT' }]);
    expect(
      thumbnailValues(
        dataOf(
          { ...BASIC, mods: 'NM' },
          { rank: null, topPlay: null, misses: null, sliderBreaks: null },
        ),
      ).get('play.modList'),
    ).toEqual([]);
  });

  it('lists at most three facts and thirty-two mods, whatever the data holds', () => {
    const many = dataOf(BASIC, { rank: null, topPlay: null, misses: null, sliderBreaks: null });
    const crowded: ThumbnailData = {
      ...many,
      status: ['#1', 'NEW TOP PLAY', 'FC', '2 MISSES', '3 MISSES'],
      mods: Array.from({ length: 40 }, (_, at) => `M${at}`),
    };
    const values = thumbnailValues(crowded);
    expect(values.get('status.list')).toEqual([
      { text: '#1', kind: 'first' },
      { text: 'NEW TOP PLAY', kind: 'topPlay' },
      { text: 'FC', kind: 'fc' },
    ]);
    expect(values.get('play.modList')).toHaveLength(32);
  });

  it('leaves an empty fact out of the list', () => {
    const data = dataOf(BASIC, { rank: null, topPlay: null, misses: null, sliderBreaks: null });
    expect(thumbnailValues({ ...data, status: ['', '#1', ''] }).get('status.list')).toEqual([
      { text: '#1', kind: 'first' },
    ]);
  });

  it('is the same for the same data, every time', () => {
    const data = dataOf(BASIC, { rank: 1, topPlay: true, misses: 3, sliderBreaks: null });
    expect(thumbnailValues(data)).toEqual(thumbnailValues(data));
  });
});

describe('a thumbnail pack drawn with the thumbnail’s values', () => {
  it('writes the tokens and the status as texts', () => {
    const values = Object.fromEntries(
      thumbnailValues(dataOf(BASIC, { rank: 1, topPlay: false, misses: 0, sliderBreaks: null })),
    ) as Record<string, Value>;
    const manifest = packWith(
      {
        box: { width: 1280, height: 720, resize: 'scale' },
        place: { x: 0, y: 0 },
        root: [
          { type: 'text', text: '{token.player} {token.acc}% {status.top}', size: 10 },
          {
            type: 'repeat',
            each: 'status.list',
            max: 3,
            item: { type: 'text', text: '{item.text}' },
          },
        ],
      },
      'thumbnail',
    );
    const [line, list] = frameOf(manifest, { values });
    expect(only([line!], 'text').text).toBe('Example 98.76% #1');
    const items = only([list!], 'group').children.map((node) =>
      node.type === 'text' ? node.text : '?',
    );
    expect(items).toEqual(['#1', 'FC']);
  });
});
