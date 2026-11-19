/**
 * The scene elements of the flat templates: the grade in a ring, the corner marks that frame
 * something, and the judgements as tiles. They are drawn on the theme's plate and in its fonts,
 * each in its own pixels like the other elements (see `scene-elements.ts`).
 */

import { Container, Graphics } from 'pixi.js';
import { clampUnit, sceneText } from '@ord/core';
import type { SceneElement, SceneRect } from '@ord/core';
import { mixColour } from '../render/hud/colour-mix.ts';
import { gradeColour } from '../render/grade-colors.ts';
import { JUDGEMENTS, fitWidth, labelOptions, sceneLabel } from './scene-style.ts';
import type { ElementContext, ElementView } from './scene-style.ts';
import { backOut } from './scene-timing.ts';

/** The grade, upright in the numbers font, inside a ring on the card's plate; it pops in. */
export function gradeRingView(
  element: SceneElement,
  size: SceneRect,
  context: ElementContext,
): ElementView {
  const { palette } = context;
  const display = new Container();
  const diameter = Math.min(size.width, size.height);
  const centre = { x: size.width / 2, y: size.height / 2 };
  const ring = new Graphics()
    .circle(centre.x, centre.y, diameter / 2)
    .fill({ color: palette.surface, alpha: Math.max(palette.surfaceAlpha, 0.9) })
    .stroke({
      width: 2,
      color: mixColour(palette.border, palette.muted, 0.35),
      alignment: 1,
    });
  const grade = context.data.play.grade;
  const letter = sceneLabel(
    sceneText(context.data, 'play.grade') ?? grade,
    {
      size: Math.min(element.style.size, diameter * 0.75),
      weight: element.style.weight,
      fill: gradeColour(grade),
      font: element.style.font,
      glow: null,
    },
    palette,
  );
  letter.anchor.set(0.5);
  letter.position.set(centre.x, centre.y);
  fitWidth(letter, diameter * 0.8);
  const base = letter.scale.x;
  display.addChild(ring, letter);
  return {
    display,
    ownMotion: true,
    update(progress) {
      display.alpha = clampUnit(progress * 2);
      letter.scale.set(base * (1.4 - 0.4 * backOut(progress)));
    },
  };
}

/** Corner marks in the accent colour framing the rectangle, each arm `style.size` long. */
export function cornersView(
  element: SceneElement,
  size: SceneRect,
  context: ElementContext,
): ElementView {
  const arm = Math.min(element.style.size, size.width / 2, size.height / 2);
  const { width, height } = size;
  const marks = new Graphics()
    .moveTo(0, arm)
    .lineTo(0, 0)
    .lineTo(arm, 0)
    .moveTo(width - arm, 0)
    .lineTo(width, 0)
    .lineTo(width, arm)
    .moveTo(width, height - arm)
    .lineTo(width, height)
    .lineTo(width - arm, height)
    .moveTo(arm, height)
    .lineTo(0, height)
    .lineTo(0, height - arm)
    .stroke({ width: 3, color: context.palette.accent, alignment: 0.5, cap: 'square' });
  return { display: marks, update() {} };
}

/** 300, 100, 50 and miss as tiles on the card's plate, each topped by a rule of its colour. */
export function judgementTilesView(
  element: SceneElement,
  size: SceneRect,
  context: ElementContext,
): ElementView {
  const { palette } = context;
  const display = new Container();
  const gap = 8;
  const width = (size.width - gap * (JUDGEMENTS.length - 1)) / JUDGEMENTS.length;
  const labelSize = Math.max(11, Math.round(element.style.size * 0.36));
  const radius = Math.min(4, palette.radius);
  JUDGEMENTS.forEach((tile, index) => {
    const x = index * (width + gap);
    const plate = new Graphics()
      .roundRect(x, 0, width, size.height, radius)
      .fill({ color: palette.surface, alpha: palette.surfaceAlpha })
      .stroke({ width: 1, color: palette.border, alpha: palette.borderAlpha, alignment: 1 })
      .rect(x, 0, width, 3)
      .fill(palette.judgement[tile.colour]);
    const name = sceneLabel(
      tile.name,
      { size: labelSize, weight: 500, fill: palette.muted, caption: true },
      palette,
    );
    const value = sceneLabel(
      sceneText(context.data, `play.${tile.key}`) ?? '0',
      { ...labelOptions(element.style, context), fill: palette.text },
      palette,
    );
    const content = labelSize * 1.3 + element.style.size * 1.1;
    const top = (size.height - content) / 2;
    name.anchor.set(0.5, 0);
    name.position.set(x + width / 2, top);
    value.anchor.set(0.5, 0);
    value.position.set(x + width / 2, top + labelSize * 1.3);
    fitWidth(value, width - 16);
    display.addChild(plate, name, value);
  });
  return { display, update() {} };
}
