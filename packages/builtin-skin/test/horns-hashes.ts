import { createHash } from 'node:crypto';
import { hornsPictures } from '../src/characters/horns/pictures.ts';

/** A hash of the pixels of every picture of Horns, drawn at a quarter of its size. */
export function hornsHashes(): Record<string, string> {
  const { pictures } = hornsPictures(400);
  return Object.fromEntries(
    [...pictures].map(([name, pixels]) => [
      name,
      createHash('sha256').update(pixels).digest('hex'),
    ]),
  );
}
