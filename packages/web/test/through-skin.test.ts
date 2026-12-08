/**
 * A frame whose play another renderer draws is drawn in three steps over one WebGL context: the
 * background and what is behind the playfield, the play (by the other renderer), then the HUD
 * over it. What each step shows is the layers' visibility; it comes back as it was, and the steps
 * make no list of the stage's children for each frame.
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

function scene() {
  const background = layer('background');
  const behind = layer('behind');
  const playfield = layer('playfield');
  const spinners = layer('spinners');
  const hud = layer('hud');
  const hidden = layer('hidden', false);
  const stage = { children: [background, behind, playfield, spinners, hud, hidden] };
  const overlay = layer('overlay');
  /** The names of what shows at each draw. */
  const drawn: string[][] = [];
  const showing = (): string[] => {
    // Written with a loop: the test counts the lists the steps make.
    const names: string[] = [];
    for (const child of stage.children) if (child.visible) names.push(child.name);
    if (overlay.visible) names.push(overlay.name);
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
    stage: stage as unknown as Container,
    playLayers: [playfield, spinners],
    hudLayer: () => hud,
    overlay: () => overlay,
    updateHud: () => {},
    drawPlayOver: () => {
      drawn.push(['other: ' + showing().join(',')]);
    },
  };
  const through = new ThroughSkins({} as GameRenderer, host);
  const other = { isDestroyed: false, reset: () => {} } as unknown as GameRenderer;
  return { through, other, drawn, stage, overlay };
}

const FRAME = { time: 0 } as unknown as RenderFrame;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('drawing a frame through another renderer', () => {
  it('draws the background first, the other renderer’s play, then the HUD over it', () => {
    const { through, other, drawn } = scene();
    through.draw(FRAME, other);
    expect(drawn).toEqual([
      // Not the play, not the HUD, and not the failure effect.
      ['background', 'behind'],
      // The other renderer draws while the same layers are hidden.
      ['other: background,behind'],
      // Only the HUD, and the failure effect over it.
      ['hud', 'overlay'],
    ]);
  });

  it('leaves every layer as visible as it was, also when a step throws', () => {
    const { through, other, stage, overlay } = scene();
    through.draw(FRAME, other);
    expect(stage.children.map((child) => child.visible)).toEqual([
      true,
      true,
      true,
      true,
      true,
      false,
    ]);
    expect(overlay.visible).toBe(true);
    const broken = scene();
    (broken.through as unknown as { host: ThroughHost }).host.renderer.render = () => {
      throw new Error('lost');
    };
    expect(() => broken.through.draw(FRAME, broken.other)).toThrow('lost');
    expect(broken.stage.children.map((child) => child.visible)).toEqual([
      true,
      true,
      true,
      true,
      true,
      false,
    ]);
    expect(broken.overlay.visible).toBe(true);
  });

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
