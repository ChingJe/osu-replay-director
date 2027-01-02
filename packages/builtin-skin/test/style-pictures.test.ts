import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SOURCES, buildStylePictures } from '../src/characters/build.ts';
import { paint } from '../src/characters/drawing/canvas.ts';
import { scaled } from '../src/characters/drawing/matrix.ts';
import type { Point } from '../src/characters/drawing/points.ts';
import { cutTo, fill, fillAll, group } from '../src/characters/drawing/tree.ts';
import type { Drawing, Tone } from '../src/characters/drawing/tree.ts';
import { FIXED, layersOf, sharesOf } from '../src/characters/separate.ts';
import { pngSize } from '../src/png.ts';
import { hornsHashes } from './horns-hashes.ts';

const square = (left: number, top: number, side: number): Point[] => [
  [left, top],
  [left + side, top],
  [left + side, top + side],
  [left, top + side],
];

describe('painting a drawing', () => {
  const INK: Tone = { ink: 1 };
  const alphaOf = (drawing: readonly Drawing[], scale = 1): Float32Array =>
    paint(drawing, { width: 4, height: 4, scale }, (tone) => [tone.ink ?? 0], 1)[1]!;

  it('covers a pixel by the part of it the shape lies on', () => {
    const alpha = alphaOf([fill(square(0.5, 0.5, 2), INK)]);
    expect([...alpha.slice(0, 4)]).toEqual([0.25, 0.5, 0.25, 0]);
    expect([...alpha.slice(4, 8)]).toEqual([0.5, 1, 0.5, 0]);
    expect([...alphaOf([fill(square(1, 1, 4), INK)], 0.5)]).toEqual([...alpha]);
  });

  it('leaves a hole where a ring inside goes round the other way', () => {
    const ring = [square(0, 0, 4), square(1, 1, 2).reverse()];
    expect([...alphaOf([fillAll(ring, INK)]).slice(4, 8)]).toEqual([1, 0, 0, 1]);
  });

  it('shows what a group holds only inside its edge, and mirrors a ring without losing it', () => {
    const cut = cutTo(square(0, 0, 2), [fill(square(1, 0, 3), INK)]);
    expect([...alphaOf([cut]).slice(0, 4)]).toEqual([0, 1, 0, 0]);
    const mirrored = group([fill(square(-2, 0, 2), INK)], { move: scaled(-1, 1), opacity: 0.5 });
    expect([...alphaOf([mirrored]).slice(0, 4)]).toEqual([0.5, 0.5, 0, 0]);
  });

  it('blends evenly between the stops of a gradient', () => {
    const stops = [
      { at: 0, tone: INK, alpha: 0 },
      { at: 1, tone: INK, alpha: 1 },
    ];
    const alpha = alphaOf([fill(square(0, 0, 4), { from: [0, 0], to: [4, 0], stops })]);
    expect([...alpha.slice(0, 4)]).toEqual([0.125, 0.375, 0.625, 0.875]);
  });
});

describe('taking a drawing apart', () => {
  const drawing = [
    fill(square(0, 0, 14.5), { coat: 1 }),
    fill(square(3.3, 3.3, 9), { coat: 0.6, shade: 0.4 }),
    group([fill(square(5, 1, 7.2), { '#ff8000': 1 })], { opacity: 0.5 }),
    fill(square(8.4, 8.4, 6), { shade: 1 }),
  ];
  const size = { width: 16, height: 16, scale: 1 };
  const COLOURS: Record<string, readonly number[]> = { coat: [0.2, 0.9, 0.1], shade: [0.7, 0, 1] };

  it('gives layers that show the drawing again in any colours', () => {
    const names = ['coat', 'shade', FIXED];
    const layers = layersOf(sharesOf(drawing, ['coat', 'shade'], size), names);
    const whole = paint(
      drawing,
      size,
      (tone) =>
        [0, 1, 2].map((c) =>
          Object.entries(tone).reduce(
            (sum, [name, share]) => sum + (COLOURS[name] ?? [1, 128 / 255, 0])[c]! * share,
            0,
          ),
        ),
      3,
    );
    for (let i = 0; i < size.width * size.height; i++) {
      const laid = [0, 0, 0, 0];
      for (const name of names) {
        const { colour, alpha } = layers.get(name)!;
        const a = alpha[i]!;
        [0, 1, 2, 3].forEach((c) => {
          const value = c === 3 ? 1 : colour === null ? COLOURS[name]![c]! : colour[c]![i]!;
          laid[c] = value * a + laid[c]! * (1 - a);
        });
      }
      laid.forEach((value, c) => {
        expect(value, `pixel ${i}, plane ${c}`).toBeCloseTo(whole[c]![i]!, 4);
      });
    }
  });

  it('refuses a tone no layer is for', () => {
    expect(() => sharesOf(drawing, ['coat'], size)).toThrow('shade');
  });
});

describe('the pictures of Horns', () => {
  it('have the same pixels on every system', () => {
    const recorded = path.join(import.meta.dirname, 'horns-pictures.json');
    expect(hornsHashes()).toEqual(JSON.parse(readFileSync(recorded, 'utf8')));
  });
});

describe('building the pictures', () => {
  let place: string;
  let source: string;
  const build = () =>
    buildStylePictures({ folder: path.join(place, 'styles'), width: 70, sources: [source] });

  beforeEach(() => {
    place = mkdtempSync(path.join(tmpdir(), 'ord-pictures-'));
    source = path.join(place, 'source.ts');
    writeFileSync(source, 'one');
  });
  afterEach(() => rmSync(place, { recursive: true, force: true }));

  it('draws them once, and again when a source changed or a picture is gone', () => {
    const face = path.join(place, 'styles', 'character.horns', 'images', 'face.png');
    expect(build()).toBe(29);
    expect(pngSize(readFileSync(face))).toEqual({ width: 70, height: 80 });
    const first = statSync(face).mtimeMs;
    expect(build()).toBe(0);
    expect(statSync(face).mtimeMs).toBe(first);

    writeFileSync(source, 'two');
    expect(build()).toBe(29);
    expect(build()).toBe(0);

    rmSync(face);
    expect(build()).toBe(29);
    expect(existsSync(face)).toBe(true);
  });

  it('counts every file they are drawn by as a source', () => {
    const drawnBy = new Set<string>();
    const follow = (file: string): void => {
      if (drawnBy.has(file)) return;
      drawnBy.add(file);
      for (const [, next] of readFileSync(file, 'utf8').matchAll(/ from '(\.[^']+)'/g))
        follow(path.join(path.dirname(file), next!));
    };
    follow(path.join(import.meta.dirname, '..', 'src', 'characters', 'build.ts'));
    expect([...drawnBy].map((file) => path.basename(file))).toContain('canvas.ts');
    const counted = (file: string) =>
      SOURCES.some((place) => file === place || file.startsWith(`${place}${path.sep}`));
    expect([...drawnBy].filter((file) => !counted(file))).toEqual([]);
  });
});
