/**
 * The storyboard's view: where a sprite is put in the frame, which sprites are drawn (the ones out
 * of the frame's part of the plane and the ones that cannot be seen are left out), how the dim
 * multiplies the colours, additive blending, the 4:3 cut, and the pictures a time asks for.
 */
import { Texture, TextureSource } from 'pixi.js';
import type { Container, Sprite } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { decodeStoryboard } from '@ord/core';
import type { StoryboardPart } from '@ord/core';
import { StoryboardView } from '../src/render/storyboard/storyboard-view.ts';

const picture = (width: number, height: number): Texture =>
  new Texture({ source: new TextureSource({ width, height }) });

const FRAME = { width: 1920, height: 1080 };

function viewOf(events: string[], size = 64, part: StoryboardPart = 'back'): StoryboardView {
  const storyboard = decodeStoryboard(['[Events]', ...events].join('\n'));
  const texture = picture(size, size);
  return new StoryboardView(storyboard, { texture: () => texture }, part);
}

/** The sprites drawn, bottom first. */
function drawn(view: StoryboardView): Sprite[] {
  const plane = view.display.children[0] as Container;
  return plane.children.flatMap((layer) => (layer as Container).children as Sprite[]);
}

describe('StoryboardView', () => {
  it('puts a sprite at its place in the plane, scaled by the frame height', () => {
    const view = viewOf(['Sprite,Foreground,Centre,"a.png",320,240', ' F,0,0,1000,1,1']);
    view.update(500, FRAME, 'narrow', 0);
    const [sprite] = drawn(view);
    expect(sprite!.position.x).toBeCloseTo(320);
    expect(sprite!.position.y).toBeCloseTo(240);
    const plane = view.display.children[0] as Container;
    expect(plane.scale.x).toBeCloseTo(2.25);
    expect(plane.position.x).toBeCloseTo(240);
  });

  it('leaves out a sprite that is faded out or past the frame', () => {
    const view = viewOf([
      'Sprite,Foreground,Centre,"a.png",320,240',
      ' F,0,0,1000,0,0',
      ' F,0,1000,2000,1,1',
      'Sprite,Foreground,Centre,"a.png",5000,240',
      ' F,0,0,2000,1,1',
    ]);
    view.update(500, FRAME, 'wide', 0);
    expect(drawn(view)).toHaveLength(0);
    view.update(1500, FRAME, 'wide', 0);
    expect(drawn(view)).toHaveLength(1);
  });

  it('shows what is left of the 4:3 part only in the wide frame', () => {
    const lines = ['Sprite,Foreground,Centre,"a.png",-60,240', ' F,0,0,1000,1,1'];
    const wide = viewOf(lines);
    wide.update(500, FRAME, 'wide', 0);
    expect(drawn(wide)).toHaveLength(1);
    expect((wide.display.children[0] as Container).mask).toBeFalsy();
    const narrow = viewOf(lines);
    narrow.update(500, FRAME, 'narrow', 0);
    expect((narrow.display.children[0] as Container).mask).not.toBeNull();
  });

  it('multiplies the colour by what the dim leaves, and draws an additive sprite added', () => {
    const view = viewOf([
      'Sprite,Foreground,Centre,"a.png",320,240',
      ' F,0,0,1000,1,1',
      ' C,0,0,1000,255,255,255,255,255,255',
      ' P,0,0,1000,A',
    ]);
    view.update(500, FRAME, 'narrow', 0.75);
    const [sprite] = drawn(view);
    expect(sprite!.tint).toBe(0x404040);
    expect(sprite!.blendMode).toBe('add');
  });

  it.each([
    ['256,256,256', 0, 0xffffff],
    ['300,0,0', 0, 0xff0000],
    ['0,300,0', 0, 0x00ff00],
    ['0,0,300', 0, 0x0000ff],
    ['-5,0,0', 0, 0x000000],
    ['0,0,-1', 0, 0x000000],
    // The dim takes from the colour as written, not from the end it stops at.
    ['300,300,300', 0.5, 0x969696],
  ])('stops the colour %s at the ends of its range under a dim of %s', (colour, dim, tint) => {
    const view = viewOf([
      'Sprite,Foreground,Centre,"a.png",320,240',
      ' F,0,0,1000,1,1',
      ` C,0,0,1000,${colour}`,
    ]);
    view.update(500, FRAME, 'narrow', dim);
    expect(drawn(view)[0]!.tint).toBe(tint);
  });

  it('draws the layers in order: background, pass, foreground', () => {
    const view = viewOf([
      'Sprite,Foreground,Centre,"a.png",1,1',
      ' F,0,0,1000,1,1',
      'Sprite,Background,Centre,"a.png",2,2',
      ' F,0,0,1000,1,1',
      'Sprite,Pass,Centre,"a.png",3,3',
      ' F,0,0,1000,1,1',
    ]);
    view.update(500, FRAME, 'narrow', 0);
    expect(drawn(view).map((sprite) => sprite.position.x)).toEqual([2, 3, 1]);
  });

  /** One sprite in each layer, told apart by its x. */
  const EVERY_LAYER = [
    ['Overlay', 1],
    ['7', 2],
    ['Foreground', 3],
    ['Fail', 4],
    ['Background', 5],
    ['Pass', 6],
  ].flatMap(([layer, x]) => [`Sprite,${layer},Centre,"l${x}.png",${x},${x}`, ' F,0,0,1000,1,1']);

  it('draws the numbered layers behind the objects, after the foreground, and leaves out the Overlay and Fail', () => {
    const view = viewOf(EVERY_LAYER);
    view.update(500, FRAME, 'narrow', 0);
    expect(drawn(view).map((sprite) => sprite.position.x)).toEqual([5, 6, 3, 2]);
  });

  // osu!lazer shows a layer while `passing ? VisibleWhenPassing : VisibleWhenFailing`: Pass is
  // visible only when passing, Fail only when failing, and Fail sits between Background and Pass.
  it('draws the Fail layer in place of the Pass layer while the play is failing', () => {
    const view = viewOf(EVERY_LAYER);
    view.update(500, FRAME, 'narrow', 0, false);
    expect(drawn(view).map((sprite) => sprite.position.x)).toEqual([5, 4, 3, 2]);
    view.update(500, FRAME, 'narrow', 0, true);
    expect(drawn(view).map((sprite) => sprite.position.x)).toEqual([5, 6, 3, 2]);
  });

  it('draws only the Overlay in front of the objects, and asks only for its pictures', () => {
    const view = viewOf(EVERY_LAYER, 64, 'front');
    view.update(500, FRAME, 'narrow', 0);
    expect(drawn(view).map((sprite) => sprite.position.x)).toEqual([1]);
    const pictures = new Set<string>();
    view.picturesAt(500, pictures);
    expect([...pictures]).toEqual(['l1.png']);
    const behind = new Set<string>();
    viewOf(EVERY_LAYER).picturesAt(500, behind);
    expect([...behind].sort()).toEqual(['l2.png', 'l3.png', 'l5.png', 'l6.png']);
    const failing = new Set<string>();
    viewOf(EVERY_LAYER).picturesAt(500, failing, false);
    expect([...failing].sort()).toEqual(['l2.png', 'l3.png', 'l4.png', 'l5.png']);
  });

  it('asks for the pictures of what is alive, the frame of an animation by its time (250 ms into two frames of 100 ms that loop: the first)', () => {
    const view = viewOf([
      'Sprite,Background,Centre,"a.png",320,240',
      ' F,0,0,1000,1,1',
      'Animation,Background,Centre,"b.png",320,240,2,100,LoopForever',
      ' F,0,0,1000,1,1',
    ]);
    const pictures = new Set<string>();
    view.picturesAt(250, pictures);
    expect([...pictures].sort()).toEqual(['a.png', 'b0.png']);
  });
});
