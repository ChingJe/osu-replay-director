/**
 * The preview's frames of two clips of one animated picture, through what the renderer tells the
 * window's media before it draws: each clip keeps its own frame while the frame of its time is decoded.
 */
import { defaultSkinIni } from '@ord/core';
import { clipLayers, lookKey, PerPlay } from '@ord/core/edit';
import type { EditTimeline, FramePlan } from '@ord/core/edit';
import { describe, expect, it, vi } from 'vitest';
import { fakeTextMeasuring } from '../../../test-support/text-measure.ts';
import { until } from '../../../test-support/timing.ts';
import { element, timeline, videoTrack } from '../../core/test/edit-fixtures.ts';
import { input, planAt } from '../../core/test/edit-plan-fixtures.ts';
import { mediaSources } from '../src/export/clip-media.ts';
import { ElementLayers } from '../src/render/hud/element-layers.ts';
import type { AssetMedia } from '../src/render/media/asset-media.ts';
import {
  FULL_HD,
  GIF,
  STATE,
  TEXTURES,
  WINDOWS,
  fakeMedia,
  frameShown,
  framed,
  lookOf,
} from './own-picture-parts.ts';
import { useRecordingCanvases } from './recording-canvas.ts';

const shared = vi.hoisted(() => ({ media: null as AssetMedia | null }));

vi.mock('../src/render/media/asset-media.ts', async (original) => ({
  ...(await original<typeof import('../src/render/media/asset-media.ts')>()),
  windowAssetMedia: () => shared.media!,
}));

const { PlanRenderer } = await import('../src/export/plan-renderer.ts');

useRecordingCanvases();
fakeTextMeasuring();

const OWN = { player: { avatar: framed(0, GIF) } };
const LOOK = lookOf('builtin:playerInfo.classic', OWN);

/** The renderer's own step that tells the window's media what a frame shows, before it is drawn. */
interface MediaStep {
  prepareMedia(plans: readonly FramePlan[], wait: boolean): Promise<void>;
}

/**
 * Clips `a` and `b` of the player's animated picture (three frames of 100 ms, for ever), the one
 * `ahead` starting at 1000 ms and the other at 1150 ms, drawn as the preview draws a frame: the
 * renderer's media step, which does not wait, then the elements.
 */
function preview(ahead: 'a' | 'b') {
  const { media } = fakeMedia();
  shared.media = media;
  const clip = (id: string, start: number) => element(id, 'playerInfo', start, 4000, LOOK as never);
  const value: EditTimeline = timeline({
    video: (['a', 'b'] as const).map((id) =>
      videoTrack(id, [clip(id, id === ahead ? 1000 : 1150)]),
    ),
  });
  const renderer = Object.assign(Object.create(PlanRenderer.prototype) as MediaStep, {
    iconSkins: new Set(),
    setup: {
      plays: new PerPlay({ play: { data: { storyboard: null } }, widgets: { sources: null } }),
    },
    mediaOf: mediaSources(value),
    sceneData: null,
  });
  const layers = new ElementLayers(TEXTURES, defaultSkinIni(), WINDOWS, {
    looks: [{ ...LOOK, key: lookKey(LOOK) } as never],
    media,
  });
  layers.layout(FULL_HD);
  /** Draws video time `time`: the frame each clip shows, by clip id. */
  const draw = async (time: number): Promise<Record<string, number | null>> => {
    const plan = planAt(input(value), time);
    await renderer.prepareMedia([plan], false);
    const shown: Record<string, number | null> = {};
    for (const layer of clipLayers(plan.layers)) {
      if (layer.kind !== 'element') continue;
      const { front } = layers.show(
        layer.look,
        null,
        'auto',
        STATE,
        500,
        layer.clock,
        layer.clipId,
        OWN,
      );
      shown[layer.clipId] = frameShown(front);
    }
    return shown;
  };
  return { draw, destroy: () => layers.destroy() };
}

describe('two clips of one animated picture in the preview', () => {
  it.each(['a', 'b'] as const)(
    'keep their own frame while the one ahead (%s) waits for its next',
    async (ahead) => {
      const behind = ahead === 'a' ? 'b' : 'a';
      const { draw, destroy } = preview(ahead);
      await until(
        async () => {
          const shown = await draw(1150);
          return shown[ahead] === 1 && shown[behind] === 0;
        },
        { what: 'the first frames' },
      );
      // Frame 2, the one of the clip ahead 60 ms on, is not decoded yet.
      expect(await draw(1210)).toEqual({ [ahead]: 1, [behind]: 0 });
      await until(async () => (await draw(1210))[ahead] === 2, { what: 'frame 2' });
      expect([0, 2].map((frame) => shared.media!.peek(GIF)!.shows(frame))).toEqual([true, true]);
      await draw(9000);
      expect([0, 2].map((frame) => shared.media!.peek(GIF)!.shows(frame))).toEqual([false, false]);
      destroy();
    },
  );
});
