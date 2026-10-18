/** Shared, read-only data every view of one renderer instance draws from. */

import type { Container, Texture } from 'pixi.js';
import type { ProcessedBeatmap, Rgb, SkinIni } from '@ord/core';
import { OBJECT_RADIUS, comboColourOf } from '@ord/core';
import type { SkinResolver } from '../skin/types.ts';
import { frameDuration } from './animation.ts';
import type { SkinTextures } from './skin-textures.ts';
import type { SliderBodyFactory } from './slider-body.ts';

/** Circle sprite and overlay frames of one kind of circle (hit circle, slider start, slider end). */
export interface CircleSkin {
  readonly circle: Texture | null;
  readonly overlay: readonly Texture[];
}

/** Scene layers hit object views add their display objects to. */
interface ObjectLayers {
  /** osu! pixel space. */
  readonly followPoints: Container;
  /** osu! pixel space: hit300 / hit100 / hit50 / hit0 sprites, below every object. */
  readonly judgements: Container;
  /** osu! pixel space; children sorted so that earlier objects are on top. */
  readonly objects: Container;
  /** osu! pixel space: slider balls and follow circles. */
  readonly sliderBalls: Container;
  /** osu! pixel space: approach circles, above every object and slider ball. */
  readonly approachCircles: Container;
  /** Virtual 640x480 screen space. */
  readonly spinners: Container;
}

export interface RenderContext {
  readonly beatmap: ProcessedBeatmap;
  readonly ini: SkinIni;
  readonly textures: SkinTextures;
  readonly layers: ObjectLayers;
  readonly sliderBodies: SliderBodyFactory;
  readonly hidden: boolean;
  /** Leave out the 300 judgement sprites. */
  readonly hideHit300: boolean;
  /** Circle radius in osu! pixels. */
  readonly radius: number;
  /** Scale of circle-like sprites: skin pixels to osu! pixels. */
  readonly circleScale: number;
  readonly preempt: number;
  readonly fadeIn: number;
  /** Skin version >= 2.0: changes a few animations. */
  readonly modernSkin: boolean;
  readonly hitCircle: CircleSkin;
  readonly sliderStart: CircleSkin;
  readonly sliderEnd: CircleSkin;
  readonly sliderBorder: Rgb;
  /** Null: the track uses the combo colour. */
  readonly sliderTrackOverride: Rgb | null;
  /** Screen (CSS) pixels per osu! pixel; changes on resize. */
  pixelsPerUnit: number;
  /** Combo colour of an object as a 0xRRGGBB tint. */
  comboTint(comboColourIndex: number): number;
  comboColour(comboColourIndex: number): Rgb;
  /** Frame duration (ms) of an animation obeying `AnimationFramerate`. */
  frameDuration(frameCount: number): number;
}

export function rgbToTint(colour: Rgb): number {
  return (colour.r << 16) | (colour.g << 8) | colour.b;
}

function hasOwnElement(skin: SkinResolver, name: string): boolean {
  return skin.hasOwn(name) || skin.hasOwn(`${name}-0`);
}

/**
 * Picks the sprites of a slider start or end circle (osu! wiki, "Skinning/osu!"):
 * `sliderstartcircle` / `sliderendcircle` replace `hitcircle`, and when they
 * do, only their own `...overlay` is used - without one there is no overlay
 * at all rather than `hitcircleoverlay`.
 *
 * With skin fallback there is one more rule to settle: a selected skin that
 * brings its own `hitcircle` but no `slider*circle` must not pick up the
 * fallback skin's `slider*circle`, which would mix two skins on one slider.
 * The override is therefore only taken from the skin `hitcircle` comes from.
 */
function resolveSliderCircle(
  skin: SkinResolver,
  textures: SkinTextures,
  prefix: 'sliderstartcircle' | 'sliderendcircle',
  hitCircle: CircleSkin,
): CircleSkin {
  const circle = textures.image(prefix);
  if (circle === null) return hitCircle;
  const ownOverride = skin.hasOwn(prefix);
  const ownHitCircle = skin.hasOwn('hitcircle');
  if (!ownOverride && ownHitCircle) return hitCircle;

  const overlayName = `${prefix}overlay` as const;
  const overlay = textures.animation(overlayName);
  // The overlay has to come from the same skin as the circle.
  const sameSkin = hasOwnElement(skin, overlayName) === ownOverride;
  return { circle, overlay: sameSkin ? overlay : [] };
}

export interface ContextInit {
  beatmap: ProcessedBeatmap;
  skin: SkinResolver;
  textures: SkinTextures;
  layers: ObjectLayers;
  sliderBodies: SliderBodyFactory;
  comboColours: readonly Rgb[];
  sliderBorder: Rgb | null;
  sliderTrackOverride: Rgb | null;
  hidden: boolean;
  hideHit300: boolean;
  pixelsPerUnit: number;
}

export function createRenderContext(init: ContextInit): RenderContext {
  const { beatmap, skin, textures } = init;
  const ini = skin.ini;
  const hitCircle: CircleSkin = {
    circle: textures.image('hitcircle'),
    overlay: textures.animation('hitcircleoverlay'),
  };
  const colours = init.comboColours;
  const tints = colours.map(rgbToTint);

  return {
    beatmap,
    ini,
    textures,
    layers: init.layers,
    sliderBodies: init.sliderBodies,
    hidden: init.hidden,
    hideHit300: init.hideHit300,
    radius: beatmap.difficulty.radius,
    circleScale: beatmap.difficulty.radius / OBJECT_RADIUS,
    preempt: beatmap.difficulty.preempt,
    fadeIn: beatmap.difficulty.fadeIn,
    modernSkin: ini.general.version >= 2,
    hitCircle,
    sliderStart: resolveSliderCircle(skin, textures, 'sliderstartcircle', hitCircle),
    sliderEnd: resolveSliderCircle(skin, textures, 'sliderendcircle', hitCircle),
    sliderBorder: init.sliderBorder ?? ini.colours.sliderBorder,
    sliderTrackOverride: init.sliderTrackOverride ?? ini.colours.sliderTrackOverride,
    pixelsPerUnit: init.pixelsPerUnit,
    comboTint: (index) => (tints.length === 0 ? 0xffffff : tints[index % tints.length]!),
    comboColour: (index) => comboColourOf(colours, index),
    frameDuration: (frameCount) => frameDuration(frameCount, ini.general.animationFramerate),
  };
}
