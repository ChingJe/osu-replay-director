/**
 * What an export draws over the gameplay in transitions, with PixiJS in the frame's pixels: the
 * fast-forward badge (the speed, the skipped span and where in it the picture is, with a
 * progress bar) and the time skip card (the span skipped and its length), as the player's
 * preview shows them. Laid out for a 1920x1080 frame and scaled with the frame's height.
 */

import { Container, Graphics, Text } from 'pixi.js';
import { HUD_FONT_FAMILY } from '../render/hud/font.ts';
import { formatClock } from '../render/hud/info-format.ts';

/** The transitions' colours (design tokens `--color-transition-ff`, `--color-transition-card`). */
const FF_COLOUR = 0xc6a2ff;
const CARD_COLOUR = 0xefc659;
const PANEL_COLOUR = 0x0e1016;
const TEXT_COLOUR = 0xffffff;
const REFERENCE_HEIGHT = 1080;

/** A length: `12.5 s` under a minute, `1:05` from one. */
function lengthText(ms: number): string {
  return ms < 60_000 ? `${(Math.max(0, ms) / 1000).toFixed(1)} s` : formatClock(ms);
}

/** What the badge shows of a fast-forward: its speed, the beatmap time the picture is at and how far the skip is (0–1, when known). */
interface FastForward {
  speed: number;
  time: number;
  progress?: number;
}

/** What the card shows of a time skip: the span skipped and how far the card's transition is (0–1). */
interface Card {
  skippedFrom: number;
  skippedTo: number;
  progress: number;
}

function label(size: number, weight: '500' | '700', colour = TEXT_COLOUR): Text {
  const text = new Text({
    text: '',
    style: { fontFamily: HUD_FONT_FAMILY, fontSize: size, fontWeight: weight, fill: colour },
  });
  text.anchor.set(0.5);
  return text;
}

/** The fast-forward badge and bar. */
export class FastForwardBadge {
  readonly display = new Container();
  private readonly panel = new Graphics();
  private readonly text = label(30, '700');
  private readonly bar = new Graphics();

  constructor(frame: { width: number; height: number }) {
    this.display.addChild(this.panel, this.text, this.bar);
    this.display.scale.set(frame.height / REFERENCE_HEIGHT);
    this.display.x = frame.width / 2;
  }

  /**
   * Shows `frame` of a fast-forward; with the beatmap time `from` to `to` it skips, those too,
   * else the speed and the time the picture is at.
   */
  update(frame: FastForward, from?: number, to?: number): void {
    this.text.text =
      from === undefined || to === undefined
        ? `» ${frame.speed}×   ${formatClock(frame.time)}`
        : `» ${frame.speed}×   ${formatClock(from)} → ${formatClock(to)} · ${formatClock(frame.time)}`;
    this.text.position.set(0, 120);
    const width = this.text.width + 60;
    this.panel
      .clear()
      .roundRect(-width / 2, 92, width, 56, 28)
      .fill({ color: PANEL_COLOUR, alpha: 0.85 })
      .stroke({ color: FF_COLOUR, width: 3 });
    const barWidth = 760;
    this.bar
      .clear()
      .roundRect(-barWidth / 2, 196, barWidth, 10, 5)
      .fill({ color: TEXT_COLOUR, alpha: 0.15 })
      .roundRect(
        -barWidth / 2,
        196,
        barWidth * Math.min(1, Math.max(0, frame.progress ?? 0)),
        10,
        5,
      )
      .fill({ color: FF_COLOUR });
  }

  destroy(): void {
    this.display.destroy({ children: true });
  }
}

/** The time skip card: fades in and out over the first and last 15 % of the transition. */
export class SkipCard {
  readonly display = new Container();
  private readonly panel = new Graphics();
  private readonly span = label(84, '700');
  private readonly length = label(34, '500', 0xb8bcc8);

  constructor(frame: { width: number; height: number }) {
    this.display.addChild(this.panel, this.span, this.length);
    const scale = frame.height / REFERENCE_HEIGHT;
    this.display.scale.set(scale);
    this.display.position.set(frame.width / 2, frame.height / 2);
  }

  update(frame: Card): void {
    this.span.text = `${formatClock(frame.skippedFrom)} → ${formatClock(frame.skippedTo)}`;
    this.span.position.set(0, -26);
    this.length.text = `skipped ${lengthText(frame.skippedTo - frame.skippedFrom)}`;
    this.length.position.set(0, 52);
    const width = Math.max(this.span.width, this.length.width) + 140;
    this.panel
      .clear()
      .roundRect(-width / 2, -110, width, 220, 36)
      .fill({ color: PANEL_COLOUR, alpha: 0.9 })
      .stroke({ color: CARD_COLOUR, width: 3 });
    const fade = Math.min(1, frame.progress / 0.15, (1 - frame.progress) / 0.15);
    this.display.alpha = Math.max(0, fade);
  }

  destroy(): void {
    this.display.destroy({ children: true });
  }
}
