/**
 * HUD: score, accuracy, the song progress pie, combo,
 * health bar with its marker, the skip button and the break / intro countdown. Laid out in skin
 * pixels (the screen is 768 of them high) and anchored to the edges of the
 * window, as in stable.
 */

import { Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import type { SkinIni } from '@ord/core';
import { frameDuration, frameIndex } from './animation.ts';
import { formatAccuracy, formatScore } from './font-layout.ts';
import type { Layout } from './layout.ts';
import type { SkinTextures } from './skin-textures.ts';
import { SpriteText } from './sprite-text.ts';
import { clamp01, easeOutQuad } from './timeline.ts';
import type { CountdownState, HiddenParts, HudState, SongProgressState } from './types.ts';

/**
 * Layout constants in skin pixels, after osu!lazer's legacy HUD components
 * (`LegacyScoreCounter`, `LegacyAccuracyCounter`, `LegacySongProgress` and
 * their placement in `LegacySkin`). The score has a horizontal margin only:
 * its top is the top of the window.
 */
const SCORE_SCALE = 0.96;
const ACCURACY_SCALE = 0.6 * SCORE_SCALE;
/**
 * Margins as lazer writes them (score: horizontal 10; accuracy: horizontal
 * 17, vertical 9). osu!framework applies a drawable's margin in its own
 * space, so it is scaled by the drawable's scale; the constants below are in
 * skin pixels after that scaling. Checked against stable footage at
 * 1920x1080 (XooMoon): score and accuracy digits and the pie centre within a
 * pixel or so.
 */
const SCORE_MARGIN = 10 * SCORE_SCALE;
const ACCURACY_MARGIN_X = 17 * ACCURACY_SCALE;
const ACCURACY_MARGIN_Y = 9 * ACCURACY_SCALE;
/**
 * The pie: its right edge is this far left of the accuracy's width from the
 * right edge (in the parent's space, so not scaled; lazer's `LegacySkin`).
 */
const PIE_GAP = 18;
const PIE_DIAMETER = 33;
const PIE_BORDER = 2;
/** Diameter of the progress inside the border, relative to the pie's. */
const PIE_FILL = 0.92;
const PIE_DOT = 4;
export const PIE_INTRO_COLOUR = { color: 0xc7ff2f, alpha: 153 / 255 } as const;
export const PIE_PLAY_COLOUR = { color: 0xffffff, alpha: 153 / 255 } as const;
/** The pie is drawn this many times larger and scaled down, so its arcs stay smooth. */
const PIE_DETAIL = 8;
/** Progress steps the pie is redrawn at (a full turn). */
const PIE_STEPS = 2000;
/** The accuracy text the pie is placed by (lazer places it once, by the starting 100.00%). */
const PIE_REFERENCE_ACCURACY = 1;
const COMBO_MARGIN = 10;
const COMBO_SCALE = 1.28;
/** Position of `scorebar-colour` relative to `scorebar-bg`: old layout, and new (with `scorebar-marker`). */
const FILL_OFFSET_OLD = { x: 3 * 1.6, y: 10 * 1.6 };
const FILL_OFFSET_NEW = { x: 7.5 * 1.6, y: 7.8 * 1.6 };
/** Health below which `scorebar-ki` becomes `scorebar-kidanger`, and then `scorebar-kidanger2`. */
const KI_DANGER_HEALTH = 0.5;
const KI_DANGER2_HEALTH = 0.25;

/** A skin fill no wider or no taller than this (skin pixels) is a blank placeholder. */
const BLANK_FILL_SIZE = 2;

/**
 * Whether the skin shows no health: it has no `scorebar-colour`, or that
 * image is a blank placeholder (skins hide the bar with a 1x1 image). The
 * built-in bar is drawn then. Decided on the first frame of the fill.
 */
function isBlankFill(frames: readonly Readonly<{ width: number; height: number }>[]): boolean {
  const first = frames[0];
  return !first || first.width <= BLANK_FILL_SIZE || first.height <= BLANK_FILL_SIZE;
}

/** Built-in health bar: position and size in skin pixels, and its colours. */
const BUILT_IN_BAR = { x: 10, y: 10, width: 300, height: 8, padding: 2 };
const BUILT_IN_BACKING_ALPHA = 0.55;
const BUILT_IN_COLOURS = { normal: 0xffffff, danger: 0xffc83c, danger2: 0xff4444 } as const;

/** Colour of the built-in bar: it changes below a half and below a quarter. */
function builtInBarColour(health: number): number {
  if (health < KI_DANGER2_HEALTH) return BUILT_IN_COLOURS.danger2;
  if (health < KI_DANGER_HEALTH) return BUILT_IN_COLOURS.danger;
  return BUILT_IN_COLOURS.normal;
}

/** Which of the three `scorebar-ki` images shows at a health of 0-1. */
function kiElementFor(health: number): 'scorebar-ki' | 'scorebar-kidanger' | 'scorebar-kidanger2' {
  if (health < KI_DANGER2_HEALTH) return 'scorebar-kidanger2';
  if (health < KI_DANGER_HEALTH) return 'scorebar-kidanger';
  return 'scorebar-ki';
}

/**
 * The filled part of the pie, as clockwise angles in radians from 12 o'clock:
 * in the play it grows clockwise from the top; in the intro the part left
 * (`1 - progress`) is drawn mirrored, so it empties clockwise from the top
 * (stable's counter-clockwise intro pie). Null when nothing is filled.
 */
export function pieSector(
  progress: number,
  intro: boolean,
): { readonly start: number; readonly end: number } | null {
  const p = clamp01(progress);
  const turn = 2 * Math.PI;
  if (intro) return p >= 1 ? null : { start: p * turn, end: turn };
  return p <= 0 ? null : { start: 0, end: p * turn };
}

/** Combo counter feedback when the combo grows: a fading enlarged copy and a small bump. */
const COMBO_POP_DURATION = 300;
const COMBO_POP_SCALE = 1.56;
const COMBO_POP_ALPHA = 0.6;
const COMBO_BUMP_DURATION = 100;
const COMBO_BUMP_SCALE = 1.1;
/** A combo change only pops when time moved forward by at most this much since the last frame (not after a seek). */
const COMBO_POP_MAX_STEP = 250;

/**
 * The break / intro countdown: built in (no skin element), white and
 * translucent, in the middle of the window. Sizes in skin pixels, so it grows
 * with the window like the rest of the HUD.
 */
const COUNTDOWN = {
  fontSize: 84,
  /** Full length and thickness of the bar, and its distance below the centre. */
  barWidth: 260,
  barHeight: 6,
  barY: 46,
  alpha: 0.8,
} as const;

export class Hud {
  readonly container = new Container();
  /** The health bar: the skin's background, fill and marker, or the built-in bar. */
  private readonly health = new Container();
  /** What the "hide UI" toggle hides right now; null for nothing. */
  private hidden: Readonly<HiddenParts> | null = null;
  private readonly score: SpriteText;
  private readonly accuracy: SpriteText;
  /** The accuracy's text the pie is placed by; never drawn. */
  private readonly accuracyReference: SpriteText;
  /** The pie's border and centre dot, in front of the health bar (as in stable). */
  private readonly pie = new Container();
  /** The pie's progress fill, behind the health bar (as in stable); placed like `pie`. */
  private readonly pieFill = new Graphics();
  /** Progress step and phase the pie fill was drawn for. */
  private shownPie = Number.NaN;
  private readonly combo: SpriteText;
  private readonly comboPop: SpriteText;
  private readonly fill: Sprite;
  /** Croppable copies of the `scorebar-colour` frames with their full widths. */
  private readonly fillFrames: Texture[] = [];
  private readonly fillWidths: number[] = [];
  private readonly fillFrameDuration: number;
  private readonly fillOffset: { readonly x: number; readonly y: number };
  /**
   * The marker at the end of the fill: `scorebar-marker` for the new layout,
   * otherwise `scorebar-ki` and its danger versions. Null when the skin has neither.
   */
  private readonly marker: Sprite | null;
  private readonly newStyle: boolean;
  private readonly textures: SkinTextures;
  /**
   * The built-in bar, used instead of the skin's fill and marker when the
   * skin shows no health ({@link isBlankFill}); null otherwise.
   */
  private readonly builtIn: { readonly backing: Sprite; readonly bar: Sprite } | null;
  private readonly skip: Sprite;
  private readonly skipFrames: readonly Texture[];
  private readonly skipFrameDuration: number;
  private readonly countdown = new Container();
  private readonly countdownText: Text;
  private readonly countdownBar = new Graphics();
  private shownCountdown = -1;

  private shownScore = -1;
  private shownAccuracy = -1;
  private shownCombo = -1;
  private shownHealth = -1;
  /** Beatmap time of the last combo increase, for the pop animation. */
  private comboGrewAt = Number.NEGATIVE_INFINITY;
  private lastTime = Number.NaN;
  /** Size of the viewport in skin pixels. */
  private widthSkin = 1024;
  private heightSkin = 768;
  private builtInWidth = BUILT_IN_BAR.width;

  constructor(textures: SkinTextures, ini: SkinIni) {
    const root = this.container;
    const health = this.health;

    const background = new Sprite(textures.image('scorebar-bg') ?? Texture.EMPTY);
    health.addChild(background);

    for (const frame of textures.animation('scorebar-colour')) {
      this.fillFrames.push(
        new Texture({ source: frame.source, frame: frame.frame.clone(), dynamic: true }),
      );
      this.fillWidths.push(frame.frame.width);
    }
    this.fillFrameDuration = frameDuration(this.fillFrames.length, ini.general.animationFramerate);
    this.fill = new Sprite(this.fillFrames[0] ?? Texture.EMPTY);
    this.textures = textures;
    const markerTexture = textures.image('scorebar-marker');
    this.newStyle = markerTexture !== null;
    const offset = this.newStyle ? FILL_OFFSET_NEW : FILL_OFFSET_OLD;
    this.fillOffset = offset;
    this.fill.position.set(offset.x, offset.y);
    health.addChild(this.fill);

    const builtIn = isBlankFill(
      this.fillFrames.map((frame, index) => ({
        width: this.fillWidths[index]!,
        height: frame.height,
      })),
    );
    if (builtIn) {
      this.fill.visible = false;
      const backing = new Sprite(Texture.WHITE);
      backing.tint = 0x000000;
      backing.alpha = BUILT_IN_BACKING_ALPHA;
      const bar = new Sprite(Texture.WHITE);
      health.addChild(backing, bar);
      this.builtIn = { backing, bar };
    } else {
      this.builtIn = null;
    }

    const kiTexture = builtIn ? null : (markerTexture ?? textures.image('scorebar-ki'));
    if (kiTexture) {
      this.marker = new Sprite(kiTexture);
      this.marker.anchor.set(0.5);
      if (this.newStyle) this.marker.blendMode = 'add';
      health.addChild(this.marker);
    } else {
      this.marker = null;
    }

    const scoreFont = textures.font('score');
    this.score = new SpriteText({
      glyphs: scoreFont,
      overlap: ini.fonts.scoreOverlap,
      originX: 1,
      originY: 0,
      fixedWidthDigits: true,
    });
    this.score.container.scale.set(SCORE_SCALE);
    this.accuracy = new SpriteText({
      glyphs: scoreFont,
      overlap: ini.fonts.scoreOverlap,
      originX: 1,
      originY: 0,
      fixedWidthDigits: true,
    });
    this.accuracy.container.scale.set(ACCURACY_SCALE);
    this.accuracyReference = new SpriteText({
      glyphs: scoreFont,
      overlap: ini.fonts.scoreOverlap,
      originX: 1,
      originY: 0,
      fixedWidthDigits: true,
    });
    this.accuracyReference.setText(formatAccuracy(PIE_REFERENCE_ACCURACY));

    // Built in, after lazer's `LegacySongProgress`: the fill, a white border, a white dot.
    const d = PIE_DETAIL;
    const frame = new Graphics()
      .circle(0, 0, (PIE_DIAMETER / 2 - PIE_BORDER / 2) * d)
      .stroke({ width: PIE_BORDER * d, color: 0xffffff })
      .circle(0, 0, (PIE_DOT / 2) * d)
      .fill(0xffffff);
    this.pie.addChild(frame);
    this.pie.scale.set(1 / d);
    this.pieFill.scale.set(1 / d);

    const comboOptions = {
      glyphs: textures.font('combo'),
      overlap: ini.fonts.comboOverlap,
      originX: 0,
      originY: 1,
    };
    this.comboPop = new SpriteText(comboOptions);
    this.combo = new SpriteText(comboOptions);
    // As in stable, the health bar is in front of the score, the accuracy and
    // the pie's fill, so that a skin's full-window `scorebar-bg` can frame
    // them; the pie's border and dot are in front of the health bar (stable
    // footage with XooMoon: the dot shows over an opaque part of
    // `scorebar-bg`, the fill only where that is translucent).
    root.addChild(
      this.score.container,
      this.accuracy.container,
      this.pieFill,
      health,
      this.pie,
      this.comboPop.container,
      this.combo.container,
    );

    this.skipFrames = textures.animation('play-skip');
    this.skipFrameDuration = frameDuration(this.skipFrames.length, ini.general.animationFramerate);
    this.skip = new Sprite(this.skipFrames[0] ?? Texture.EMPTY);
    this.skip.anchor.set(1, 1);
    this.skip.visible = false;
    root.addChild(this.skip);

    this.countdownText = new Text({
      text: '',
      style: {
        fontFamily: 'system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
        fontSize: COUNTDOWN.fontSize,
        fontWeight: '600',
        fill: 0xffffff,
      },
    });
    this.countdownText.anchor.set(0.5);
    // Drawn at full length around x = 0, so scaling x shortens it from both ends.
    this.countdownBar
      .rect(-COUNTDOWN.barWidth / 2, 0, COUNTDOWN.barWidth, COUNTDOWN.barHeight)
      .fill(0xffffff);
    this.countdownBar.position.set(0, COUNTDOWN.barY);
    this.countdown.addChild(this.countdownText, this.countdownBar);
    this.countdown.visible = false;
    root.addChild(this.countdown);
  }

  /**
   * Places the HUD in the output frame. `resolution` is the device pixels
   * per frame pixel at which the frame is shown.
   */
  layout(layout: Layout, resolution = 1): void {
    this.container.scale.set(layout.skinScale);
    this.widthSkin = layout.width / layout.skinScale;
    this.heightSkin = layout.height / layout.skinScale;
    const right = this.widthSkin;
    this.score.container.position.set(right - SCORE_MARGIN, 0);
    this.combo.container.position.set(COMBO_MARGIN, this.heightSkin - COMBO_MARGIN);
    this.comboPop.container.position.copyFrom(this.combo.container.position);
    this.skip.position.set(right, this.heightSkin);
    this.countdown.position.set(this.widthSkin / 2, this.heightSkin / 2);
    // The text is rasterised: keep it sharp at whatever size the HUD is scaled to.
    this.countdownText.resolution = Math.max(1, layout.skinScale * resolution);
    if (this.builtIn) {
      // Never more than a third of a narrow frame, so it stays clear of the score.
      const { x, y, height, padding } = BUILT_IN_BAR;
      this.builtInWidth = Math.min(BUILT_IN_BAR.width, this.widthSkin / 3);
      this.builtIn.backing.position.set(x - padding, y - padding);
      this.builtIn.backing.width = this.builtInWidth + 2 * padding;
      this.builtIn.backing.height = height + 2 * padding;
      this.builtIn.bar.position.set(x, y);
      this.builtIn.bar.height = height;
      this.shownHealth = -1;
    }
    this.placeAccuracy();
  }

  /**
   * The accuracy sits below the score, whose height depends on the font; the
   * pie left of it, vertically centred on it (lazer's `LegacySkin`). The pie
   * goes by the accuracy's starting text, so it stays put as the text changes.
   */
  private placeAccuracy(): void {
    const top = this.score.height * SCORE_SCALE + ACCURACY_MARGIN_Y;
    this.accuracy.container.position.set(this.widthSkin - ACCURACY_MARGIN_X, top);
    const reference = this.accuracyReference;
    this.pie.position.set(
      this.widthSkin - reference.width * ACCURACY_SCALE - PIE_GAP - PIE_DIAMETER / 2,
      top + (reference.height * ACCURACY_SCALE) / 2,
    );
    this.pieFill.position.copyFrom(this.pie.position);
  }

  private updatePie(state: SongProgressState | null): void {
    this.pie.visible = state !== null;
    this.pieFill.visible = state !== null;
    if (state === null) return;
    const step = Math.round(clamp01(state.progress) * PIE_STEPS);
    const key = state.intro ? -1 - step : step;
    if (key === this.shownPie) return;
    this.shownPie = key;
    const fill = this.pieFill.clear();
    const sector = pieSector(step / PIE_STEPS, state.intro);
    if (!sector) return;
    const radius = ((PIE_DIAMETER * PIE_FILL) / 2) * PIE_DETAIL;
    const top = -Math.PI / 2;
    fill
      .moveTo(0, 0)
      .arc(0, 0, radius, top + sector.start, top + sector.end)
      .closePath()
      .fill(state.intro ? PIE_INTRO_COLOUR : PIE_PLAY_COLOUR);
  }

  /**
   * Hides parts of the HUD from the next `update` on; null shows everything.
   * A hidden skip button cannot be clicked either.
   */
  setHidden(hidden: Readonly<HiddenParts> | null): void {
    this.hidden = hidden;
  }

  update(
    time: number,
    hud: HudState,
    showSkip: boolean,
    countdown: CountdownState | null = null,
    songProgress: SongProgressState | null = null,
  ): void {
    const hidden = this.hidden;
    this.score.container.visible = hidden?.score !== true;
    this.accuracy.container.visible = hidden?.score !== true;
    this.updatePie(hidden?.score ? null : songProgress);
    this.health.visible = hidden?.health !== true;
    if (hidden?.skip) showSkip = false;
    if (hidden?.countdown) countdown = null;

    const score = Math.max(0, Math.round(hud.score));
    if (score !== this.shownScore) {
      this.shownScore = score;
      this.score.setText(formatScore(score));
      this.placeAccuracy();
    }

    const accuracy = Math.round(clamp01(hud.accuracy) * 10000);
    if (accuracy !== this.shownAccuracy) {
      this.shownAccuracy = accuracy;
      this.accuracy.setText(formatAccuracy(hud.accuracy));
    }

    const combo = Math.max(0, Math.round(hud.combo));
    if (combo !== this.shownCombo) {
      // Only a combo growing during continuous playback pops, not one changed by a seek.
      const step = time - this.lastTime;
      const continuous = step >= 0 && step <= COMBO_POP_MAX_STEP;
      this.comboGrewAt = continuous && combo > this.shownCombo ? time : Number.NEGATIVE_INFINITY;
      this.shownCombo = combo;
      const text = `${combo}x`;
      this.combo.setText(text);
      this.comboPop.setText(text);
    }
    if (time < this.comboGrewAt) this.comboGrewAt = Number.NEGATIVE_INFINITY;
    this.lastTime = time;
    const sinceGrowth = time - this.comboGrewAt;
    const pop = this.comboPop.container;
    pop.visible = sinceGrowth < COMBO_POP_DURATION;
    if (pop.visible) {
      const p = sinceGrowth / COMBO_POP_DURATION;
      pop.alpha = COMBO_POP_ALPHA * (1 - p);
      pop.scale.set(COMBO_SCALE * (COMBO_POP_SCALE - (COMBO_POP_SCALE - 1) * easeOutQuad(p)));
    }
    const bump =
      sinceGrowth < COMBO_BUMP_DURATION
        ? 1 + (COMBO_BUMP_SCALE - 1) * (1 - Math.abs(1 - (2 * sinceGrowth) / COMBO_BUMP_DURATION))
        : 1;
    this.combo.container.scale.set(COMBO_SCALE * bump);
    this.combo.container.visible = hidden?.combo !== true;
    if (hidden?.combo) pop.visible = false;

    this.updateFill(time, clamp01(hud.health));

    this.skip.visible = showSkip && this.skipFrames.length > 0;
    if (this.skip.visible && this.skipFrames.length > 1) {
      this.skip.texture =
        this.skipFrames[frameIndex(time, this.skipFrames.length, this.skipFrameDuration, true)]!;
    }

    this.countdown.visible = countdown !== null && countdown.alpha > 0;
    if (countdown !== null && this.countdown.visible) {
      this.countdown.alpha = COUNTDOWN.alpha * clamp01(countdown.alpha);
      if (countdown.remainingSeconds !== this.shownCountdown) {
        this.shownCountdown = countdown.remainingSeconds;
        this.countdownText.text = String(countdown.remainingSeconds);
      }
      this.countdownBar.scale.x = clamp01(countdown.progress);
    }
  }

  private updateFill(time: number, health: number): void {
    if (this.builtIn) {
      if (health === this.shownHealth) return;
      this.shownHealth = health;
      const bar = this.builtIn.bar;
      bar.visible = health > 0;
      bar.width = this.builtInWidth * health;
      bar.tint = builtInBarColour(health);
      return;
    }
    const count = this.fillFrames.length;
    const index =
      count === 0 ? 0 : frameIndex(Math.max(0, time), count, this.fillFrameDuration, true);
    this.updateMarker(health, this.fillWidths[index] ?? 0, this.fillFrames[index]?.height ?? 0);
    if (count === 0) return;
    if (health !== this.shownHealth) {
      this.shownHealth = health;
      // Crop every frame so that switching frames needs no further work.
      for (let i = 0; i < count; i++) {
        const texture = this.fillFrames[i]!;
        texture.frame.width = this.fillWidths[i]! * health;
        texture.update();
      }
    }
    this.fill.visible = health > 0;
    this.fill.texture = this.fillFrames[index]!;
  }

  /** Forgets what happened in an earlier attempt (the combo pop in flight). */
  reset(): void {
    this.comboGrewAt = Number.NEGATIVE_INFINITY;
    this.lastTime = Number.NaN;
    this.shownCombo = -1;
  }

  /**
   * The marker sits at the end of the fill: centred on its top edge in the old
   * layout, on its vertical centre in the new one (as in stable).
   */
  private updateMarker(health: number, fillWidth: number, fillHeight: number): void {
    const marker = this.marker;
    if (!marker) return;
    marker.position.set(
      this.fillOffset.x + fillWidth * health,
      this.fillOffset.y + (this.newStyle ? fillHeight / 2 : 0),
    );
    if (!this.newStyle) {
      // A missing danger image keeps the plain marker.
      marker.texture =
        this.textures.image(kiElementFor(health)) ??
        this.textures.image('scorebar-ki') ??
        Texture.EMPTY;
    }
  }

  /**
   * Whether a point in screen (canvas CSS) pixels lies on the skip button.
   * False while the button is hidden.
   */
  isOverSkip(x: number, y: number): boolean {
    const skip = this.skip;
    if (!skip.visible) return false;
    const scale = this.container.scale.x;
    const right = skip.x * scale;
    const bottom = skip.y * scale;
    return (
      x <= right &&
      y <= bottom &&
      x >= right - skip.width * scale &&
      y >= bottom - skip.height * scale
    );
  }

  destroy(): void {
    this.container.destroy({ children: true });
    this.accuracyReference.container.destroy({ children: true });
    // The cropped copies share their sources with the skin textures: destroy the wrappers only.
    for (const texture of this.fillFrames) texture.destroy(false);
    this.fillFrames.length = 0;
  }
}
