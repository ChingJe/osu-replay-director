/**
 * Where a skin keeps the icon of each mod, which of them are drawn, and how a picture's
 * transparent edges are trimmed.
 */
import { describe, expect, it } from 'vitest';
import { fileIndexKey } from '../src/file-names.ts';
import {
  MAX_ICON_ASPECT,
  MOD_ICON_ELEMENTS,
  iconAspect,
  modIconFile,
  modIconFiles,
  trimBounds,
} from '../src/skin/mod-icons.ts';

/** A file index of `paths`, as the library builds one. */
function indexOf(...paths: string[]): Record<string, string> {
  return Object.fromEntries(paths.map((path) => [fileIndexKey(path), path]));
}

describe('the files a skin keeps its mod icons in', () => {
  it('has the eighteen of the osu!standard mods, each in its own file', () => {
    expect(Object.keys(MOD_ICON_ELEMENTS)).toEqual([
      'EZ',
      'NF',
      'HT',
      'HR',
      'SD',
      'PF',
      'DT',
      'NC',
      'HD',
      'FL',
      'RX',
      'AP',
      'SO',
      'AT',
      'CN',
      'SV2',
      'TP',
      'TD',
    ]);
    expect(MOD_ICON_ELEMENTS.HD).toBe('selection-mod-hidden');
    expect(MOD_ICON_ELEMENTS.AP).toBe('selection-mod-relax2');
    expect(MOD_ICON_ELEMENTS.SV2).toBe('selection-mod-scorev2');
    expect(new Set(Object.values(MOD_ICON_ELEMENTS)).size).toBe(18);
  });

  it('finds the icons of a skin that has two of them, and no other', () => {
    const files = indexOf('selection-mod-hidden.png', 'selection-mod-doubletime@2x.png');
    expect(modIconFile(files, 'HD')).toEqual({ path: 'selection-mod-hidden.png', scale: 1 });
    expect(modIconFile(files, 'DT')).toEqual({ path: 'selection-mod-doubletime@2x.png', scale: 2 });
    for (const acronym of ['HR', 'CL', 'NM', 'DA', 'NC']) {
      expect(modIconFile(files, acronym), acronym).toBeNull();
    }
    expect(modIconFiles(files).map(({ acronym }) => acronym)).toEqual(['DT', 'HD']);
  });

  it('prefers the file of twice the size to the plain one', () => {
    const files = indexOf('selection-mod-hidden.png', 'selection-mod-hidden@2x.png');
    expect(modIconFile(files, 'HD')).toEqual({ path: 'selection-mod-hidden@2x.png', scale: 2 });
  });

  it('does not tell capitals from small letters, and takes a PNG only', () => {
    expect(modIconFile(indexOf('Selection-Mod-Hidden.PNG'), 'HD')).toEqual({
      path: 'Selection-Mod-Hidden.PNG',
      scale: 1,
    });
    expect(modIconFile(indexOf('selection-mod-hidden.jpg'), 'HD')).toBeNull();
  });

  it('does not read the frames of an animation', () => {
    expect(
      modIconFile(indexOf('selection-mod-hidden-0.png', 'selection-mod-hidden-1.png'), 'HD'),
    ).toBeNull();
  });

  it('has no icon for a mod written as more than its acronym', () => {
    const files = indexOf('selection-mod-doubletime.png');
    expect(modIconFile(files, 'DT')).not.toBeNull();
    expect(modIconFile(files, 'DT(1.3x)')).toBeNull();
    expect(modIconFile(files, '')).toBeNull();
    expect(modIconFile(files, 'constructor')).toBeNull();
  });
});

/** An RGBA picture of `width` × `height` in which the pixels `opaque` (x, y) have alpha `alpha`. */
function picture(
  width: number,
  height: number,
  opaque: ReadonlyArray<readonly [number, number]>,
  alpha = 255,
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (const [x, y] of opaque) rgba[(y * width + x) * 4 + 3] = alpha;
  return rgba;
}

describe('the trim of a picture’s transparent edges', () => {
  it('is the box of the pixels that are not transparent', () => {
    const rgba = picture(10, 8, [
      [2, 1],
      [6, 4],
    ]);
    expect(trimBounds(rgba, 10, 8)).toEqual({ x: 2, y: 1, width: 5, height: 4 });
  });

  it('is the whole picture when it touches every edge', () => {
    const rgba = picture(4, 3, [
      [0, 0],
      [3, 2],
    ]);
    expect(trimBounds(rgba, 4, 3)).toEqual({ x: 0, y: 0, width: 4, height: 3 });
  });

  it('counts an alpha of 16 and less as transparent, and 17 as not', () => {
    expect(trimBounds(picture(3, 3, [[1, 1]], 16), 3, 3)).toBeNull();
    expect(trimBounds(picture(3, 3, [[1, 1]], 17), 3, 3)).toEqual({
      x: 1,
      y: 1,
      width: 1,
      height: 1,
    });
  });

  it('is nothing for a picture that is all transparent, which has no icon', () => {
    expect(trimBounds(picture(5, 5, []), 5, 5)).toBeNull();
    expect(trimBounds(new Uint8ClampedArray(0), 0, 0)).toBeNull();
  });

  it('gives the aspect of the trimmed picture, at most 2.1', () => {
    expect(iconAspect({ x: 0, y: 0, width: 66, height: 51 })).toBeCloseTo(66 / 51, 10);
    expect(iconAspect({ x: 3, y: 2, width: 40, height: 40 })).toBe(1);
    expect(iconAspect({ x: 0, y: 0, width: 300, height: 100 })).toBe(MAX_ICON_ASPECT);
    expect(MAX_ICON_ASPECT).toBe(2.1);
  });
});
