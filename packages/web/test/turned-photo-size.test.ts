// A phone's upright photo is often stored lying down with an EXIF orientation: its size, for the
// framing handles and for the box it is put in, is the upright one the browser draws.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { app1, exifOrientationData, makeJpeg } from '../../../test-support/images.ts';
import { until } from '../../../test-support/timing.ts';
import { mediaShape } from '../src/assets/media-shape.ts';
import { pictureSizeOf } from '../src/assets/picture-size.ts';
import { addedBox } from '../src/project/element-clips.ts';

const photo = makeJpeg(400, 300, [app1(exifOrientationData(6))]);

beforeEach(() => {
  vi.stubGlobal('fetch', async () => new Response(photo.slice()));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it('frames an avatar of a turned photo by its upright size', async () => {
  const loaded = vi.fn();
  pictureSizeOf('made-up-turned-avatar', loaded);
  await until(() => loaded.mock.calls.length > 0);
  expect(pictureSizeOf('made-up-turned-avatar', loaded)).toEqual({ w: 300, h: 400 });
});

it('puts a turned photo on the time line in an upright box', async () => {
  const shape = await mediaShape('made-up-turned-photo', 'jpeg');
  expect(shape).toMatchObject({ width: 300, height: 400 });
  const box = addedBox(shape, { x: 0, y: 0, width: 1920, height: 1080 });
  expect(box.width / box.height).toBeCloseTo(3 / 4, 2);
});
