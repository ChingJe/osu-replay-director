/**
 * What the boxes of a HEIF or AVIF picture (ISO/IEC 23008-12, an ISO base media file with a
 * `meta` box) say about its primary image: the size (`ispe`), the turn (`irot`, `imir`) and
 * the colour (`colr`), found through `pitm` (the primary item) and `iprp` (`ipco` holds the
 * properties, `ipma` says which belong to which item). The pixels are not read.
 */

import type { ColourFacts, ImageFacts } from './facts.ts';
import { multiplyMatrices, orientationOfMatrix, swapsSides } from './orientation.ts';
import { boxes, child } from './mp4/boxes.ts';
import type { Box } from './mp4/boxes.ts';
import { damaged } from './reader.ts';
import type { VideoReader } from './reader.ts';

/** The brands of an image sequence (animated). */
const SEQUENCES: ReadonlySet<string> = new Set(['avis', 'msf1', 'hevc', 'hevx', 'hevm', 'hevs']);
const AVIF: ReadonlySet<string> = new Set(['avif', 'avis']);

/** The matrix `[a, b, c, d]` of a turn counter-clockwise by `quarters` quarter turns. */
function turn(quarters: number): [number, number, number, number] {
  return [
    [1, 0, 0, 1],
    [0, -1, 1, 0],
    [-1, 0, 0, -1],
    [0, 1, -1, 0],
  ][quarters & 3] as [number, number, number, number];
}

/** The primary item's properties, in the order of its associations. */
function propertiesOfPrimary(reader: VideoReader, meta: Box): Box[] {
  // `meta` is a full box: four bytes of version and flags come first.
  const inMeta = boxes(reader, meta.body + 4, meta.end);
  const pitm = inMeta.find((box) => box.type === 'pitm');
  const iprp = inMeta.find((box) => box.type === 'iprp');
  if (iprp === undefined) throw damaged('a picture has no properties');
  const primary =
    pitm === undefined
      ? null
      : reader.u8(pitm.body) === 0
        ? reader.u16(pitm.body + 4)
        : reader.u32(pitm.body + 4);
  const ipco = child(reader, iprp, 'ipco');
  const ipma = child(reader, iprp, 'ipma');
  if (ipco === null || ipma === null) throw damaged('a picture has no properties');
  const all = boxes(reader, ipco.body, ipco.end);
  const version = reader.u8(ipma.body);
  const wide = (reader.u32(ipma.body) & 1) === 1;
  const entries = reader.u32(ipma.body + 4);
  let at = ipma.body + 8;
  for (let i = 0; i < entries && at < ipma.end; i++) {
    reader.part();
    const item = version === 0 ? reader.u16(at) : reader.u32(at);
    at += version === 0 ? 2 : 4;
    const count = reader.u8(at++);
    const found: Box[] = [];
    for (let k = 0; k < count; k++) {
      const value = wide ? reader.u16(at) : reader.u8(at);
      at += wide ? 2 : 1;
      const index = wide ? value & 0x7fff : value & 0x7f;
      const property = all[index - 1];
      if (property !== undefined) found.push(property);
    }
    if (primary === null || item === primary) return found;
  }
  throw damaged('the primary picture has no properties');
}

/**
 * The facts about the picture in the HEIF or AVIF file of `reader` whose major brand is
 * `brand`; throws a `VideoProblem` when its boxes cannot be read.
 */
export function readHeif(reader: VideoReader, brand: string): ImageFacts {
  const top = boxes(reader, 0, reader.length, true);
  const meta = top.find((box) => box.type === 'meta');
  if (meta === undefined) throw damaged('a picture has no meta box');
  const properties = propertiesOfPrimary(reader, meta);
  let width = 0;
  let height = 0;
  let colour: ColourFacts | null = null;
  let matrix: [number, number, number, number] = [1, 0, 0, 1];
  for (const property of properties) {
    switch (property.type) {
      case 'ispe':
        width = reader.u32(property.body + 4);
        height = reader.u32(property.body + 8);
        break;
      case 'irot':
        matrix = multiplyMatrices(matrix, turn(reader.u8(property.body) & 3));
        break;
      case 'imir':
        // An axis of 0 mirrors top to bottom, 1 left to right.
        matrix = multiplyMatrices(
          matrix,
          (reader.u8(property.body) & 1) === 0 ? [1, 0, 0, -1] : [-1, 0, 0, 1],
        );
        break;
      case 'colr':
        if (reader.fourCC(property.body) === 'nclx') {
          colour = {
            primaries: reader.u16(property.body + 4),
            transfer: reader.u16(property.body + 6),
            matrix: reader.u16(property.body + 8),
            fullRange: (reader.u8(property.body + 10) & 0x80) !== 0,
          };
        }
        break;
    }
  }
  const orientation = orientationOfMatrix(matrix) ?? 0;
  return {
    format: AVIF.has(brand) ? 'avif' : 'heif',
    width: swapsSides(orientation) ? height : width,
    height: swapsSides(orientation) ? width : height,
    frames: 1,
    sequence: SEQUENCES.has(brand),
    colour,
  };
}
