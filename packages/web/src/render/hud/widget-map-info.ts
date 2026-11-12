/**
 * The `mapInfo.broadcast` style: an information bar across the top of the frame, as a broadcast
 * shows it. On a band of the theme's plate, left of the middle the star rating so far (with a
 * star in its colour) and the BPM, then the player's global rank; right of the middle the play's
 * place on the beatmap's leaderboard, then the score, the accuracy and the grade. In the middle,
 * over the band, a square with the player's profile picture (their initial while there is none,
 * see `avatar-picture.ts`), framed by corner marks in the accent (option `corners`), and (option
 * `player`) the name under it.
 *
 * What is not known shows as `—`: the stars and the BPM without the pp calculator or timing
 * points, the ranks without the osu! API (or for Auto, or an unranked beatmap).
 */

import { Container, Graphics } from 'pixi.js';
import type { Text } from 'pixi.js';
import { formatAccuracy, gradeLetter } from '@ord/core';
import type { ComponentTheme, WidgetFrame } from '@ord/core';
import type { AssetMedia } from '../media/asset-media.ts';
import type { HudState } from '../types.ts';
import { AvatarPictures, AvatarSprite } from './avatar-picture.ts';
import { gradeColour } from '../grade-colors.ts';
import { starColor } from '../star-colors.ts';
import { colourNumber, formatStars, groupDigits } from './info-format.ts';
import {
  drawCorners,
  drawPlate,
  labelText,
  numberText,
  panelLook,
  placeholderTone,
} from './panel.ts';
import type { PanelLook } from './panel.ts';
import { setText } from './widget.ts';
import { initialOf } from './widget-player.ts';
import type { WidgetSize } from './widget.ts';
import { InfoWidget, starPoints } from './widget-info.ts';

export interface MapInfoOptions {
  readonly corners: boolean;
  readonly player: boolean;
}

/** The layout in pixels: the band, the items' labels and values, the picture in the middle. */
const BAR = {
  band: 66,
  labelY: 18,
  valueY: 46,
  value: 28,
  edge: 40,
  second: 190,
  middleGap: 70,
  picture: 88,
  pictureY: 6,
  nameSize: 22,
} as const;

/** A rank as the bar shows it: `#1,234`, or `—` when unknown. */
export function formatRank(rank: number | null | undefined): string {
  return rank == null ? '—' : `#${groupDigits(rank)}`;
}

/** An item of the bar: a small label above a value, aligned left or right at `x`. */
interface Item {
  readonly value: Text;
}

export class MapInfoBar extends InfoWidget {
  private readonly look: PanelLook;
  private readonly stars: Item;
  private readonly star = new Graphics();
  private readonly bpm: Item;
  private readonly global: Item;
  private readonly mapRank: Item;
  private readonly score: Item;
  private readonly accuracy: Item;
  private readonly grade: Text;
  private readonly picture = new Graphics();
  private readonly avatar = new AvatarSprite(BAR.picture, { radius: 2 });
  private readonly pictures: AvatarPictures;
  private readonly initial: Text;
  private readonly name: Text | null;

  constructor(
    theme: Readonly<ComponentTheme>,
    size: WidgetSize,
    options: MapInfoOptions,
    media: AssetMedia,
  ) {
    const look = panelLook(theme);
    super(look.colours);
    this.look = look;
    this.pictures = new AvatarPictures(media);
    const { width } = size;
    const middle = width / 2;
    this.root.addChild(drawPlate(new Graphics(), { x: 0, y: 0, width, height: BAR.band }, look));
    this.stars = this.item('Stars', BAR.edge, 0, 26);
    this.star.poly(starPoints(10)).fill(0xffffff);
    this.star.position.set(BAR.edge + 10, BAR.valueY);
    this.root.addChild(this.star);
    this.bpm = this.item('BPM', BAR.second, 0);
    this.global = this.item('Global', middle - BAR.middleGap, 1, 0, look.text2);
    this.mapRank = this.item('Map', middle + BAR.middleGap, 0, 0, look.text2);
    this.score = this.item('Score', width - BAR.second, 1);
    this.accuracy = this.item('Acc', width - BAR.edge, 1);
    this.grade = this.addText(numberText(look, { size: BAR.value, anchorX: 1, fill: 0xffffff }));
    this.grade.position.set(width - BAR.edge, BAR.valueY);

    const picture = new Container();
    picture.position.set(middle - BAR.picture / 2, BAR.pictureY);
    this.picture.roundRect(0, 0, BAR.picture, BAR.picture, 2).fill(0xffffff);
    const frame = new Graphics()
      .roundRect(0.5, 0.5, BAR.picture - 1, BAR.picture - 1, 2)
      .stroke({ color: look.border, alpha: look.borderAlpha });
    if (options.corners) {
      drawCorners(
        frame,
        { x: -7, y: -7, width: BAR.picture + 14, height: BAR.picture + 14 },
        16,
        2,
        look.accent,
      );
    }
    picture.addChild(this.picture, this.avatar.display, frame);
    this.root.addChild(picture);
    this.initial = this.addText(numberText(look, { size: 40, anchorX: 0.5 }), picture);
    this.initial.position.set(BAR.picture / 2, BAR.picture / 2);
    this.initial.alpha = 0.8;
    this.name = options.player
      ? this.addText(numberText(look, { size: BAR.nameSize, anchorX: 0.5, free: true }))
      : null;
    this.name?.position.set(middle, BAR.pictureY + BAR.picture + 14);
  }

  /** An item at `x`, aligned by its left (`anchorX` 0) or right (1) edge; `indent` before it. */
  private item(label: string, x: number, anchorX: 0 | 1, indent = 0, fill = this.look.text): Item {
    const look = this.look;
    this.addText(labelText(look, label, { size: 11, anchorX })).position.set(x, BAR.labelY);
    const value = this.addText(numberText(look, { size: BAR.value, anchorX, fill }));
    value.position.set(x + indent, BAR.valueY);
    return { value };
  }

  protected show(values: WidgetFrame, state: Readonly<HudState>, time: number): boolean {
    const sources = state.widgetSources ?? null;
    if (values.stars === null) {
      setText(this.stars.value, '—');
      this.star.tint = this.look.muted;
    } else {
      const stars = formatStars(values.stars);
      setText(this.stars.value, stars);
      this.star.tint = colourNumber(starColor(Number(stars)));
    }
    setText(this.bpm.value, values.bpm === null ? '—' : String(Math.round(values.bpm)));
    setText(this.global.value, formatRank(sources?.player?.globalRank));
    setText(this.mapRank.value, formatRank(values.leaderboard?.liveRank));
    setText(this.score.value, groupDigits(Math.max(0, state.score)));
    setText(this.grade, gradeLetter(values.grade));
    this.grade.tint = gradeColour(values.grade);
    setText(this.accuracy.value, `${formatAccuracy(state.accuracy, state.client)}%`);
    this.accuracy.value.x = this.grade.x - this.grade.width - 10;
    const name = sources?.playerName ?? '';
    this.picture.tint = placeholderTone(name);
    setText(this.initial, initialOf(name));
    const texture = this.pictures.textureOf(state, sources?.player?.userId ?? null, time);
    this.initial.visible = !this.avatar.show(texture);
    if (this.name !== null) setText(this.name, name);
    return true;
  }

  override destroy(): void {
    this.pictures.release();
    super.destroy();
  }
}
