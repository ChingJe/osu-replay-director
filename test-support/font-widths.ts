/**
 * The advance widths of the fonts the application ships, read from the font files themselves
 * (`packages/web/src/fonts`, WOFF2): for the unit tests that measure text with the real width of
 * each letter, where the fixed-width measurers of the other tests give every font the same one.
 *
 * Only what a width needs is read, with no library: the table directory of the WOFF2 file and its
 * Brotli stream, then `head`, `hhea`, `maxp`, `hmtx` and `cmap` for the letters, `OS/2` for the
 * height of a capital, and for a font of variable weight `fvar`, `avar` and `HVAR`, so that a
 * letter's width is the one the font has at the weight asked for. The other axes of a variable
 * font (the optical size) are at their default, so a width is that of the font at its default
 * optical size. A glyph the font has no letter for is as wide as its `n`.
 */
import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import type { FontId } from '../packages/core/src/theme/theme.ts';

/** The folder of the font files. */
const FONTS = new URL('../packages/web/src/fonts/', import.meta.url);

/** The tags WOFF2 gives a number in its table directory, in order (two the fonts here never use are blanks). */
const KNOWN_TAGS = [
  'cmap',
  'head',
  'hhea',
  'hmtx',
  'maxp',
  'name',
  'OS/2',
  'post',
  'cvt ',
  'fpgm',
  'glyf',
  'loca',
  'prep',
  'CFF ',
  'VORG',
  'EBDT',
  'EBLC',
  'gasp',
  'hdmx',
  'kern',
  'LTSH',
  'PCLT',
  'VDMX',
  'vhea',
  'vmtx',
  'BASE',
  'GDEF',
  'GPOS',
  'GSUB',
  'EBSC',
  'JSTF',
  'MATH',
  'CBDT',
  'CBLC',
  'COLR',
  'CPAL',
  'SVG ',
  'sbix',
  'acnt',
  'avar',
  'bdat',
  'bloc',
  'bsln',
  'cvar',
  'fdsc',
  'feat',
  'fmtx',
  'fvar',
  'gvar',
  'hsty',
  'just',
  'lcar',
  '-',
  '-',
  'opbd',
  'prop',
  'trak',
  'Zapf',
  'Silf',
  'Glat',
  'Gloc',
  'Feat',
  'Sill',
];

/** The axis of a variable font that sets the weight, and the range of it. */
interface WeightAxis {
  /** Where the axis is among the font's axes. */
  readonly index: number;
  readonly min: number;
  readonly default: number;
  readonly max: number;
}

/** What `HVAR` says of how the advance widths move with the axes. */
interface WidthVariation {
  readonly regions: readonly (readonly [start: number, peak: number, end: number][])[];
  /** The item variation data: the regions each uses and the deltas of each of its items. */
  readonly data: readonly {
    readonly regions: readonly number[];
    readonly deltas: readonly (readonly number[])[];
  }[];
  /** Where a glyph's advance is among the items: [data, item] by glyph. */
  readonly map: (glyph: number) => readonly [number, number];
}

/** One face of a font: the letters' widths, and how they change with the weight. */
export interface Face {
  readonly unitsPerEm: number;
  readonly ascender: number;
  readonly descender: number;
  readonly lineGap: number;
  readonly capHeight: number;
  /** The glyph of each code point. */
  readonly glyphs: ReadonlyMap<number, number>;
  /** The advance of each glyph at the font's default weight, in font units. */
  readonly advances: readonly number[];
  readonly axisCount: number;
  readonly weight: WeightAxis | null;
  /** The piecewise map `avar` has for each axis (from, to pairs of normalised coordinates). */
  readonly avar: readonly (readonly (readonly [number, number])[])[];
  readonly variation: WidthVariation | null;
}

/** Reads a base-128 number of a WOFF2 table directory. */
function base128(bytes: Buffer, at: { p: number }): number {
  let value = 0;
  for (let step = 0; step < 5; step++) {
    const byte = bytes[at.p++]!;
    value = (value << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) return value >>> 0;
  }
  throw new Error('A WOFF2 number is too long');
}

/** The tables of the WOFF2 file `bytes`, by tag. */
function tablesOf(bytes: Buffer): Map<string, Buffer> {
  if (bytes.toString('latin1', 0, 4) !== 'wOF2') throw new Error('Not a WOFF2 file');
  const count = bytes.readUInt16BE(12);
  const compressed = bytes.readUInt32BE(20);
  const at = { p: 48 };
  const entries: { tag: string; size: number }[] = [];
  for (let index = 0; index < count; index++) {
    const flags = bytes[at.p++]!;
    const known = flags & 0x3f;
    let tag: string;
    if (known === 63) {
      tag = bytes.toString('latin1', at.p, at.p + 4);
      at.p += 4;
    } else {
      tag = KNOWN_TAGS[known]!;
    }
    const version = flags >> 6;
    const length = base128(bytes, at);
    const transformed = tag === 'glyf' || tag === 'loca' ? version !== 3 : version !== 0;
    entries.push({ tag, size: transformed ? base128(bytes, at) : length });
  }
  const data = brotliDecompressSync(bytes.subarray(at.p, at.p + compressed));
  const tables = new Map<string, Buffer>();
  let offset = 0;
  for (const entry of entries) {
    tables.set(entry.tag, data.subarray(offset, offset + entry.size));
    offset += entry.size;
  }
  return tables;
}

/** The glyph of each code point of the font's Unicode `cmap` (format 4 or 12). */
function cmapOf(table: Buffer): Map<number, number> {
  const records = table.readUInt16BE(2);
  let chosen = -1;
  let rank = -1;
  for (let index = 0; index < records; index++) {
    const platform = table.readUInt16BE(4 + index * 8);
    const encoding = table.readUInt16BE(6 + index * 8);
    const offset = table.readUInt32BE(8 + index * 8);
    const format = table.readUInt16BE(offset);
    const score =
      format === 12
        ? 3
        : format === 4 && platform === 3 && encoding === 1
          ? 2
          : format === 4 && platform === 0
            ? 1
            : -1;
    if (score > rank) {
      rank = score;
      chosen = offset;
    }
  }
  if (chosen < 0) throw new Error('The font has no Unicode cmap');
  const glyphs = new Map<number, number>();
  if (table.readUInt16BE(chosen) === 12) {
    const groups = table.readUInt32BE(chosen + 12);
    for (let index = 0; index < groups; index++) {
      const at = chosen + 16 + index * 12;
      const first = table.readUInt32BE(at);
      const last = table.readUInt32BE(at + 4);
      const glyph = table.readUInt32BE(at + 8);
      for (let code = first; code <= last; code++) glyphs.set(code, glyph + (code - first));
    }
    return glyphs;
  }
  const segments = table.readUInt16BE(chosen + 6) / 2;
  const ends = chosen + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const offsets = deltas + segments * 2;
  for (let segment = 0; segment < segments; segment++) {
    const end = table.readUInt16BE(ends + segment * 2);
    const start = table.readUInt16BE(starts + segment * 2);
    const delta = table.readInt16BE(deltas + segment * 2);
    const range = table.readUInt16BE(offsets + segment * 2);
    for (let code = start; code <= end && code !== 0xffff; code++) {
      let glyph: number;
      if (range === 0) {
        glyph = (code + delta) & 0xffff;
      } else {
        const at = offsets + segment * 2 + range + (code - start) * 2;
        const raw = table.readUInt16BE(at);
        glyph = raw === 0 ? 0 : (raw + delta) & 0xffff;
      }
      if (glyph !== 0) glyphs.set(code, glyph);
    }
  }
  return glyphs;
}

const f2dot14 = (table: Buffer, at: number): number => table.readInt16BE(at) / 16384;

/** The weight axis of `fvar`, and how many axes the font has. */
function axesOf(table: Buffer): { count: number; weight: WeightAxis | null } {
  const start = table.readUInt16BE(4);
  const count = table.readUInt16BE(8);
  const size = table.readUInt16BE(10);
  let weight: WeightAxis | null = null;
  for (let index = 0; index < count; index++) {
    const at = start + index * size;
    if (table.toString('latin1', at, at + 4) === 'wght') {
      weight = {
        index,
        min: table.readInt32BE(at + 4) / 65536,
        default: table.readInt32BE(at + 8) / 65536,
        max: table.readInt32BE(at + 12) / 65536,
      };
    }
  }
  return { count, weight };
}

/** The map of each axis in `avar`. */
function avarOf(table: Buffer | undefined): (readonly (readonly [number, number])[])[] {
  if (table === undefined) return [];
  const maps: (readonly [number, number][])[] = [];
  let at = 8;
  for (let axis = 0; axis < table.readUInt16BE(6); axis++) {
    const pairs = table.readUInt16BE(at);
    at += 2;
    const map: [number, number][] = [];
    for (let pair = 0; pair < pairs; pair++, at += 4)
      map.push([f2dot14(table, at), f2dot14(table, at + 2)]);
    maps.push(map);
  }
  return maps;
}

/** The advance-width variation of `HVAR`; null for a font without it. */
function variationOf(table: Buffer | undefined, axisCount: number): WidthVariation | null {
  if (table === undefined) return null;
  const store = table.readUInt32BE(4);
  const mapping = table.readUInt32BE(8);
  const listAt = store + table.readUInt32BE(store + 2);
  const regionAxes = table.readUInt16BE(listAt);
  const regionCount = table.readUInt16BE(listAt + 2);
  const regions: [number, number, number][][] = [];
  for (let region = 0; region < regionCount; region++) {
    const axes: [number, number, number][] = [];
    for (let axis = 0; axis < regionAxes; axis++) {
      const at = listAt + 4 + (region * regionAxes + axis) * 6;
      axes.push([f2dot14(table, at), f2dot14(table, at + 2), f2dot14(table, at + 4)]);
    }
    regions.push(axes);
  }
  const dataCount = table.readUInt16BE(store + 6);
  const data: { regions: number[]; deltas: number[][] }[] = [];
  for (let index = 0; index < dataCount; index++) {
    const at = store + table.readUInt32BE(store + 8 + index * 4);
    const items = table.readUInt16BE(at);
    const words = table.readUInt16BE(at + 2);
    const used = table.readUInt16BE(at + 4);
    if ((words & 0x8000) !== 0) throw new Error('A font with 32-bit variation deltas is not read');
    const wide = words & 0x7fff;
    const regionIndexes: number[] = [];
    for (let region = 0; region < used; region++)
      regionIndexes.push(table.readUInt16BE(at + 6 + region * 2));
    const deltas: number[][] = [];
    let row = at + 6 + used * 2;
    for (let item = 0; item < items; item++) {
      const values: number[] = [];
      for (let region = 0; region < used; region++) {
        values.push(
          region < wide
            ? table.readInt16BE(row + region * 2)
            : table.readInt8(row + wide * 2 + (region - wide)),
        );
      }
      deltas.push(values);
      row += wide * 2 + (used - wide);
    }
    data.push({ regions: regionIndexes, deltas });
  }
  void axisCount;
  let map: WidthVariation['map'] = (glyph) => [0, glyph];
  if (mapping !== 0) {
    const format = table.readUInt8(mapping);
    const entry = table.readUInt8(mapping + 1);
    const count = format === 0 ? table.readUInt16BE(mapping + 2) : table.readUInt32BE(mapping + 2);
    const start = mapping + (format === 0 ? 4 : 6);
    const size = ((entry >> 4) & 3) + 1;
    const innerBits = (entry & 0xf) + 1;
    map = (glyph) => {
      const index = Math.min(glyph, count - 1);
      let value = 0;
      for (let byte = 0; byte < size; byte++)
        value = value * 256 + table.readUInt8(start + index * size + byte);
      return [Math.floor(value / 2 ** innerBits), value % 2 ** innerBits];
    };
  }
  return { regions, data, map };
}

/** The face of the WOFF2 file `file` (in the fonts folder). */
function faceOf(file: string): Face {
  const tables = tablesOf(readFileSync(new URL(file, FONTS)));
  const table = (tag: string): Buffer => {
    const found = tables.get(tag);
    if (found === undefined) throw new Error(`${file} has no ${tag}`);
    return found;
  };
  const head = table('head');
  const hhea = table('hhea');
  const hmtx = table('hmtx');
  const glyphCount = table('maxp').readUInt16BE(4);
  const metrics = hhea.readUInt16BE(34);
  const advances: number[] = [];
  for (let glyph = 0; glyph < glyphCount; glyph++) {
    advances.push(hmtx.readUInt16BE(Math.min(glyph, metrics - 1) * 4));
  }
  const os2 = table('OS/2');
  const axes = tables.has('fvar') ? axesOf(table('fvar')) : { count: 0, weight: null };
  return {
    unitsPerEm: head.readUInt16BE(18),
    ascender: hhea.readInt16BE(4),
    descender: hhea.readInt16BE(6),
    lineGap: hhea.readInt16BE(8),
    capHeight: os2.readUInt16BE(0) >= 2 ? os2.readInt16BE(88) : 0,
    glyphs: cmapOf(table('cmap')),
    advances,
    axisCount: axes.count,
    weight: axes.weight,
    avar: avarOf(tables.get('avar')),
    variation: variationOf(tables.get('HVAR'), axes.count),
  };
}

/** The normalised coordinate (−1 to 1) of `weight` on `axis`, through the font's `avar`. */
function normalised(face: Face, weight: number): number {
  const axis = face.weight!;
  const clamped = Math.min(axis.max, Math.max(axis.min, weight));
  let value = 0;
  if (clamped > axis.default) value = (clamped - axis.default) / (axis.max - axis.default);
  else if (clamped < axis.default) value = (clamped - axis.default) / (axis.default - axis.min);
  const map = face.avar[axis.index];
  if (map === undefined || map.length === 0) return value;
  for (let index = 1; index < map.length; index++) {
    const [fromA, toA] = map[index - 1]!;
    const [fromB, toB] = map[index]!;
    if (value <= fromB)
      return fromB === fromA ? toB : toA + ((value - fromA) / (fromB - fromA)) * (toB - toA);
  }
  return value;
}

/** The share of a region's delta that applies at the coordinate `value` of the weight axis. */
function scalarOf(
  region: readonly [number, number, number][],
  axis: number,
  value: number,
): number {
  let scalar = 1;
  for (const [index, [start, peak, end]] of region.entries()) {
    if (peak === 0) continue;
    const at = index === axis ? value : 0;
    if (at < start || at > end) return 0;
    if (at === peak) continue;
    scalar *= at < peak ? (at - start) / (peak - start) : (end - at) / (end - peak);
  }
  return scalar;
}

/** The files of each font: its face for upright text and, where it has one, for italic. */
const FILES: Readonly<Record<FontId, { upright: readonly string[]; italic?: readonly string[] }>> =
  {
    inter: { upright: ['InterVariable.woff2'] },
    outfit: { upright: ['Outfit-latin.woff2', 'Outfit-latin-ext.woff2'] },
    nunito: { upright: ['Nunito-latin.woff2', 'Nunito-latin-ext.woff2'] },
    newsreader: {
      upright: ['Newsreader-latin.woff2', 'Newsreader-latin-ext.woff2'],
      italic: ['Newsreader-Italic-latin.woff2', 'Newsreader-Italic-latin-ext.woff2'],
    },
    'saira-semi-condensed': { upright: [] },
  };

/** Saira Semi Condensed has a file for each weight it ships. */
const SAIRA_WEIGHTS = [400, 600, 700, 800, 900];

const cache = new Map<string, Face[]>();

/** The faces (a font's subsets) the text of `font` in `weight` is drawn from. */
function facesOf(font: FontId, weight: number, italic: boolean): Face[] {
  const files =
    font === 'saira-semi-condensed'
      ? ['latin', 'latin-ext'].map(
          (subset) =>
            `SairaSemiCondensed-${SAIRA_WEIGHTS.reduce((best, one) => (Math.abs(one - weight) < Math.abs(best - weight) ? one : best))}-${subset}.woff2`,
        )
      : ((italic ? FILES[font].italic : undefined) ?? FILES[font].upright);
  return files.map((file) => {
    let faces = cache.get(file);
    if (faces === undefined) {
      faces = [faceOf(file)];
      cache.set(file, faces);
    }
    return faces[0]!;
  });
}

/** What a text in a font needs of it: the widths of its letters and its vertical measures, in sizes of the text. */
export interface FontWidths {
  /** The width of `character`, in sizes of the font. */
  advance(character: string): number;
  readonly ascent: number;
  readonly descent: number;
  readonly lineGap: number;
  readonly capHeight: number;
}

/** The widths of `font` at `weight`, upright or italic (`Newsreader` has an italic face; others are slanted, as CSS does, with the width of the upright one). */
export function fontWidths(font: FontId, weight: number, italic = false): FontWidths {
  const faces = facesOf(font, weight, italic);
  const main = faces[0]!;
  const widthIn = (face: Face, glyph: number): number => {
    let units = face.advances[glyph] ?? 0;
    if (face.weight !== null && face.variation !== null) {
      const at = normalised(face, weight);
      const [outer, inner] = face.variation.map(glyph);
      const set = face.variation.data[outer];
      const row = set?.deltas[inner];
      if (set !== undefined && row !== undefined) {
        for (const [index, region] of set.regions.entries()) {
          units +=
            (row[index] ?? 0) * scalarOf(face.variation.regions[region]!, face.weight.index, at);
        }
      }
    }
    return units / face.unitsPerEm;
  };
  const advanceOf = (code: number): number | null => {
    for (const face of faces) {
      const glyph = face.glyphs.get(code);
      if (glyph !== undefined) return widthIn(face, glyph);
    }
    return null;
  };
  const fallback = advanceOf(0x6e) ?? 0.5;
  return {
    advance: (character) => advanceOf(character.codePointAt(0)!) ?? fallback,
    ascent: main.ascender / main.unitsPerEm,
    descent: -main.descender / main.unitsPerEm,
    lineGap: main.lineGap / main.unitsPerEm,
    capHeight: main.capHeight / main.unitsPerEm,
  };
}
