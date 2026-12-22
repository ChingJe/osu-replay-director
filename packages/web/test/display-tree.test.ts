/**
 * What the copy of a display tree (`treeOf`) tells apart: every property that changes the pixels a
 * node draws makes the copies differ, and what only names an object (the ids Pixi gives) does not.
 * The tests of the HUD elements and packs compare such copies, so a difference the copy cannot see
 * is one they cannot see either.
 */
import {
  BlurFilter,
  Container,
  Graphics,
  NineSliceSprite,
  Rectangle,
  Sprite,
  Text,
  Texture,
} from 'pixi.js';
import type { Filter } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { drawsInk, treeOf } from './display-tree.ts';
import { useRecordingCanvases } from './recording-canvas.ts';

useRecordingCanvases();

function picture(label: string, width: number, height: number): Texture {
  return new Texture({
    source: Texture.WHITE.source,
    frame: new Rectangle(0, 0, 1, 1),
    orig: new Rectangle(0, 0, width, height),
    label,
  });
}

/** A filter by its settings: the real ones need a canvas to be made. */
class FakeBlur {
  readonly enabled = true;
  readonly padding = 0;
  readonly antialias = 'inherit';
  readonly resolution = 1;
  readonly blendRequired = false;
  readonly clipToViewport = true;
  readonly strength: number;
  constructor(strength: number) {
    this.strength = strength;
  }
}

/** A long polygon whose last point is `last`: deep in the shape's instructions. */
function polygon(last: number): Container {
  const root = new Container();
  const shape = new Graphics();
  const points = Array.from({ length: 40 }, (_, k) => [k * 3, k % 2 ? 0 : 10]).flat();
  points[points.length - 1] = last;
  shape.poly(points).fill(0xff0000);
  root.addChild(new Container()).addChild(shape);
  return root;
}

/** The copies of `make()` made with each of `values` differ from one another, and from themselves not. */
function expectTold<T>(values: readonly T[], make: (value: T) => Container): void {
  const copies = values.map((value) => JSON.stringify(treeOf(make(value))));
  expect(new Set(copies).size).toBe(values.length);
  expect(JSON.stringify(treeOf(make(values[0]!)))).toBe(copies[0]);
}

describe('the copy of a display tree', () => {
  it('sees a point of a polygon however deep it is', () => {
    expectTold([10, 11], polygon);
  });

  it('sees the texture, size and borders of a nine-slice sprite', () => {
    const made = (change: (sprite: NineSliceSprite) => void) => () => {
      const sprite = new NineSliceSprite({ texture: picture('a', 40, 40) });
      sprite.width = 100;
      sprite.height = 50;
      change(sprite);
      return sprite;
    };
    const changes: ((sprite: NineSliceSprite) => void)[] = [
      () => {},
      (sprite) => {
        sprite.texture = picture('b', 40, 40);
      },
      (sprite) => {
        sprite.texture = picture('a', 50, 40);
      },
      (sprite) => {
        sprite.width = 101;
      },
      (sprite) => {
        sprite.height = 51;
      },
      (sprite) => {
        sprite.leftWidth = 5;
      },
      (sprite) => {
        sprite.topHeight = 5;
      },
    ];
    expectTold(changes, (change) => made(change)());
  });

  it('sees the texture, size and anchor of a sprite', () => {
    const changes: ((sprite: Sprite) => void)[] = [
      () => {},
      (sprite) => {
        sprite.texture = picture('b', 40, 40);
      },
      (sprite) => {
        sprite.scale.set(2, 1);
      },
      (sprite) => {
        sprite.anchor.set(0.5, 0);
      },
    ];
    expectTold(changes, (change) => {
      const sprite = new Sprite(picture('a', 40, 40));
      change(sprite);
      return sprite;
    });
  });

  it('sees how a node is blended, filtered and shown', () => {
    const changes: ((node: Container) => void)[] = [
      () => {},
      (node) => {
        node.blendMode = 'add';
      },
      (node) => {
        node.filters = [new FakeBlur(4) as unknown as Filter];
      },
      (node) => {
        node.filters = [new FakeBlur(8) as unknown as Filter];
      },
      (node) => {
        node.renderable = false;
      },
      (node) => {
        node.tint = 0x336699;
      },
    ];
    expectTold(changes, (change) => {
      const node = new Container();
      change(node);
      return node;
    });
  });

  it('sees what a text says and every part of its style that changes its pixels', () => {
    const changes: ((text: Text) => void)[] = [
      () => {},
      (text) => {
        text.text = 'other';
      },
      (text) => {
        text.style.letterSpacing = 3;
      },
      (text) => {
        text.style.wordWrap = true;
      },
      (text) => {
        text.style.wordWrap = true;
        text.style.wordWrapWidth = 50;
      },
      (text) => {
        text.style.align = 'right';
      },
      (text) => {
        text.style.dropShadow = { color: 0x000000, alpha: 0.5, blur: 4, distance: 2, angle: 1 };
      },
      (text) => {
        text.style.stroke = { color: 0xff0000, width: 2 };
      },
      (text) => {
        text.style.fontStyle = 'italic';
      },
      (text) => {
        text.style.lineHeight = 30;
      },
      (text) => {
        text.anchor.set(1, 0.5);
      },
      (text) => {
        text.resolution = 2;
      },
    ];
    expectTold(changes, (change) => {
      const text = new Text({ text: 'text', style: { fontSize: 16 } });
      change(text);
      return text;
    });
  });

  it('sees where a text breaks only while it wraps', () => {
    const text = (wrap: boolean, width: number) => {
      const made = new Text({ text: 'text', style: { fontSize: 16 } });
      made.style.wordWrap = wrap;
      made.style.wordWrapWidth = width;
      return made;
    };
    expect(JSON.stringify(treeOf(text(false, 50)))).toBe(JSON.stringify(treeOf(text(false, 90))));
    expect(JSON.stringify(treeOf(text(true, 50)))).not.toBe(JSON.stringify(treeOf(text(true, 90))));
  });

  it('sees a mask and what a hidden child would be', () => {
    const masked = (shape: number) => {
      const node = new Container();
      const mask = new Graphics().rect(0, 0, shape, 10).fill(0xffffff);
      node.addChild(mask);
      node.mask = mask;
      return node;
    };
    expectTold([10, 12], masked);
  });

  it('does not tell objects apart by the ids Pixi gives them', () => {
    expect(JSON.stringify(treeOf(polygon(10)))).toBe(JSON.stringify(treeOf(polygon(10))));
  });

  it('sees the strength of a blur, and not what Pixi numbers it by', () => {
    expectTold([2, 3], (strength) => {
      const sprite = new Sprite(picture('a', 40, 40));
      sprite.filters = [new BlurFilter({ strength })];
      return sprite;
    });
  });
});

describe('whether a display tree draws anything', () => {
  const holding = (child: Container): Container => {
    const holder = new Container();
    holder.addChild(child);
    return holder;
  };

  it('is so for a shape, a picture and a text, however deep', () => {
    const drawn = [
      polygon(10),
      new Sprite(picture('a', 40, 40)),
      new Text({ text: 'text', style: { fontSize: 16 } }),
    ];
    for (const node of drawn) expect(drawsInk(holding(holding(node)))).toBe(true);
  });

  it('is not so for holders, empty parts, masks and what is hidden or clear', () => {
    const masked = new Container();
    const mask = new Graphics().rect(0, 0, 10, 10).fill(0xffffff);
    masked.addChild(mask);
    masked.mask = mask;
    const hidden = polygon(10);
    hidden.visible = false;
    const clear = polygon(10);
    clear.alpha = 0;
    const blank = [
      new Container(),
      new Graphics(),
      new Sprite(Texture.EMPTY),
      new Text({ text: ' ', style: { fontSize: 16 } }),
      masked,
      hidden,
      clear,
    ];
    for (const node of blank) expect(drawsInk(holding(node))).toBe(false);
  });
});
