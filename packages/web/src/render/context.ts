/** Shared, read-only data every view of one renderer instance draws from. */

import { Container } from 'pixi.js';
import type { Texture } from 'pixi.js';
import type { ProcessedBeatmap, Rgb, SkinIni } from '@ord/core';
import { OBJECT_RADIUS, comboColourOf } from '@ord/core';
import type { SkinImageSource, SkinResolver } from '../skin/types.ts';
import type { MissMarkKind } from './anim/slider-miss-mark.ts';
import type { SkinTextures } from './skin-textures.ts';
import { resolveMissMarkLook } from './slider-miss-look.ts';
import type { MissMarkLook } from './slider-miss-look.ts';
import type { SliderBodyFactory } from './slider-body.ts';

/** Circle sprite and overlay frames of one kind of circle (hit circle, slider start, slider end). */
export interface CircleSkin {
  readonly circle: Texture | null;
  readonly overlay: readonly Texture[];
}

/** Scene layers hit object views add their display objects to. */
export interface ObjectLayers {
  /** osu! pixel space. */
  readonly followPoints: Container;
  /** osu! pixel space: hit300 / hit100 / hit50 / hit0 sprites, below every object. */
  readonly judgements: Container;
  /** osu! pixel space; children sorted so that earlier objects are on top. */
  readonly objects: Container;
  /** osu! pixel space: slider balls and follow circles. */
  readonly sliderBalls: Container;
  /**
   * osu! pixel space: the marks of missed slider points, above every object
   * and slider ball as lazer draws them (a slider's tail lies under its body).
   */
  readonly missMarks: Container;
  /** osu! pixel space: approach circles, above every object and slider ball. */
  readonly approachCircles: Container;
  /** Virtual 640x480 screen space. */
  readonly spinners: Container;
}

/**
 * Makes the scene layers and adds the playfield ones to `playfield`, bottom
 * to top: follow points, judgements, objects, slider balls, the marks of
 * missed slider points, approach circles. `spinners` is a layer of its own.
 */
export function createObjectLayers(playfield: Container, spinners: Container): ObjectLayers {
  const sorted = (): Container => {
    const layer = new Container();
    layer.sortableChildren = true;
    return layer;
  };
  const layers: ObjectLayers = {
    // Ordered by the pair's index, not by when its view was attached (see `FollowPointsView.attach`).
    followPoints: sorted(),
    // Ordered by the object's index, not by when its view was attached (see `JudgementSprite.attach`).
    judgements: sorted(),
    objects: sorted(),
    sliderBalls: sorted(),
    // The latest mark is in front, as lazer orders its judgements above objects.
    missMarks: sorted(),
    approachCircles: sorted(),
    spinners,
  };
  playfield.addChild(
    layers.followPoints,
    layers.judgements,
    layers.objects,
    layers.sliderBalls,
    layers.missMarks,
    layers.approachCircles,
  );
  return layers;
}

export interface RenderContext {
  readonly beatmap: ProcessedBeatmap;
  readonly ini: SkinIni;
  readonly textures: SkinTextures;
  readonly layers: ObjectLayers;
  readonly sliderBodies: SliderBodyFactory;
  readonly hidden: boolean;
  /**
   * The Ok and Meh windows (ms) a circle or slider head not hit fades out between, under lazer's
   * Classic mod; null without it.
   */
  readonly earlyFade: Readonly<{ ok: number; meh: number }> | null;
  /** A missed slider tick fades out (lazer) rather than being gone at its time (stable). */
  readonly fadeMissedTicks: boolean;
  /** Leave out the 300 judgement sprites. Changed between draws (`GameRenderer.setPlayLook`). */
  hideHit300: boolean;
  /** Whether a spinner shows its spins a minute. Changed between draws, as `hideHit300` is. */
  showSpinRate: boolean;
  /** Circle radius in osu! pixels. */
  readonly radius: number;
  /** Scale of circle-like sprites: skin pixels to osu! pixels. */
  readonly circleScale: number;
  readonly preempt: number;
  readonly fadeIn: number;
  /** Skin version >= 2.0: changes a few animations. */
  readonly modernSkin: boolean;
  /** What the mark of a missed slider point looks like in the skins in use. */
  readonly missMarkLooks: Readonly<Record<MissMarkKind, MissMarkLook>>;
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
}

export function rgbToTint(colour: Rgb): number {
  return (colour.r << 16) | (colour.g << 8) | colour.b;
}

/** Order of the sources of skin images: an earlier one is drawn in place of a later one. */
const SOURCE_ORDER: Readonly<Record<SkinImageSource, number>> = {
  beatmap: 0,
  skin: 1,
  fallback: 2,
};

/**
 * Picks the sprites of a slider start or end circle (osu! wiki, "Skinning/osu!"):
 * `sliderstartcircle` / `sliderendcircle` replace `hitcircle`, and when they
 * do, only their own `...overlay` is used - without one there is no overlay
 * at all rather than `hitcircleoverlay`.
 *
 * With several sources (the beatmap's skin elements, the selected skin, the
 * fallback skin) there is one more rule to settle: a source that brings its own
 * `hitcircle` but no `slider*circle` must not pick up a later source's
 * `slider*circle`, which would mix two skins on one slider. The override is
 * therefore only taken from the source `hitcircle` comes from, or an earlier one.
 */
function resolveSliderCircle(
  skin: SkinResolver,
  textures: SkinTextures,
  prefix: 'sliderstartcircle' | 'sliderendcircle',
  hitCircle: CircleSkin,
): CircleSkin {
  const circle = textures.image(prefix);
  const override = skin.image(prefix);
  if (circle === null || override === null) return hitCircle;
  const hitCircleSource = skin.image('hitcircle')?.source;
  if (
    hitCircleSource !== undefined &&
    SOURCE_ORDER[override.source] > SOURCE_ORDER[hitCircleSource]
  ) {
    return hitCircle;
  }

  const overlayName = `${prefix}overlay` as const;
  // The overlay has to come from the same source as the circle.
  const overlaySource = skin.animation(overlayName)[0]?.source;
  const sameSource = overlaySource === undefined || overlaySource === override.source;
  return { circle, overlay: sameSource ? textures.animation(overlayName) : [] };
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
  earlyFade: Readonly<{ ok: number; meh: number }> | null;
  fadeMissedTicks: boolean;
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
    earlyFade: init.earlyFade,
    fadeMissedTicks: init.fadeMissedTicks,
    hideHit300: init.hideHit300,
    showSpinRate: true,
    radius: beatmap.difficulty.radius,
    circleScale: beatmap.difficulty.radius / OBJECT_RADIUS,
    preempt: beatmap.difficulty.preempt,
    fadeIn: beatmap.difficulty.fadeIn,
    modernSkin: ini.general.version >= 2,
    missMarkLooks: {
      ignoreMiss: resolveMissMarkLook(skin, 'ignoreMiss'),
      largeTickMiss: resolveMissMarkLook(skin, 'largeTickMiss'),
    },
    hitCircle,
    sliderStart: resolveSliderCircle(skin, textures, 'sliderstartcircle', hitCircle),
    sliderEnd: resolveSliderCircle(skin, textures, 'sliderendcircle', hitCircle),
    sliderBorder: init.sliderBorder ?? ini.colours.sliderBorder,
    sliderTrackOverride: init.sliderTrackOverride ?? ini.colours.sliderTrackOverride,
    pixelsPerUnit: init.pixelsPerUnit,
    comboTint: (index) => (tints.length === 0 ? 0xffffff : tints[index % tints.length]!),
    comboColour: (index) => comboColourOf(colours, index),
  };
}
