/**
 * The "Media offline" card drawn where a clip's file is missing, in the preview and the export
 * alike. Everything about it is a constant (colours, stripes, text, font, sizes), so that it looks
 * the same in every theme and on every computer: dark grey with diagonal stripes, "Media offline"
 * and "File not found" in the middle, and the file's name under them (cut in the middle when it
 * is long). It is made in the clip's box in reference pixels and shrinks to fit a small box.
 */

import { Container, Graphics, Text } from 'pixi.js';
import { HUD_FONT_FAMILY } from '../../render/hud/font.ts';
import { middleEllipsis, stripeSegments } from './offline-text.ts';

const BACKGROUND = 0x23262d;
const STRIPE = 0x30343d;
const BORDER = 0x5b616e;
const TITLE_COLOUR = 0xe8eaf0;
const NOTE_COLOUR = 0xaab0bd;
const NAME_COLOUR = 0xf2c25b;
/** A stripe's width, reference pixels. */
const STRIPE_WIDTH = 14;
const TITLE_SIZE = 44;
const NOTE_SIZE = 28;
const NAME_SIZE = 24;
/** The size the text is laid out for; a smaller box scales it down to fit. */
const TEXT_WIDTH = 560;
const TEXT_HEIGHT = 190;

export class OfflineCard {
  /** The card, with its origin at the box's top left corner, in reference pixels. */
  readonly display = new Container();
  private readonly shapes = new Graphics();
  private readonly text = new Container();
  private readonly title = label('Media offline', TITLE_SIZE, '700', TITLE_COLOUR);
  private readonly note = label('File not found', NOTE_SIZE, '500', NOTE_COLOUR);
  private readonly name = label('', NAME_SIZE, '500', NAME_COLOUR);
  private drawnFor = '';

  constructor() {
    this.title.position.set(0, -56);
    this.note.position.set(0, -6);
    this.name.position.set(0, 52);
    this.text.addChild(this.title, this.note, this.name);
    this.display.addChild(this.shapes, this.text);
  }

  /** Makes the card for a box of `width` × `height` reference pixels and the file called `fileName`. */
  update(width: number, height: number, fileName: string): void {
    const key = `${width}x${height}|${fileName}`;
    if (key === this.drawnFor) return;
    this.drawnFor = key;
    const shapes = this.shapes.clear().rect(0, 0, width, height).fill(BACKGROUND);
    for (const [from, to] of stripeSegments(width, height)) {
      shapes.moveTo(from[0], from[1]).lineTo(to[0], to[1]);
    }
    shapes.stroke({ color: STRIPE, width: STRIPE_WIDTH });
    shapes.rect(0, 0, width, height).stroke({ color: BORDER, width: 2, alignment: 1 });
    this.name.text = middleEllipsis(fileName);
    const fit = Math.min(1, width / TEXT_WIDTH, height / TEXT_HEIGHT);
    this.text.scale.set(fit);
    this.text.position.set(width / 2, height / 2);
  }

  destroy(): void {
    this.display.destroy({ children: true });
  }
}

function label(text: string, size: number, weight: '500' | '700', colour: number): Text {
  const item = new Text({
    text,
    style: { fontFamily: HUD_FONT_FAMILY, fontSize: size, fontWeight: weight, fill: colour },
  });
  item.anchor.set(0.5);
  return item;
}
