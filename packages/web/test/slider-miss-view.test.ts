import { describe, expect, it } from 'vitest';
import { Container, Graphics, Sprite, Texture } from 'pixi.js';
import { createGame, createRules, defaultSkinIni, fileIndexKey } from '@ord/core';
import type { GameEvent, Slider } from '@ord/core';
import { createObjectLayers, createRenderContext } from '../src/render/context.ts';
import type { ContextInit, RenderContext } from '../src/render/context.ts';
import type { SkinTextures } from '../src/render/skin-textures.ts';
import { SliderView } from '../src/render/views/slider-view.ts';
import { PlayStates } from '../src/playback/play-states.ts';
import { createSkinResolver } from '../src/skin/index.ts';
import type { SkinManifest } from '@ord/core';
import { SLIDER, makeMap } from './play-helpers.ts';

const map = makeMap([SLIDER]);
const slider = map.hitObjects[0] as Slider;

function skinWith(version: number, names: string[]): SkinManifest {
  const ini = defaultSkinIni();
  ini.general.version = version;
  const files: Record<string, string> = {};
  for (const name of names) files[fileIndexKey(`${name}.png`)] = `${name}.png`;
  return { id: 'imported:test', files, ini };
}

function setUp(skinManifest: SkinManifest) {
  const skin = createSkinResolver(skinManifest, null);
  const textures: SkinTextures = {
    image: (name) => (skin.image(name) === null ? null : Texture.EMPTY),
    animation: (name) => skin.animation(name).map(() => Texture.EMPTY),
    frameDuration: () => 1000,
    font: () => new Map(),
    sources: [],
    destroy: () => {},
  };
  const playfield = new Container();
  const layers = createObjectLayers(playfield, new Container());
  const context: RenderContext = createRenderContext({
    beatmap: map,
    skin,
    textures,
    layers,
    sliderBodies: {
      create: () => ({ mesh: new Container(), setAlpha: () => {}, destroy: () => {} }),
    },
    comboColours: [],
    sliderBorder: null,
    sliderTrackOverride: null,
    hidden: false,
    hideHit300: false,
    pixelsPerUnit: 1,
  } as unknown as ContextInit);
  const view = new SliderView(context);
  view.attach(slider);
  return { playfield, layers, view };
}

/** The play state of a lazer play with no input at all: every point of the slider is missed. */
function missedSlider() {
  const game = createGame(map, { rules: createRules({ client: 'lazer', mods: [] }) });
  const states = new PlayStates(map, 'lazer');
  const events: GameEvent[] = [
    ...game.applyFrame({ time: 0, position: { x: 0, y: 0 }, keys: [] }),
    ...game.endInput(),
    ...game.advance(5000),
  ];
  for (const event of events) states.apply(event);
  const state = states.objects[0]!;
  const tail = state.sliderMisses!.find((mark) => mark.kind === 'ignoreMiss')!;
  return { state, tail };
}

/** The default circles on show with the tint of a missed tail. */
const greyCircles = (layer: Container) =>
  (visible(layer, Graphics) as Graphics[]).filter((circle) => circle.tint === 0x808080);

const visible = (layer: Container, type: typeof Graphics | typeof Sprite) =>
  layer.children.filter((child) => child instanceof type && child.visible);

describe('the marks of missed slider points in the slider view', () => {
  it('draws the default mark of a missed tail, grey and gone later', () => {
    const { layers, view } = setUp(skinWith(2.5, []));
    const { state, tail } = missedSlider();
    view.update(tail.time + 50, state, Number.NEGATIVE_INFINITY);
    const circles = visible(layers.missMarks, Graphics) as Graphics[];
    const grey = circles.filter((circle) => circle.tint === 0x808080);
    expect(grey).toHaveLength(1);
    const point = slider.events[tail.eventIndex]!.stackedPosition;
    expect([grey[0]!.x, grey[0]!.y]).toEqual([point.x, point.y]);
    expect(visible(layers.missMarks, Sprite)).toHaveLength(0);
    view.update(tail.time + 2000, state, Number.NEGATIVE_INFINITY);
    expect(visible(layers.missMarks, Graphics)).toHaveLength(0);
  });

  it('draws the skin image when the skin has sliderendmiss', () => {
    const { layers, view } = setUp(skinWith(2.5, ['sliderendmiss']));
    const { state, tail } = missedSlider();
    view.update(tail.time + 50, state, Number.NEGATIVE_INFINITY);
    expect(visible(layers.missMarks, Sprite)).toHaveLength(1);
    expect(greyCircles(layers.missMarks)).toHaveLength(0);
  });

  it('draws the skin image of a missed repeat from slidertickmiss, the tail still by default', () => {
    const { layers, view } = setUp(skinWith(2.5, ['slidertickmiss']));
    const { state, tail } = missedSlider();
    const repeat = state.sliderMisses!.find((mark) => mark.kind === 'largeTickMiss')!;
    view.update(repeat.time + 50, state, Number.NEGATIVE_INFINITY);
    expect(visible(layers.missMarks, Sprite)).toHaveLength(1);
    view.update(tail.time + 50, state, Number.NEGATIVE_INFINITY);
    expect(greyCircles(layers.missMarks)).toHaveLength(1);
  });

  it('draws nothing for a version 1 skin that has sliderpoint10 but no sliderendmiss', () => {
    const { layers, view } = setUp(skinWith(1, ['sliderpoint10']));
    const { state, tail } = missedSlider();
    view.update(tail.time + 50, state, Number.NEGATIVE_INFINITY);
    expect(visible(layers.missMarks, Sprite)).toHaveLength(0);
    expect(greyCircles(layers.missMarks)).toHaveLength(0);
  });

  it('puts the latest mark in front', () => {
    const { layers, view } = setUp(skinWith(2.5, []));
    const { state } = missedSlider();
    const marks = [...state.sliderMisses!].sort((a, b) => a.time - b.time);
    const last = marks.at(-1)!;
    const earlier = marks.at(-2)!;
    // Both are on screen when they come within a mark's life of each other.
    view.update(Math.max(last.time, earlier.time) + 20, state, Number.NEGATIVE_INFINITY);
    const shown = visible(layers.missMarks, Graphics) as Graphics[];
    expect(shown.length).toBeGreaterThan(1);
    expect(new Set(shown.map((circle) => circle.zIndex)).size).toBe(shown.length);
    expect(layers.missMarks.sortableChildren).toBe(true);
    const front = shown.reduce((a, b) => (a.zIndex > b.zIndex ? a : b));
    expect(front.zIndex).toBe(-Math.min(...shown.map((s) => -s.zIndex)));
  });
});

describe('the scene layers', () => {
  it('stack the marks above the slider balls and below the approach circles', () => {
    const playfield = new Container();
    const layers = createObjectLayers(playfield, new Container());
    const index = (layer: Container): number => playfield.getChildIndex(layer);
    expect(index(layers.missMarks)).toBeGreaterThan(index(layers.objects));
    expect(index(layers.missMarks)).toBeGreaterThan(index(layers.sliderBalls));
    expect(index(layers.missMarks)).toBeLessThan(index(layers.approachCircles));
  });
});
