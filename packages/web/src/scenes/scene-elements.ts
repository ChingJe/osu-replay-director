/**
 * The drawing of each kind of scene element, in the element's own pixels (its rectangle's top
 * left is 0, 0; sizes are those of a 1920x1080 frame). The scene view places, fades and moves
 * the elements; an element only draws what it shows at a moment of its appearance (bars that
 * fill, numbers that count up, the grade that pops in).
 */

import { Container, Graphics, Sprite } from 'pixi.js';
import { sceneText } from '@ord/core';
import type { SceneElement, SceneRect } from '@ord/core';
import { JUDGEMENT_COLOURS } from '../render/hud/widget.ts';
import { starColor, starTextColor } from '../render/star-colors.ts';
import { createChartView } from './scene-charts.ts';
import { countUpText, fillSceneText, statGridValues } from './scene-rules.ts';
import {
  SCENE_COLOURS,
  barFill,
  drawModBadges,
  drawPanel,
  drawTile,
  fitWidth,
  labelOptions,
  nameColour,
  parseColour,
  placeText,
  sceneLabel,
} from './scene-style.ts';
import { gradeColour } from '../render/grade-colors.ts';
import type { ElementContext, ElementView } from './scene-style.ts';
import { backOut, clampUnit, easeOut } from './scene-timing.ts';

/** A view that does not change while it appears. */
function still(display: Container): ElementView {
  return { display, update() {} };
}

function textView(element: SceneElement, size: SceneRect, context: ElementContext): ElementView {
  const source = element.text ?? '';
  const filled = fillSceneText(source, context.data) ?? '';
  const display = new Container();
  const { style } = element;
  const options = labelOptions(style, context);

  // A text in the star rating's colour is drawn on a pill of it.
  const stars = context.data.beatmap.stars;
  if (style.colour === 'stars' && stars !== null) {
    const label = sceneLabel(filled, {
      ...options,
      fill: parseColour(starTextColor(stars), 0),
      glow: null,
    });
    const width = Math.min(size.width, label.width + style.size * 1.2);
    const pill = new Graphics()
      .roundRect(0, 0, width, size.height, size.height / 2)
      .fill(parseColour(starColor(stars), 0xffffff));
    const x =
      style.align === 'left'
        ? 0
        : style.align === 'center'
          ? (size.width - width) / 2
          : size.width - width;
    pill.x = x;
    label.anchor.set(0.5);
    label.position.set(x + width / 2, size.height / 2);
    fitWidth(label, width - style.size * 0.6);
    display.addChild(pill, label);
    return still(display);
  }

  const label = sceneLabel(filled, options);
  const lineHeight = style.size * 1.25;
  const wraps = size.height >= lineHeight * 1.9;
  if (wraps) {
    label.style.wordWrap = true;
    label.style.wordWrapWidth = size.width;
    label.style.align = style.align;
    label.style.lineHeight = lineHeight;
  }
  placeText(label, style.align, 0, 0, size.width);
  label.anchor.y = 0.5;
  label.y = size.height / 2;
  if (!wraps) fitWidth(label, size.width);
  display.addChild(label);
  if (!element.enter.countUp) return still(display);
  return {
    display,
    update(progress) {
      const content = countUpText(filled, easeOut(progress));
      if (label.text !== content) {
        label.text = content;
        if (!wraps) fitWidth(label, size.width);
      }
    },
  };
}

function panelView(element: SceneElement, size: SceneRect, context: ElementContext): ElementView {
  const accent = element.style.colour === 'accent' ? context.accent : null;
  return still(drawPanel(new Graphics(), size.width, size.height, accent));
}

function avatarView(size: SceneRect, context: ElementContext): ElementView {
  const display = new Container();
  const diameter = Math.min(size.width, size.height);
  const ring = Math.max(3, diameter * 0.03);
  const centre = { x: size.width / 2, y: size.height / 2 };
  const inner = diameter / 2 - ring * 1.6;
  display.addChild(new Graphics().circle(centre.x, centre.y, diameter / 2).fill(context.accent));
  display.addChild(
    new Graphics().circle(centre.x, centre.y, diameter / 2 - ring).fill(SCENE_COLOURS.panel),
  );
  if (context.avatar) {
    const picture = new Sprite(context.avatar);
    const cover = (inner * 2) / Math.min(picture.texture.width, picture.texture.height);
    picture.anchor.set(0.5);
    picture.scale.set(cover);
    picture.position.set(centre.x, centre.y);
    const mask = new Graphics().circle(centre.x, centre.y, inner).fill(0xffffff);
    picture.mask = mask;
    display.addChild(picture, mask);
  } else {
    const name = context.data.player.name;
    display.addChild(new Graphics().circle(centre.x, centre.y, inner).fill(nameColour(name)));
    const initial = sceneLabel((Array.from(name)[0] ?? '?').toUpperCase(), {
      size: inner * 0.95,
      weight: 700,
      fill: 0xffffff,
      glow: null,
    });
    initial.anchor.set(0.5);
    initial.position.set(centre.x, centre.y);
    display.addChild(initial);
  }
  return still(display);
}

function countryView(element: SceneElement, size: SceneRect, context: ElementContext): ElementView {
  const display = new Container();
  const code = context.data.player.online?.countryCode ?? '';
  const height = size.height;
  const width = height * 1.5;
  const x =
    element.style.align === 'left'
      ? 0
      : element.style.align === 'center'
        ? (size.width - width) / 2
        : size.width - width;
  display.addChild(
    new Graphics()
      .roundRect(x, 0, width, height, height * 0.16)
      .fill(0x2f5fa8)
      .stroke({ width: 1.5, color: 0xffffff, alpha: 0.25, alignment: 1 }),
  );
  const label = sceneLabel(code, { ...labelOptions(element.style, context), glow: null });
  label.anchor.set(0.5);
  label.position.set(x + width / 2, height / 2);
  display.addChild(label);
  return still(display);
}

/** Rows and columns for `count` tiles in a box: as many rows as fit tiles of the font's size. */
export function gridShape(
  count: number,
  height: number,
  size: number,
): { rows: number; columns: number } {
  const rows = Math.max(1, Math.min(count, Math.round(height / (size * 2.4))));
  return { rows, columns: Math.ceil(count / rows) };
}

function statGridView(
  element: SceneElement,
  size: SceneRect,
  context: ElementContext,
): ElementView {
  const display = new Container();
  const values = statGridValues(element, context.data);
  const { style } = element;
  const gap = 14;
  const { rows, columns } = gridShape(values.length, size.height, style.size);
  const tileWidth = (size.width - gap * (columns - 1)) / columns;
  const tileHeight = (size.height - gap * (rows - 1)) / rows;
  const labelSize = Math.max(17, Math.round(style.size * 0.53));
  values.forEach(({ label, value }, index) => {
    const tile = new Container();
    tile.position.set(
      (index % columns) * (tileWidth + gap),
      Math.floor(index / columns) * (tileHeight + gap),
    );
    tile.addChild(drawTile(tileWidth, tileHeight));
    const valueText = sceneLabel(value, labelOptions(style, context));
    const labelText = sceneLabel(label, { size: labelSize, fill: SCENE_COLOURS.muted });
    const contentHeight = style.size * 1.2 + labelSize * 1.3;
    const top = (tileHeight - contentHeight) / 2;
    placeText(valueText, style.align, 18, top, tileWidth - 36);
    placeText(labelText, style.align, 18, top + style.size * 1.2, tileWidth - 36);
    fitWidth(valueText, tileWidth - 36);
    tile.addChild(valueText, labelText);
    display.addChild(tile);
  });
  return still(display);
}

function modBadgesView(
  element: SceneElement,
  size: SceneRect,
  context: ElementContext,
): ElementView {
  const acronyms = (sceneText(context.data, 'play.mods') ?? 'NM').split(' ');
  const badges = drawModBadges(acronyms, size.height, element.style.size);
  const width = badges.width;
  badges.x =
    element.style.align === 'left'
      ? 0
      : element.style.align === 'center'
        ? (size.width - width) / 2
        : size.width - width;
  const display = new Container();
  display.addChild(badges);
  return still(display);
}

function gradeView(element: SceneElement, size: SceneRect, context: ElementContext): ElementView {
  const display = new Container();
  const grade = context.data.play.grade;
  const colour = gradeColour(grade);
  const letter = sceneLabel(sceneText(context.data, 'play.grade') ?? grade, {
    size: Math.min(element.style.size, size.height * 1.05),
    weight: 900,
    fill: colour,
    font: element.style.font,
    italic: true,
    glow: colour,
  });
  letter.anchor.set(0.5);
  letter.position.set(size.width / 2, size.height / 2);
  fitWidth(letter, size.width * 1.1);
  const base = letter.scale.x;
  display.addChild(letter);
  return {
    display,
    ownMotion: true,
    update(progress) {
      display.alpha = clampUnit(progress * 2);
      letter.scale.set(base * (1.7 - 0.7 * backOut(progress)));
    },
  };
}

/** The judgements in order, with their names and colours. */
const JUDGEMENTS = [
  { name: '300', key: 'count300', colour: JUDGEMENT_COLOURS[300] },
  { name: '100', key: 'count100', colour: JUDGEMENT_COLOURS[100] },
  { name: '50', key: 'count50', colour: JUDGEMENT_COLOURS[50] },
  { name: 'Miss', key: 'countMiss', colour: JUDGEMENT_COLOURS.miss },
] as const;

function judgementsView(
  element: SceneElement,
  size: SceneRect,
  context: ElementContext,
): ElementView {
  const display = new Container();
  const { counts } = context.data.play;
  const total = JUDGEMENTS.reduce((sum, j) => sum + counts[j.key], 0);
  const barHeight = Math.min(18, size.height * 0.2);
  const bar = new Graphics();
  display.addChild(bar);
  const quarter = size.width / 4;
  const labelY = barHeight + Math.max(10, (size.height - barHeight - element.style.size * 1.2) / 2);
  JUDGEMENTS.forEach((judgement, index) => {
    const cell = new Container();
    const swatch = new Graphics().roundRect(0, 0, 14, 14, 4).fill(judgement.colour);
    const name = sceneLabel(judgement.name, { size: 22, fill: SCENE_COLOURS.muted });
    const value = sceneLabel(sceneText(context.data, `play.${judgement.key}`) ?? '0', {
      ...labelOptions(element.style, context),
      fill: SCENE_COLOURS.text,
    });
    swatch.y = element.style.size * 0.6 - 7;
    name.anchor.set(0, 0.5);
    name.position.set(24, element.style.size * 0.6);
    value.anchor.set(0, 0.5);
    value.position.set(24 + name.width + 10, element.style.size * 0.6);
    cell.addChild(swatch, name, value);
    const width = 24 + name.width + 10 + value.width;
    cell.position.set(
      index * quarter + (element.style.align === 'center' ? (quarter - width) / 2 : 0),
      labelY,
    );
    display.addChild(cell);
  });
  return {
    display,
    update(_progress, elapsed) {
      const fill = barFill(elapsed, 50);
      const gap = 3;
      const used = JUDGEMENTS.filter((j) => counts[j.key] > 0);
      const room = size.width - gap * Math.max(0, used.length - 1);
      bar
        .clear()
        .roundRect(0, 0, size.width, barHeight, barHeight / 2)
        .fill({ color: 0xffffff, alpha: 0.08 });
      let x = 0;
      for (const judgement of used) {
        const width = total > 0 ? (room * counts[judgement.key] * fill) / total : 0;
        if (width > 0.5)
          bar
            .roundRect(x, 0, width, barHeight, Math.min(barHeight / 2, width / 2))
            .fill(judgement.colour);
        x += width + gap * fill;
      }
    },
  };
}

function progressBarView(size: SceneRect, context: ElementContext): ElementView {
  const display = new Container();
  const fraction = clampUnit(context.data.play.failed?.fraction ?? 0);
  const height = size.height;
  const track = new Graphics()
    .roundRect(0, 0, size.width, height, height / 2)
    .fill({ color: 0xffffff, alpha: 0.1 });
  const fill = new Graphics();
  const marker = new Graphics().roundRect(-2, -8, 4, height + 16, 2).fill(0xffffff);
  display.addChild(track, fill, marker);
  return {
    display,
    update(_progress, elapsed) {
      const width = size.width * fraction * barFill(elapsed);
      fill.clear();
      if (width > 0.5)
        fill
          .roundRect(0, 0, width, height, Math.min(height / 2, width / 2))
          .fill(SCENE_COLOURS.failed);
      marker.x = width;
      marker.visible = width > 0.5;
    },
  };
}

function stampView(element: SceneElement, size: SceneRect): ElementView {
  return still(drawStamp(element.style.size, size));
}

/** The FAILED stamp: red letters in a red frame, turned slightly, centred in `size`. */
export function drawStamp(fontSize: number, size: { width: number; height: number }): Container {
  const stamp = new Container();
  const label = sceneLabel('FAILED', {
    size: fontSize,
    weight: 900,
    fill: SCENE_COLOURS.failed,
    letterSpacing: 0.12,
    font: 'display',
    glow: SCENE_COLOURS.failed,
  });
  label.anchor.set(0.5);
  const width = label.width + fontSize * 0.5;
  const height = fontSize * 1.25;
  const border = Math.max(4, fontSize / 15);
  const frame = new Graphics()
    .roundRect(-width / 2, -height / 2, width, height, fontSize * 0.17)
    .fill({ color: 0x140408, alpha: 0.45 })
    .stroke({ width: border, color: SCENE_COLOURS.failed, alignment: 0.5 });
  label.x = fontSize * 0.06;
  stamp.addChild(frame, label);
  stamp.rotation = (-7 * Math.PI) / 180;
  stamp.position.set(size.width / 2, size.height / 2);
  const fit = Math.min(1, (size.width * 0.98) / width, (size.height * 1.3) / height);
  stamp.scale.set(fit);
  const holder = new Container();
  holder.addChild(stamp);
  return holder;
}

/** The view of one element in a box of `size` (its arranged rectangle). */
export function createElementView(
  element: SceneElement,
  size: SceneRect,
  context: ElementContext,
): ElementView {
  switch (element.type) {
    case 'text':
      return textView(element, size, context);
    case 'panel':
      return panelView(element, size, context);
    case 'avatar':
      return avatarView(size, context);
    case 'country':
      return countryView(element, size, context);
    case 'statGrid':
      return statGridView(element, size, context);
    case 'modBadges':
      return modBadgesView(element, size, context);
    case 'grade':
      return gradeView(element, size, context);
    case 'judgementCounts':
      return judgementsView(element, size, context);
    case 'progressBar':
      return progressBarView(size, context);
    case 'stamp':
      return stampView(element, size);
    default:
      return createChartView(element, size, context);
  }
}
