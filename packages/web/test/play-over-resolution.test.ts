// A play drawn in a second skin over the player's renderer makes its slider bodies again when the
// screen's pixel ratio changes (the window moved to a screen of another scale), as the player's own does.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GameRenderer } from '../src/render/renderer.ts';
import type { Layout } from '../src/render/layout.ts';
import type { RenderFrame } from '../src/render/types.ts';
import { UnpaintedRenderers } from './unpainted-renderer.ts';

type Fit = { resolution: number; scale: number };

/** What the test reads of a renderer besides its public parts. */
interface Inside {
  readonly layout: Layout;
  readonly fit: Fit;
  readonly views: { rescale(): void };
  prepare(frame: RenderFrame, hud?: boolean): void;
  drawPlayOver(frame: RenderFrame, layout: Layout, fit: Fit): void;
}

const inside = (game: GameRenderer): Inside => game as unknown as Inside;

const FRAME = { time: 0 } as unknown as RenderFrame;

// PixiJS asks a canvas for a WebGL context to learn the shader precision the first time a shader is
// made; there is no page here, so it is given one that answers.
beforeAll(() => {
  const gl = { getShaderPrecisionFormat: () => ({ precision: 23 }), getExtension: () => null };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => gl }) });
});
afterAll(() => vi.unstubAllGlobals());

describe('the play of a second skin drawn over the player’s renderer', () => {
  it('makes its slider bodies again for the new pixel ratio, once', () => {
    const games = new UnpaintedRenderers();
    const host = inside(games.of('builtin:host'));
    const second = games.of('imported:second');
    inside(second).prepare = () => {};
    const rescaled = vi.spyOn(inside(second).views, 'rescale');
    const { scale } = host.fit;
    inside(second).drawPlayOver(FRAME, host.layout, { resolution: 1, scale });
    expect(rescaled).not.toHaveBeenCalled();
    inside(second).drawPlayOver(FRAME, host.layout, { resolution: 2, scale });
    expect(rescaled).toHaveBeenCalledTimes(1);
    inside(second).drawPlayOver(FRAME, host.layout, { resolution: 2, scale });
    expect(rescaled).toHaveBeenCalledTimes(1);
    expect(inside(second).fit).toEqual({ resolution: 2, scale });
  });
});
