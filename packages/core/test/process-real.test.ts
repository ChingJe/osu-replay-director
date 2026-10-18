import { beforeAll, expect, it } from 'vitest';
import { parseBeatmap } from '../src/beatmap/parser.ts';
import { processBeatmap } from '../src/objects/process.ts';
import type { ProcessedBeatmap } from '../src/objects/types.ts';
import type { Vec2 } from '../src/types.ts';
import { LOCAL_FILES, describeWithLocalData, localPath } from '../../../test-support/local-data.ts';
import { readZipTextEntries } from './zip-reader.ts';

describeWithLocalData(
  'processBeatmap: local real map (local data)',
  [LOCAL_FILES.realMapOsz],
  () => {
    const byVersion = new Map<string, ProcessedBeatmap>();
    const declaredLengths = new Map<string, number[]>();

    beforeAll(async () => {
      const files = await readZipTextEntries(localPath(LOCAL_FILES.realMapOsz), (name) =>
        name.endsWith('.osu'),
      );
      for (const text of files.values()) {
        const parsed = parseBeatmap(text);
        byVersion.set(parsed.metadata.version, processBeatmap(parsed));
        declaredLengths.set(
          parsed.metadata.version,
          parsed.hitObjects.flatMap((object) => (object.kind === 'slider' ? [object.length] : [])),
        );
      }
    });

    // Max combo reported by rosu-pp-js for each difficulty.
    it.each([
      ['Normal', 656],
      ["MapperA's Hard", 985],
      ["MapperB's Insane", 1242],
      ["MapperD's Special", 1658],
      ["MapperC's DiffC", 1714],
      ['DiffD', 1925],
    ])('%s has max combo %d', (version, maxCombo) => {
      const beatmap = byVersion.get(version)!;
      expect(beatmap.maxCombo).toBe(maxCombo);

      let counted = 0;
      for (const object of beatmap.hitObjects) {
        if (object.kind !== 'slider') {
          counted += 1;
          continue;
        }
        const kinds = object.events.map((event) => event.kind);
        expect(kinds.filter((kind) => kind === 'head')).toHaveLength(1);
        expect(kinds.filter((kind) => kind === 'tail')).toHaveLength(1);
        expect(kinds.filter((kind) => kind === 'repeat')).toHaveLength(object.slides - 1);
        counted += kinds.length;
      }
      expect(counted).toBe(maxCombo);
    });

    it('gives every slider a path of its declared length', () => {
      for (const [version, beatmap] of byVersion) {
        const sliders = beatmap.hitObjects.filter((object) => object.kind === 'slider');
        const lengths = declaredLengths.get(version)!;
        expect(sliders).toHaveLength(lengths.length);
        sliders.forEach((slider, i) => {
          const { points, cumulativeLength, length } = slider.path;
          expect(length).toBe(lengths[i]);
          expect(points.length).toBeGreaterThanOrEqual(2);
          expect(cumulativeLength).toHaveLength(points.length);

          // The vertices really add up to that length, and distances only grow.
          let total = 0;
          for (let p = 1; p < points.length; p++) {
            total += Math.hypot(points[p]!.x - points[p - 1]!.x, points[p]!.y - points[p - 1]!.y);
            expect(cumulativeLength[p]!).toBeGreaterThanOrEqual(cumulativeLength[p - 1]!);
          }
          expect(total).toBeCloseTo(length, 6);
        });
      }
    });

    it('draws every slider at least as long as its declared length before fitting', () => {
      // The editor snaps the declared length down to the beat grid, so the curve
      // drawn by the control points is trimmed, never stretched by more than a
      // few pixels. A curve that comes out much too short would be a path bug.
      for (const beatmap of byVersion.values()) {
        const excess = beatmap.hitObjects
          .filter((object) => object.kind === 'slider')
          .map((slider) => slider.path.calculatedLength - slider.path.length)
          .sort((a, b) => a - b);
        expect(excess[0]!).toBeGreaterThan(-8);
        expect(excess[Math.floor(excess.length / 2)]!).toBeLessThan(30);
      }
    });

    it('produces finite positions and consistent times', () => {
      for (const beatmap of byVersion.values()) {
        const finite = (point: Vec2): boolean =>
          Number.isFinite(point.x) && Number.isFinite(point.y);
        beatmap.hitObjects.forEach((object, index) => {
          expect(object.index).toBe(index);
          expect(finite(object.position) && finite(object.endPosition)).toBe(true);
          expect(finite(object.stackedPosition) && finite(object.stackedEndPosition)).toBe(true);
          expect(Number.isFinite(object.time) && Number.isFinite(object.endTime)).toBe(true);
          expect(object.endTime).toBeGreaterThanOrEqual(object.time);
          if (index > 0) {
            expect(object.time).toBeGreaterThanOrEqual(beatmap.hitObjects[index - 1]!.time);
          }
          if (object.kind !== 'slider') return;

          expect(object.path.points.every(finite)).toBe(true);
          expect(object.duration).toBeGreaterThan(0);
          expect(object.spanDuration * object.slides).toBeCloseTo(object.duration, 6);
          expect(object.velocity).toBeGreaterThan(0);
          expect(object.edgeSounds).toHaveLength(object.slides + 1);
          expect(object.tailJudgeTime).toBeLessThan(object.endTime);
          expect(object.tailJudgeTime).toBeGreaterThanOrEqual(object.time + object.duration / 2);

          let previous = -Infinity;
          for (const event of object.events) {
            expect(finite(event.stackedPosition)).toBe(true);
            expect(event.time).toBeGreaterThanOrEqual(previous);
            expect(event.time).toBeGreaterThanOrEqual(object.time);
            expect(event.time).toBeLessThanOrEqual(object.endTime);
            previous = event.time;
          }
          // Positions stay within a generous margin of the playfield.
          for (const point of object.path.points) {
            expect(Math.abs(object.position.x + point.x - 256)).toBeLessThan(600);
            expect(Math.abs(object.position.y + point.y - 192)).toBeLessThan(600);
          }
        });
      }
    });

    it('keeps stack heights plausible', () => {
      for (const beatmap of byVersion.values()) {
        const offsetPerLevel = -6.4 * (beatmap.difficulty.radius / 64);
        let stacked = 0;
        for (const object of beatmap.hitObjects) {
          expect(Number.isInteger(object.stackHeight)).toBe(true);
          expect(Math.abs(object.stackHeight)).toBeLessThanOrEqual(10);
          if (object.kind === 'spinner') expect(object.stackHeight).toBe(0);
          if (object.stackHeight !== 0) stacked += 1;
          expect(object.stackedPosition.x - object.position.x).toBeCloseTo(
            object.stackHeight * offsetPerLevel,
            9,
          );
          expect(object.stackedPosition.y - object.position.y).toBeCloseTo(
            object.stackHeight * offsetPerLevel,
            9,
          );
        }
        // Stacks exist but are the exception.
        expect(stacked).toBeGreaterThan(0);
        expect(stacked).toBeLessThan(beatmap.hitObjects.length / 2);
      }
    });

    it('restarts combo numbers on every new combo', () => {
      for (const beatmap of byVersion.values()) {
        const objects = beatmap.hitObjects;
        expect(objects[0]!.newCombo).toBe(true);
        expect(objects.at(-1)!.lastInCombo).toBe(true);
        objects.forEach((object, index) => {
          const previous = objects[index - 1];
          if (object.newCombo) {
            expect(object.comboNumber).toBe(1);
            if (previous) {
              expect(previous.lastInCombo).toBe(true);
              expect(object.comboColourIndex).toBeGreaterThan(previous.comboColourIndex);
            }
          } else if (previous) {
            expect(object.comboNumber).toBe(previous.comboNumber + 1);
            expect(object.comboColourIndex).toBe(previous.comboColourIndex);
            expect(previous.lastInCombo).toBe(false);
          }
          if (previous?.kind === 'spinner' && object.kind !== 'spinner') {
            expect(object.newCombo).toBe(true);
          }
          expect(object.comboNumber).toBeLessThanOrEqual(30);
        });
      }
    });

    it('resolves every hit sound to concrete values', () => {
      for (const beatmap of byVersion.values()) {
        for (const object of beatmap.hitObjects) {
          const all =
            object.kind === 'slider' ? [object.hitSound, ...object.edgeSounds] : [object.hitSound];
          for (const sound of all) {
            expect([1, 2, 3]).toContain(sound.normalSet);
            expect([1, 2, 3]).toContain(sound.additionSet);
            expect(sound.volume).toBeGreaterThanOrEqual(0);
            expect(sound.volume).toBeLessThanOrEqual(100);
            expect(sound.index).toBeGreaterThanOrEqual(0);
          }
        }
      }
    });
  },
);
