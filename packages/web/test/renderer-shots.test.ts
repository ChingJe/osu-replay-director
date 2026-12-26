import { expect, it, vi } from 'vitest';
import type { SkinIni } from '@ord/core';
import { RendererShots } from '../src/render/shots.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';

const cursors: { size: number; resets: number; gone: boolean }[] = [];
vi.mock('../src/render/cursor.ts', async () => {
  const { Container } = await import('pixi.js');
  return {
    Cursor: class {
      container = new Container();
      resets = 0;
      gone = false;
      size: number;
      constructor(_textures: unknown, _ini: unknown, size: number) {
        this.size = size;
        cursors.push(this);
      }
      setSize(size: number): void {
        this.size = size;
      }
      reset(): void {
        this.resets++;
      }
      destroy(): void {
        this.gone = true;
      }
    },
  };
});

it('takes some of an export’s shots, leaving out those other renderers draw', () => {
  const shots = new RendererShots({} as SkinTextures, {} as SkinIni, 3, 1);
  shots.setCursorSize(2);
  shots.use(2);
  shots.use(5);
  expect(cursors.map(({ size }) => size)).toEqual([2, 2, 2]);
  shots.setCursorSize(1.5);
  expect(cursors.map(({ size }) => size)).toEqual([1.5, 1.5, 1.5]);
  shots.use(2);
  expect(shots.cursor).toBe(cursors[1]);
  shots.reset(2);
  shots.reset(4);
  expect(cursors.map(({ resets }) => resets)).toEqual([0, 1, 0]);
  shots.resetAll();
  expect(cursors.map(({ resets }) => resets)).toEqual([1, 2, 1]);
  shots.destroy();
  expect(cursors.every(({ gone }) => gone)).toBe(true);
});
