/**
 * The player info: a round badge with the player's profile picture (with the osu! API; their
 * initial while there is none, see `avatar-picture.ts`), the player's name, and below it their
 * country (as its code: osu!'s flags are not ours to use), global rank and the play's mods.
 * Without the osu! API only the initial, the name and the mods show.
 */

import { Container, Graphics } from 'pixi.js';
import type { Text } from 'pixi.js';
import type { WidgetFrame } from '@ord/core';
import type { AssetMedia } from '../media/asset-media.ts';
import type { HudState } from '../types.ts';
import { AvatarPictures, AvatarSprite } from './avatar-picture.ts';
import { groupDigits } from './info-format.ts';
import { MUTED_TEXT_COLOUR, setText, widgetText } from './widget.ts';
import type { WidgetColours, WidgetSize } from './widget.ts';
import { InfoWidget } from './widget-info.ts';

const AVATAR = { size: 64, ring: 3 } as const;
/** Where the name and the line below it start, and their heights. */
const TEXT_X = AVATAR.size + 12;
const NAME_Y = 24;
const DETAILS_Y = 54;
/** A tag on the second line (the country code, a mod): its size and the gap after it. */
const TAG = { width: 30, height: 18, radius: 4, gap: 6 } as const;
/** Mod tags shown at most; more would run past the widget. */
const MAX_MODS = 6;
const AVATAR_TEXT_COLOUR = 0x0b1220;
const MOD_TAG = { fill: 0x3a2a4a, border: 0x8a5cc8, text: 0xe7d6ff } as const;
const COUNTRY_TAG = { fill: 0x1e2430, border: 0xcfd4de, text: 0xffffff } as const;

/** The letter on the badge: the name's first character, upper case; `?` without a name. */
export function initialOf(name: string): string {
  const first = [...name.trim()][0];
  return first === undefined ? '?' : first.toUpperCase();
}

/**
 * The mods the widget names: the play's, without Classic on a stable play (every stable replay
 * carries it; it says nothing about the play).
 */
export function shownMods(acronyms: readonly string[], stable: boolean): string[] {
  return acronyms.filter((acronym) => !(stable && acronym === 'CL'));
}

interface TagView {
  readonly box: Container;
  readonly text: Text;
}

export class PlayerInfoWidget extends InfoWidget {
  private readonly picture: AvatarSprite;
  private readonly pictures: AvatarPictures;
  private readonly initial: Text;
  private readonly name: Text;
  private readonly country: TagView;
  private readonly rank: Text;
  private readonly mods: readonly TagView[];

  constructor(size: WidgetSize, colours: WidgetColours, media: AssetMedia) {
    super(colours);
    const radius = AVATAR.size / 2;
    const centreY = size.height / 2;
    this.pictures = new AvatarPictures(media);
    this.picture = new AvatarSprite(AVATAR.size, 'circle');
    this.picture.display.position.set(0, centreY - radius);
    // The badge, the picture over it, and the ring around both.
    this.root.addChild(
      new Graphics().circle(radius, centreY, radius).fill(colours.accent),
      this.picture.display,
      new Graphics()
        .circle(radius, centreY, radius - AVATAR.ring / 2)
        .stroke({ color: 0xffffff, alpha: 0.85, width: AVATAR.ring }),
    );
    this.initial = this.addText(
      widgetText({
        size: 24,
        weight: '800',
        fill: AVATAR_TEXT_COLOUR,
        shadow: false,
        anchorX: 0.5,
        anchorY: 0.5,
      }),
    );
    this.initial.position.set(radius, centreY);
    this.name = this.addText(widgetText({ size: 24, weight: '700', anchorX: 0, anchorY: 0.5 }));
    this.name.position.set(TEXT_X, NAME_Y);
    this.country = this.tag(COUNTRY_TAG);
    this.rank = this.addText(
      widgetText({ size: 15, weight: '500', fill: MUTED_TEXT_COLOUR, anchorX: 0, anchorY: 0.5 }),
    );
    this.rank.y = DETAILS_Y;
    this.mods = Array.from({ length: MAX_MODS }, () => this.tag(MOD_TAG));
  }

  private tag(style: { fill: number; border: number; text: number }): TagView {
    const box = new Container();
    box.addChild(
      new Graphics()
        .roundRect(0.5, 0.5, TAG.width - 1, TAG.height - 1, TAG.radius)
        .fill(style.fill)
        .stroke({ color: style.border, width: 1 }),
    );
    box.y = DETAILS_Y - TAG.height / 2;
    this.root.addChild(box);
    const text = this.addText(
      widgetText({
        size: 11,
        weight: '700',
        fill: style.text,
        letterSpacing: 11 * 0.04,
        shadow: false,
        anchorX: 0.5,
        anchorY: 0.5,
      }),
      box,
    );
    text.position.set(TAG.width / 2, TAG.height / 2);
    return { box, text };
  }

  protected show(_values: WidgetFrame, state: Readonly<HudState>, time: number): boolean {
    const sources = state.widgetSources ?? null;
    if (sources === null) return false;
    const player = sources.player;
    const name = player?.username ?? sources.playerName;
    setText(this.initial, initialOf(name));
    const texture = this.pictures.textureOf(state, player?.userId ?? null, time);
    this.initial.visible = !this.picture.show(texture);
    setText(this.name, name);
    // The second line, left to right: country, mods, rank.
    let x = TEXT_X;
    const place = (view: TagView, text: string | null) => {
      view.box.visible = text !== null;
      if (text === null) return;
      setText(view.text, text);
      view.box.x = x;
      x += TAG.width + TAG.gap;
    };
    place(this.country, player?.countryCode ?? null);
    const mods = shownMods(
      sources.mods.map((mod) => mod.acronym),
      sources.client === 'stable',
    );
    this.mods.forEach((view, index) => {
      place(view, mods[index] ?? null);
    });
    const rank = player?.globalRank ?? null;
    this.rank.visible = rank !== null;
    if (rank !== null) {
      setText(this.rank, `#${groupDigits(rank)}`);
      this.rank.x = x;
    }
    return true;
  }

  override destroy(): void {
    this.pictures.release();
    super.destroy();
  }
}
