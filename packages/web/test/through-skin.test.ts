/**
 * A frame whose play another renderer draws is drawn in three steps over one WebGL context: what is
 * behind the play, the play (by the other renderer), then the failure effect and what is over it.
 * What each step shows is the layers' visibility; it comes back as it was, and the steps make no
 * list for each frame.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Container, WebGLRenderer } from 'pixi.js';
import { ThroughSkins } from '../src/render/through-skin.ts';
import type { ThroughHost } from '../src/render/through-skin.ts';
import type { GameRenderer } from '../src/render/renderer.ts';
import type { RenderFrame } from '../src/render/types.ts';

/** A display object as far as the steps look at it. */
function layer(name: string, visible = true): Container {
  return { name, visible } as unknown as Container;
}

function scene(playShown = true) {
  const parts = {
    stage: layer('stage'),
    play: layer('play', playShown),
    overlay: layer('overlay'),
    front: layer('front'),
  };
  const { stage, play, overlay, front } = parts;
  /** The names of what shows at each draw. */
  const drawn: string[][] = [];
  const showing = (): string[] => {
    // Written with a loop: the test counts the lists the steps make.
    const names: string[] = [];
    for (const each of [stage, overlay, front]) if (each.visible) names.push(each.name);
    if (stage.visible && play.visible) names.push(play.name);
    return names;
  };
  const renderer = {
    render: () => {
      drawn.push(showing());
    },
  } as unknown as WebGLRenderer;
  const host: ThroughHost = {
    renderer,
    root: {} as Container,
    stage,
    play,
    overEffect: front,
    overlay: () => overlay,
    updateHud: () => {},
    drawPlayOver: () => {
      drawn.push(['other: ' + showing().join(',')]);
    },
  };
  const through = new ThroughSkins({} as GameRenderer, host);
  const other = { isDestroyed: false, reset: () => {} } as unknown as GameRenderer;
  const visible = (): boolean[] => [stage, play, overlay, front].map((each) => each.visible);
  return { through, other, drawn, visible };
}

const FRAME = { time: 0 } as unknown as RenderFrame;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('drawing a frame through another renderer', () => {
  it('draws what is behind the play first, the other renderer’s play, then the effect and what is over it', () => {
    const { through, other, drawn } = scene();
    through.draw(FRAME, other);
    expect(drawn).toEqual([['stage'], ['other: stage'], ['overlay', 'front']]);
  });

  it.each([true, false])(
    'leaves every layer as visible as it was (%s), also when a step throws',
    (shown) => {
      const { through, other, visible } = scene(shown);
      through.draw(FRAME, other);
      expect(visible()).toEqual([true, shown, true, true]);
      const broken = scene(shown);
      (broken.through as unknown as { host: ThroughHost }).host.renderer.render = () => {
        throw new Error('lost');
      };
      expect(() => broken.through.draw(FRAME, broken.other)).toThrow('lost');
      expect(broken.visible()).toEqual([true, shown, true, true]);
    },
  );

  it('makes no list or set of the stage for the frames after the first', () => {
    const { through, other } = scene();
    through.draw(FRAME, other);
    const lists = [
      vi.spyOn(Array.prototype, 'filter'),
      vi.spyOn(Array.prototype, 'map'),
      vi.spyOn(Array.prototype, 'slice'),
      vi.spyOn(Array.prototype, 'flatMap'),
      vi.spyOn(Array.prototype, 'forEach'),
    ];
    const sets = vi.fn();
    const NativeSet = globalThis.Set;
    globalThis.Set = class extends NativeSet<unknown> {
      constructor(values?: Iterable<unknown> | null) {
        super(values);
        sets();
      }
    } as unknown as SetConstructor;
    try {
      for (let frame = 0; frame < 200; frame++) through.draw(FRAME, other);
    } finally {
      globalThis.Set = NativeSet;
    }
    for (const spy of lists) expect(spy).not.toHaveBeenCalled();
    expect(sets).not.toHaveBeenCalled();
  });
});
