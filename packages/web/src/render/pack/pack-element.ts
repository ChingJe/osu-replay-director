/**
 * The HUD element of every style pack: it draws a validated pack (see `PackRenderer`) in the
 * HUD. Each frame it reads the values the pack uses from the HUD state and gives them to the
 * renderer with the time; the frame is a function of the time and the state alone, so a seek, the
 * preview and an export draw the same.
 *
 * A pack that scales (`box.resize` is `scale`) is drawn in its natural box and the HUD scales
 * the element to its rectangle; one that fills is evaluated in the rectangle's own size
 * (`box.width` and `box.height` follow it, kept at least the pack's minimum).
 */

import type { Texture } from 'pixi.js';
import {
  boardQueryFromOptions,
  leaderboardQueryFromOptions,
  referenceScale,
  shownPictureReads,
  writesSpeedBeside,
} from '@ord/core';
import type {
  AvatarRef,
  BoardQuery,
  BoardRows,
  ComponentTheme,
  FrameNode,
  HitWindows,
  ImageRef,
  LayoutRect,
  OptionValues,
  PlayerOverrides,
  ScopeSide,
  SideName,
  Value,
} from '@ord/core';
import type { AssetMedia, Picture } from '../media/asset-media.ts';
import { windowModIcons } from '../media/mod-icon-store.ts';
import type { ModIconStore } from '../media/mod-icon-store.ts';
import { pictureKey } from '../media/pictures.ts';
import { flagKey } from '../media/flag-files.ts';
import { withoutUnreadableFlags } from '../media/held-flags.ts';
import { ShownValues } from '../shown-values.ts';
import type { HudSide, HudState } from '../types.ts';
import { elementTime } from '../hud/custom-picture.ts';
import type { FrameLayout, HudElement } from '../hud/element.ts';
import { liveTextValues } from '../hud/live-text.ts';
import { drawnRowsOf, registerDrawnRows, registerRowSites, rowSitesOf } from './board-row-sites.ts';
import { framedSitesOf, registerFramedSites } from './framed-sites.ts';
import { fillTemplates, liveTemplates } from './pack-params.ts';
import type { LiveTemplate } from './pack-params.ts';
import { PackRenderer } from './pack-renderer.ts';
import type { PackSource } from './pack-resources.ts';
import { readPackValues } from './pack-values.ts';
import type { PackFailure } from './undrawn.ts';
import type { DrawablePicture } from './pack-view.ts';

export interface PackElementInit {
  readonly pack: Readonly<PackSource>;
  /** The element's option values, every one given. */
  readonly options: OptionValues;
  readonly theme: Readonly<ComponentTheme>;
  readonly hitWindows: Readonly<HitWindows>;
  readonly media: AssetMedia;
  /** The beatmap's background as loaded; null without one. Read as it is drawn. */
  readonly background: () => Texture | null;
  /** The player values the element shows in place of the data's (its clip's own); absent: the data's. */
  readonly player?: Readonly<PlayerOverrides> | undefined;
  /** The rows the element changed (a leaderboard); the board it draws has them. */
  readonly rows?: Readonly<BoardRows> | undefined;
  /** The key of the clip's look: the frames of its framed pictures are listed under it. */
  readonly siteKey?: string | undefined;
  /** The skin whose icons the element draws its mods with; absent: text badges. */
  readonly skinId?: string | undefined;
  /** Where the icons come from (the window's by default). */
  readonly modIcons?: ModIconStore | undefined;
}

/** The values of a pack that list mods: the ones a skin's icons are for. */
const MOD_VALUES: readonly string[] = [
  'play.modList',
  'play.modBadges',
  'play.hasModIcons',
  'leaderboard.rowMods',
  'online.topPlays.mods',
];

/** The key the window's media keeps the picture of the reference `source`:`id` under. */
function mediaKey(source: ImageRef['source'], id: string): string {
  if (source === 'flag') return flagKey(id);
  return source === 'avatar' || source === 'picture' ? pictureKey(id) : id;
}

/** The lines of the wrapping texts under `nodes`, placed by the groups' offsets and scales. */
function collectLines(
  nodes: readonly FrameNode[],
  left: number,
  top: number,
  scaleX: number,
  scaleY: number,
  into: LayoutRect[],
): void {
  for (const node of nodes) {
    // A node's scale keeps its origin fixed.
    const [moveX, moveY] = node.translate ?? [0, 0];
    const x = left + (node.x + moveX + node.originX * (1 - node.scaleX)) * scaleX;
    const y = top + (node.y + moveY + node.originY * (1 - node.scaleY)) * scaleY;
    const sx = scaleX * node.scaleX;
    const sy = scaleY * node.scaleY;
    if (node.type === 'group') collectLines(node.children, x, y, sx, sy, into);
    else if (node.type === 'text') {
      for (const line of node.lines) {
        into.push({
          x: x + line.x * sx,
          y: y + line.y * sy,
          width: line.width * sx,
          height: line.height * sy,
        });
      }
    }
  }
}

/** The histories the values with a side glide by. */
function sidesOf({ sides }: Readonly<HudState>): Record<SideName, ScopeSide> | null {
  if (sides === undefined) return null;
  const sideOf = ({ state, glideTime }: HudSide): ScopeSide => ({
    play: state.packPlay?.get() ?? null,
    glideTime,
  });
  return { left: sideOf(sides.left), right: sideOf(sides.right) };
}

export class PackElement implements HudElement {
  readonly display;
  private readonly renderer: PackRenderer;
  private readonly media: AssetMedia;
  private readonly background: () => Texture | null;
  private readonly hitWindows: Readonly<HitWindows>;
  /** What the element's own Data options say of the board it ranks the play among. */
  private readonly boardOf: (rows: Readonly<BoardRows> | undefined) => Readonly<BoardQuery>;
  /** The board, with the rows the clip drawn changed. */
  private board: Readonly<BoardQuery>;
  /** The player values and rows of the clip drawn. */
  private readonly own: ShownValues;
  /**
   * Takes this element's framed pictures and rows out of the lists of frames (see
   * `framed-sites.ts`, `board-row-sites.ts`).
   */
  private unlisted: (() => void) | null = null;
  /** The pictures of the library and the players that the pack shows, by `source:id`. */
  private readonly held = new Map<string, Picture>();
  /** The template parameters that are filled in again every frame. */
  private readonly liveParams: readonly LiveTemplate[];
  /** Whether the pack draws the leaderboard's rows, whose players' pictures are loaded as one list. */
  private readonly readsRows: boolean;
  /** The list of pictures last loaded for the rows; a new list is loaded when it is another. */
  private loadedAvatars: readonly AvatarRef[] | null = null;
  /** The skin of the mod icons, when the clip chose one and the pack lists mods. */
  private readonly skinId: string | null;
  private readonly modIcons: ModIconStore;
  private readonly speedBeside: boolean;
  private readonly stopIcons: (() => void) | null;
  /** Lets go of the skin's icons, which the store keeps while this element draws from them. */
  private readonly releaseSkin: (() => void) | null;
  /** The clip being drawn: an animation keeps the frame it shows for each clip. */
  private clip = '';

  constructor(init: PackElementInit) {
    this.media = init.media;
    this.background = init.background;
    this.hitWindows = init.hitWindows;
    const ranked = init.pack.manifest.type === 'leaderboard';
    this.boardOf = (rows) =>
      ranked
        ? leaderboardQueryFromOptions(init.options, rows)
        : boardQueryFromOptions(init.options);
    this.own = new ShownValues({ player: init.player, rows: init.rows });
    this.board = this.boardOf(init.rows);
    if (init.siteKey !== undefined) {
      const framed = registerFramedSites(init.siteKey, () =>
        framedSitesOf(this.renderer.nodes, this.renderer.scope.box),
      );
      const rows = registerRowSites(init.siteKey, () =>
        rowSitesOf(this.renderer.nodes, this.renderer.scope.box),
      );
      const drawn = registerDrawnRows(init.siteKey, () =>
        this.renderer.program.values.includes('leaderboard.rows')
          ? drawnRowsOf(this.renderer.scope.values.get('leaderboard.rows'), this.board.order)
          : null,
      );
      this.unlisted = () => {
        framed();
        rows();
        drawn();
      };
    }
    this.renderer = new PackRenderer({
      pack: init.pack,
      options: init.options,
      theme: init.theme,
      pictures: (ref, time) => this.pictureOf(ref, time),
      onReady: () => this.media.announce(),
    });
    this.display = this.renderer.display;
    this.liveParams = liveTemplates(init.pack.manifest, init.options);
    this.modIcons = init.modIcons ?? windowModIcons();
    this.speedBeside = writesSpeedBeside(init.pack.manifest.id, init.options);
    this.skinId =
      init.skinId !== undefined && this.renderer.program.values.some((v) => MOD_VALUES.includes(v))
        ? init.skinId
        : null;
    this.releaseSkin = this.skinId === null ? null : this.modIcons.hold(this.skinId);
    // The icons arriving draw again, also while paused.
    this.stopIcons =
      this.skinId === null ? null : this.modIcons.subscribe(() => this.media.announce());
    // The rows' pictures are loaded when the pack draws them with these options: the rule an
    // export uses to carry them.
    this.readsRows =
      this.renderer.program.values.includes('leaderboard.rows') &&
      shownPictureReads(init.pack.manifest, init.options).rows;
  }

  failure(): PackFailure | null {
    return this.renderer.failure;
  }

  /** Lays the element out in a box of `width`×`height` reference pixels (a pack that fills). */
  resize(width: number, height: number): void {
    this.renderer.resize(width, height);
  }

  layout({ frame, resolution }: FrameLayout): void {
    this.renderer.layout(referenceScale(frame) * resolution);
  }

  update(state: Readonly<HudState>, time: number): void {
    if (this.own.take(state.own)) this.board = this.boardOf(this.own.values.rows);
    const { player } = this.own.values;
    if (this.readsRows) this.loadRowPictures(state.widgetSources?.avatars ?? null);
    if (!this.display.visible) return;
    this.clip = state.clipId ?? '';
    const { renderer } = this;
    renderer.frame(
      (scope) => {
        const { program } = renderer;
        // The history of the play is built the first time a pack that reads it is drawn. It is
        // read through the sources the rows come from, which a replaced leaderboard has changed.
        scope.play = program.needsPlay
          ? (state.packPlay?.get().through(state.widgetSources ?? null, this.board, player) ?? null)
          : null;
        readPackValues(
          scope.values,
          program.values,
          state,
          this.hitWindows,
          time,
          scope.play,
          state.packBeatmap ?? null,
          this.background() !== null,
          this.board,
          player,
          this.skinId === null ? null : this.modIcons.lookup(this.skinId),
          this.speedBeside,
        );
        withoutUnreadableFlags(scope.values, this.media);
        scope.sides = program.needsPlay ? sidesOf(state) : null;
        scope.time = time;
        scope.glideTime = state.glideTime;
        scope.cursor = program.readsCursor ? (state.cursor ?? null) : null;
        if (this.liveParams.length > 0) {
          fillTemplates(
            renderer.params as Map<string, Value>,
            this.liveParams,
            liveTextValues(state, this.board, player),
          );
        }
      },
      elementTime(state, time),
    );
  }

  /**
   * The lines of every text of the pack that wraps, as last drawn, in the element's coordinates
   * (reference pixels from its top left; the groups' offsets and scales are applied, their
   * rotations are not). Empty for a pack without such a text.
   */
  lineBoxes(): LayoutRect[] {
    const boxes: LayoutRect[] = [];
    collectLines(this.renderer.nodes, 0, 0, 1, 1, boxes);
    return boxes;
  }

  /**
   * Starts loading the picture of every player the leaderboard knows as soon as the list is
   * there (and again when a reloaded leaderboard brings another), not when a row is first drawn:
   * a row that scrolls in, or a frame the playback was moved to while paused, then has its
   * picture instead of the initial.
   */
  private loadRowPictures(avatars: readonly AvatarRef[] | null): void {
    if (avatars === null || avatars === this.loadedAvatars) return;
    this.loadedAvatars = avatars;
    const listed = new Set(avatars.map(({ sha256 }) => `avatar:${sha256}`));
    // The players of an earlier leaderboard are let go of: a reload must not pile the pictures up.
    for (const [key, picture] of this.held) {
      if (!key.startsWith('avatar:') || listed.has(key)) continue;
      this.media.release(picture);
      this.held.delete(key);
    }
    for (const { sha256 } of avatars) this.hold('avatar', sha256);
  }

  /** The keys the window's media has the pictures this element holds under. */
  pictureKeys(): string[] {
    return [...this.held.values()].map((picture) => picture.key);
  }

  /** The picture of the reference `source`:`id`, loaded on the first ask and held until the element ends. */
  private hold(source: ImageRef['source'], id: string): Picture {
    const key = `${source}:${id}`;
    let picture = this.held.get(key);
    if (picture === undefined) {
      picture = this.media.use(mediaKey(source, id));
      this.held.set(key, picture);
    }
    return picture;
  }

  private pictureOf(ref: ImageRef, time: number): DrawablePicture | null {
    if (ref.source === 'modIcon') return this.modIcons.picture(ref);
    if (ref.source === 'beatmap') {
      const texture = this.background();
      return texture === null ? null : { texture, slice: null };
    }
    const texture = this.hold(ref.source, ref.id).textureAt(time, this.clip);
    return texture === null ? null : { texture, slice: null };
  }

  setVisible(visible: boolean): void {
    this.display.visible = visible;
  }

  destroy(): void {
    this.unlisted?.();
    this.stopIcons?.();
    this.releaseSkin?.();
    for (const picture of this.held.values()) this.media.release(picture);
    this.held.clear();
    this.renderer.destroy();
  }
}
