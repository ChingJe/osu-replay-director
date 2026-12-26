import { describe, expect, it } from 'vitest';
import {
  FORMAT_VERSION_2,
  FORMAT_VERSION_3,
  FORMAT_VERSION_4,
  FORMAT_VERSION_5,
  FORMAT_VERSION_6,
  STYLE_PACK_FORMAT_VERSION,
} from '../src/style-packs/types.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import { scenePackManifest } from '../../../test-support/scene-pack.ts';
import { followPack, minimalPack } from './style-pack-fixtures.ts';
import { frameOf } from './style-pack-run-fixtures.ts';
import { sampleBins } from '../src/style-packs/hit-bins-sample.ts';
import { HIT_ERROR_BINS } from '../src/hud/hit-bins.ts';

type Json = Record<string, unknown>;

/** A leaderboard pack of `version` that writes `text` for each row (an expression in `{…}`). */
function boardPack(version: number, text: string): Json {
  return {
    ...minimalPack(),
    formatVersion: version,
    id: 'test:leaderboard.rows',
    type: 'leaderboard',
    name: 'Rows',
    box: { width: 300, height: 200, resize: 'scale' },
    root: [
      {
        type: 'repeat',
        each: 'leaderboard.rows',
        max: 8,
        layout: { direction: 'column', gap: 4 },
        item: { type: 'text', text, size: 20 },
      },
    ],
  };
}

function problems(pack: Json): string[] {
  const result = validateStylePack(pack, ['style.json']);
  return result.ok ? [] : result.errors.map(formatStylePackError);
}

describe('a results card that writes whether its result is the final one', () => {
  const card = (version: number): Json => {
    const pack = scenePackManifest('results') as Json;
    return {
      ...pack,
      formatVersion: version,
      root: [{ type: 'rect', width: 10, height: 10, visible: 'scene.finalTag' }],
    };
  };

  it('is of version 5', () => {
    expect(problems(card(4))).toEqual([expect.stringMatching(/scene\.finalTag.*5/)]);
    expect(problems(card(5))).toEqual([]);
  });
});

describe('the flag of a country', () => {
  const drawing = (version: number): Json => ({
    ...minimalPack(),
    formatVersion: version,
    root: [{ type: 'image', src: 'player.flag', width: '30 * player.flag.ratio', height: 30 }],
  });

  it('is of version 6', () => {
    expect(problems(drawing(6))).toEqual([]);
    const refused = problems(drawing(5));
    expect(refused).toContainEqual(expect.stringMatching(/player\.flag,.*formatVersion 6/));
    expect(refused).toContainEqual(expect.stringMatching(/player\.flag\.ratio.*formatVersion 6/));
  });

  const placing = (version: number, under: string): Json => ({
    ...minimalPack(),
    formatVersion: version,
    params: [{ key: 'as', kind: 'boolean', label: 'As', default: true, under }],
  });

  it('lets a parameter be placed under Country, from version 6', () => {
    expect(problems(placing(6, 'country'))).toEqual([]);
    expect(problems(placing(5, 'country'))).toEqual([
      expect.stringMatching(/params\[0\]\.under.*6/),
    ]);
    expect(problems(placing(6, 'name'))).toEqual(['params[0].under: must be "country"']);
  });

  it('does not place a parameter whose file is chosen under Country', () => {
    const file = { key: 'as', kind: 'asset', label: 'As', default: '', types: ['png'] };
    const pack = (param: Json): Json => ({ ...minimalPack(), formatVersion: 6, params: [param] });
    expect(problems(pack(file))).toEqual([]);
    expect(problems(pack({ ...file, under: 'country' }))).toEqual([
      expect.stringMatching(/params\[0\]\.under: cannot be used on an asset parameter/),
    ]);
  });
});

describe('the format versions of a style pack', () => {
  it('knows version 6 and refuses a later one', () => {
    expect(STYLE_PACK_FORMAT_VERSION).toBe(6);
    expect(problems({ ...minimalPack(), formatVersion: 7 })).toEqual([
      'formatVersion: This style pack needs a newer version of osu-replay-director',
    ]);
    for (const version of [1, 2, 3, 4, 5, 6]) {
      expect(problems({ ...minimalPack(), formatVersion: version }), `version ${version}`).toEqual(
        [],
      );
    }
  });

  it('says only that a pack newer than the program needs a newer version, whatever else the program finds in it', () => {
    const newer = STYLE_PACK_FORMAT_VERSION + 1;
    const line = 'formatVersion: This style pack needs a newer version of osu-replay-director';
    // A property the program does not know, which a newer format may well have added.
    expect(problems({ ...minimalPack(), formatVersion: newer, motion: { speed: 2 } })).toEqual([
      line,
    ]);
    // Several things this program would refuse: its other checks say nothing of a newer pack.
    const unknown = {
      ...minimalPack(),
      formatVersion: newer + 5,
      motion: 1,
      box: 'wide',
      root: [{ type: 'hologram' }],
    };
    expect(problems(unknown)).toEqual([line]);
  });

  it('keeps each version where it is when a later one comes', () => {
    expect(FORMAT_VERSION_2).toBe(2);
    expect(FORMAT_VERSION_3).toBe(3);
    expect(FORMAT_VERSION_4).toBe(4);
    expect(FORMAT_VERSION_5).toBe(5);
    expect(FORMAT_VERSION_6).toBe(6);
  });

  it('reads a pack of version 1 as it always did', () => {
    expect(problems(boardPack(1, '{item.name} {thousands(item.score)}'))).toEqual([]);
    expect(problems(minimalPack())).toEqual([]);
  });

  it('refuses a pack of version 1 that reads the total score of a row, and says why', () => {
    expect(problems(boardPack(1, '{thousands(item.score.total)}'))).toEqual([
      'formatVersion: reads item.score.total, which needs formatVersion 2 or later (this pack says 1)',
    ]);
  });

  it('takes a pack of version 2 or 3 that reads it', () => {
    const text = "{item.score.total == null ? '—' : thousands(item.score.total)}";
    expect(problems(boardPack(2, text))).toEqual([]);
    expect(problems(boardPack(3, text))).toEqual([]);
  });

  it.each(['theme.displayFont', 'theme.bodyFont', 'theme.numbersFont'])(
    'refuses a pack before version 3 that reads %s, and says why',
    (name) => {
      const text = `{match(${name}, 'nunito', 'a', 'b')}`;
      for (const version of [1, 2]) {
        expect(problems(boardPack(version, text))).toEqual([
          `formatVersion: reads ${name}, which needs formatVersion 3 or later (this pack says ${version})`,
        ]);
      }
      expect(problems(boardPack(3, text))).toEqual([]);
    },
  );

  it('refuses a pack of version 1 that follows the play, and still asks for version 2', () => {
    const found = problems({ ...followPack(), formatVersion: 1 });
    expect(found).toContain('follow: needs formatVersion 2 or later (this pack says 1)');
    expect(found.join('\n')).not.toContain('formatVersion 3');
    expect(problems({ ...followPack(), formatVersion: 3 })).toEqual([]);
  });

  it('does not take the total score from a list that has none', () => {
    const pack = boardPack(2, '{item.score.total}');
    (pack.root as Json[])[0]!.each = 'play.modList';
    expect(problems(pack).join('\n')).toContain('which the repeated list does not have');
  });
});

/** A hit error pack of `version` that draws a bar for each item of `hitError.bins`, `max` of them at most. */
function binsPack(version: number, max = 21): Json {
  return {
    ...minimalPack(),
    formatVersion: version,
    id: 'test:hitError.histogram',
    type: 'hitError',
    name: 'Histogram',
    box: { width: 288, height: 56, resize: 'scale' },
    root: [
      {
        type: 'repeat',
        each: 'hitError.bins',
        max,
        layout: { direction: 'row', gap: 1 },
        item: { type: 'rect', width: 8, height: '30 * item.height', fill: '#ffffff' },
      },
    ],
  };
}

describe('the list hitError.bins, which version 4 added', () => {
  it('is read by a pack of version 4, with every field of its items', () => {
    const fields = ['offset', 'count', 'height', 'result', 'lit'];
    const pack = binsPack(4);
    (pack.root as Json[])[0]!.item = {
      type: 'text',
      text: fields.map((field) => `{item.${field}}`).join(' '),
      size: 12,
    };
    expect(problems(pack)).toEqual([]);
    expect(problems(binsPack(4))).toEqual([]);
  });

  it('is refused to a pack of version 1 to 3, with the one line that names version 4', () => {
    for (const version of [1, 2, 3]) {
      expect(problems(binsPack(version)), `version ${version}`).toEqual([
        `formatVersion: reads hitError.bins, which needs formatVersion 4 or later (this pack says ${version})`,
      ]);
    }
  });

  it('is open to the hit error element only', () => {
    const pack = { ...binsPack(4), id: 'test:score.histogram', type: 'score' };
    expect(problems(pack).join('\n')).toContain('hitError.bins');
  });

  it('has as many items as the bins the hud counts, so a repeat of it draws a bar for each bin up to its max', () => {
    expect(STYLE_PACK_LIMITS.hitErrorBins).toBe(HIT_ERROR_BINS);
    const barsOf = (max: number): number => {
      const result = validateStylePack(binsPack(4, max), ['style.json']);
      if (!result.ok) throw new Error(result.errors.map(formatStylePackError).join('\n'));
      const nodes = frameOf(result.pack.manifest as StylePackManifest, {
        values: { 'hitError.bins': sampleBins(new Array<number>(21).fill(5)) },
      });
      return nodes.flatMap((node) => (node.type === 'group' ? node.children : [node])).length;
    };
    expect([barsOf(10), barsOf(21), barsOf(200)]).toEqual([10, 21, 21]);
  });
});

describe('the font jetbrains-mono, which version 3 added', () => {
  const textPack = (version: number, font: string): Json => ({
    ...minimalPack(),
    formatVersion: version,
    root: [{ type: 'text', text: 'a', size: 20, font }],
  });

  it('is a font of a pack that says version 3, as the other shipped fonts are in every version', () => {
    expect(problems(textPack(3, 'jetbrains-mono'))).toEqual([]);
    for (const version of [1, 2, 3]) expect(problems(textPack(version, 'nunito'))).toEqual([]);
  });

  it('is refused in a pack of version 1 or 2 with the one line that names version 3', () => {
    for (const version of [1, 2]) {
      expect(problems(textPack(version, 'jetbrains-mono')), `version ${version}`).toEqual([
        `root[0].font: needs formatVersion 3 or later (this pack says ${version})`,
      ]);
    }
  });

  it('is refused as the default of a font parameter of a pack before version 3', () => {
    const pack = (version: number): Json => ({
      ...minimalPack(),
      formatVersion: version,
      params: [{ key: 'face', label: 'Face', kind: 'font', default: 'jetbrains-mono' }],
    });
    expect(problems(pack(3))).toEqual([]);
    expect(problems(pack(2))).toEqual([
      'params[0].default: needs formatVersion 3 or later (this pack says 2)',
    ]);
  });
});

/** The three properties version 3 opened, each with a text that is sound with it in version 3. */
const VERSION_3_PROPERTIES: [string, string, Json][] = [
  ['overflow', 'root[0].overflow', { maxWidth: 50, minShrink: 0.5, overflow: 'ellipsis' }],
  ['overflow', 'root[0].overflow', { overflow: 'clip' }],
  ['textEdge', 'root[0].textEdge', { valign: 'middle', textEdge: 'cap' }],
  ['textEdge', 'root[0].textEdge', { textEdge: 'font' }],
  ['the slant of a plate', 'root[0].plate.slant', { plate: { fill: '#102030', slant: 6 } }],
  ['the slant of a plate', 'root[0].plate.slant', { plate: { fill: '#102030', slant: 0 } }],
];

describe('what version 3 added: overflow, textEdge and the slant of a plate', () => {
  const textPack = (version: number, ...nodes: Json[]): Json => ({
    ...minimalPack(),
    formatVersion: version,
    root: nodes.map((node) => ({ type: 'text', text: 'a', size: 20, ...node })),
  });

  it('is open to a pack of anyone that says version 3', () => {
    const pack = textPack(3, {
      maxWidth: 50,
      minShrink: 0.5,
      overflow: 'ellipsis',
      valign: 'middle',
      textEdge: 'cap',
      plate: { fill: '#102030', slant: 6 },
    });
    expect(pack.id).toBe('test:score.plain');
    expect(problems(pack)).toEqual([]);
    for (const [, , node] of VERSION_3_PROPERTIES) expect(problems(textPack(3, node))).toEqual([]);
  });

  it.each(VERSION_3_PROPERTIES)(
    'refuses %s in a pack of version 1 or 2 with the one line that names version 3 (%s %j)',
    (_name, path, node) => {
      for (const version of [1, 2]) {
        expect(problems(textPack(version, node)), `version ${version}`).toEqual([
          `${path}: needs formatVersion 3 or later (this pack says ${version})`,
        ]);
      }
    },
  );

  it('says nothing else about a property the version does not have', () => {
    // Each of these is wrong in version 3 too; an earlier version only hears about the version.
    const wrong: [string, Json][] = [
      ['root[0].overflow', { overflow: 'ellipsis' }],
      ['root[0].overflow', { overflow: 'fade' }],
      ['root[0].textEdge', { textEdge: 'cap' }],
      ['root[0].textEdge', { wrap: true, width: 40, valign: 'middle', textEdge: 'cap' }],
      ['root[0].plate.slant', { plate: { fill: '#102030', slant: -1 } }],
    ];
    for (const [path, node] of wrong) {
      expect(problems(textPack(3, node)), JSON.stringify(node)).not.toEqual([]);
      expect(problems(textPack(2, node)), JSON.stringify(node)).toEqual([
        `${path}: needs formatVersion 3 or later (this pack says 2)`,
      ]);
    }
  });

  it('allows a slanted plate with a stroke in version 3 and names only the version before it', () => {
    const node = { plate: { fill: '#102030', slant: 4, stroke: { width: 1, colour: '#fff' } } };
    expect(problems(textPack(3, node))).toEqual([]);
    for (const version of [1, 2]) {
      expect(problems(textPack(version, node))).toEqual([
        `root[0].plate.slant: needs formatVersion 3 or later (this pack says ${version})`,
      ]);
    }
  });

  it('reports each use at its own place', () => {
    const pack = textPack(
      2,
      { overflow: 'clip' },
      { textEdge: 'font' },
      { plate: { fill: '#102030', slant: 2 } },
    );
    expect(problems(pack)).toEqual([
      'root[0].overflow: needs formatVersion 3 or later (this pack says 2)',
      'root[1].textEdge: needs formatVersion 3 or later (this pack says 2)',
      'root[2].plate.slant: needs formatVersion 3 or later (this pack says 2)',
    ]);
  });

  it('no longer tells anyone that a property is not available to style packs', () => {
    for (const [, , node] of VERSION_3_PROPERTIES) {
      for (const version of [1, 2, 3, 4, 5]) {
        for (const id of ['test:score.plain', 'builtin:score.plain']) {
          const lines = problems({ ...textPack(version, node), id }).join('\n');
          expect(lines).not.toContain('is not available to style packs yet');
        }
      }
    }
  });

  it('reads the properties of a pack that is newer than the program as it reads them now', () => {
    // The pack is refused for its version alone: what this program knows of it is sound.
    expect(problems(textPack(7, { textEdge: 'cap', valign: 'middle' }))).toEqual([
      'formatVersion: This style pack needs a newer version of osu-replay-director',
    ]);
  });

  it('does not ask twice for a version when the version itself is not one', () => {
    const lines = problems({ ...textPack(1, { textEdge: 'font' }), formatVersion: 'three' });
    expect(lines).toEqual(['formatVersion: must be a whole number from 1']);
  });
});
