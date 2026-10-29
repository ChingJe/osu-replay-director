import { describe, expect, it } from 'vitest';
import {
  BEATMAP_FOLDER_RULES,
  SKIN_FOLDER_RULES,
  fileIndexKey,
  findSkinAnimationFiles,
  findSkinImageFile,
} from '../src/index.ts';
import type { FileIndex } from '../src/index.ts';

/** A folder's file index, as the library builds it. */
function folder(names: string[]): FileIndex {
  return Object.fromEntries(names.map((name) => [fileIndexKey(name), name]));
}

const FILES = folder([
  'HitCircle.png',
  'hitcircle@2x.png',
  'approachcircle@2x.png',
  'cursor.jpg',
  'Playfield.JPG',
  'hit300-0.png',
  'hit300-1@2x.png',
  'hit300-3.png',
  'hit300.png',
  'hit100.png',
  'sliderb0.png',
  'sliderb1.png',
  'sb/hit50.png',
]);

describe("a skin's folder", () => {
  it('takes @2x first, then the normal file, and names the scale', () => {
    expect(findSkinImageFile(FILES, 'hitcircle', SKIN_FOLDER_RULES)).toEqual({
      path: 'hitcircle@2x.png',
      scale: 2,
    });
    expect(findSkinImageFile(FILES, 'approachcircle', SKIN_FOLDER_RULES)).toEqual({
      path: 'approachcircle@2x.png',
      scale: 2,
    });
  });

  it('matches names in any case, and takes .jpg only for backgrounds', () => {
    expect(findSkinImageFile(FILES, 'HIT100', SKIN_FOLDER_RULES)?.path).toBe('hit100.png');
    expect(findSkinImageFile(FILES, 'cursor', SKIN_FOLDER_RULES)).toBeNull();
    expect(findSkinImageFile(FILES, 'playfield', SKIN_FOLDER_RULES)?.path).toBe('Playfield.JPG');
    expect(findSkinImageFile(FILES, 'constructor', SKIN_FOLDER_RULES)).toBeNull();
  });

  it('reads frames to the first gap, each in its own resolution, before the still image', () => {
    expect(findSkinAnimationFiles(FILES, 'hit300', '-', SKIN_FOLDER_RULES)).toEqual([
      { path: 'hit300-0.png', scale: 1 },
      { path: 'hit300-1@2x.png', scale: 2 },
    ]);
    expect(findSkinAnimationFiles(FILES, 'hit100', '-', SKIN_FOLDER_RULES)).toEqual([
      { path: 'hit100.png', scale: 1 },
    ]);
    expect(findSkinAnimationFiles(FILES, 'sliderb', '', SKIN_FOLDER_RULES)).toHaveLength(2);
    expect(findSkinAnimationFiles(FILES, 'sliderb', '-', SKIN_FOLDER_RULES)).toEqual([]);
  });
});

describe("a beatmap's folder", () => {
  it('never takes an @2x file, and draws its normal file at its own size', () => {
    expect(findSkinImageFile(FILES, 'hitcircle', BEATMAP_FOLDER_RULES)).toEqual({
      path: 'HitCircle.png',
      scale: 1,
    });
    expect(findSkinImageFile(FILES, 'approachcircle', BEATMAP_FOLDER_RULES)).toBeNull();
  });

  it('ends an animation at a frame it has only as @2x', () => {
    expect(findSkinAnimationFiles(FILES, 'hit300', '-', BEATMAP_FOLDER_RULES)).toEqual([
      { path: 'hit300-0.png', scale: 1 },
    ]);
  });

  it('does not take files of its sub-folders for skin elements', () => {
    expect(findSkinImageFile(FILES, 'hit50', BEATMAP_FOLDER_RULES)).toBeNull();
  });
});
