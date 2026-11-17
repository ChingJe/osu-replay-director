/**
 * The HUD element of every style pack: it draws a validated pack (see `@ord/core`'s
 * `compilePack`) with PixiJS. Each frame it reads the values the pack uses from the HUD state,
 * evaluates the pack's nodes against them and the pack's parameters and the theme, and brings a
 * tree of Pixi objects to show the result (`pack/pack-view.ts`). The frame is a function of the
 * time and the state alone, so a seek, the preview and an export draw the same.
 *
 * A pack that scales (`box.resize` is `scale`) is drawn in its natural box and the HUD scales
 * the element to its rectangle; one that fills is evaluated in the rectangle's own size
 * (`box.width` and `box.height` follow it, kept at least the pack's minimum).
 *
 * Nothing is drawn until the pack's images and fonts have loaded. An error while drawing a
 * frame (which a validated pack should never cause) leaves the element out of that frame and is
 * reported once.
 */

import { Container } from 'pixi.js';
import type { Texture } from 'pixi.js';
import { FrameScope, colourOfHex, compilePack, evaluateFrame, referenceScale } from '@ord/core';
import type {
  ComponentTheme,
  HitWindows,
  ImageRef,
  InstalledStylePack,
  OptionValues,
  PackProgram,
} from '@ord/core';
import type { AssetMedia, Picture } from '../media/asset-media.ts';
import { avatarPictureKey } from '../media/avatars.ts';
import type { HudState } from '../types.ts';
import { elementTime } from './custom-picture.ts';
import type { FrameLayout, HudElement } from './element.ts';
import { paramValues, themeValues } from './pack/pack-params.ts';
import { packResources } from './pack/pack-resources.ts';
import type { PackResources } from './pack/pack-resources.ts';
import { PackTextMeasurer } from './pack/pack-text.ts';
import { readPackValues } from './pack/pack-values.ts';
import { PackView } from './pack/pack-view.ts';
import type { DrawablePicture, ViewContext } from './pack/pack-view.ts';

const programs = new WeakMap<InstalledStylePack['manifest'], PackProgram>();

/** The compiled program of a pack, made once per installed manifest. */
function programOf(pack: Readonly<InstalledStylePack>): PackProgram {
  let program = programs.get(pack.manifest);
  if (program === undefined) {
    program = compilePack(pack.manifest);
    programs.set(pack.manifest, program);
  }
  return program;
}

export interface PackElementInit {
  readonly pack: Readonly<InstalledStylePack>;
  /** The element's option values, every one given. */
  readonly options: OptionValues;
  readonly theme: Readonly<ComponentTheme>;
  readonly hitWindows: Readonly<HitWindows>;
  readonly media: AssetMedia;
  /** The beatmap's background as loaded; null without one. Read as it is drawn. */
  readonly background: () => Texture | null;
}

export class PackElement implements HudElement {
  readonly display = new Container();
  private readonly pack: Readonly<InstalledStylePack>;
  private readonly program: PackProgram;
  private readonly scope: FrameScope;
  private readonly resources: PackResources;
  private readonly view = new PackView();
  private readonly context: { measurer: PackTextMeasurer; resolution: number } & ViewContext;
  private readonly media: AssetMedia;
  private readonly background: () => Texture | null;
  private readonly hitWindows: Readonly<HitWindows>;
  private readonly root: { colour: NonNullable<ReturnType<typeof colourOfHex>> };
  /** The pictures of the library and the players that the pack shows, by `source:id`. */
  private readonly held = new Map<string, Picture>();
  private pictureTime = 0;
  private failed = false;
  private resolution = 1;

  constructor(init: PackElementInit) {
    const { pack, theme } = init;
    this.pack = pack;
    this.program = programOf(pack);
    this.media = init.media;
    this.background = init.background;
    this.hitWindows = init.hitWindows;
    this.resources = packResources(pack);
    this.resources.acquire();
    this.scope = new FrameScope(this.program.vars);
    this.scope.params = paramValues(pack.manifest, init.options, theme);
    this.scope.theme = themeValues(theme);
    this.scope.box = { width: pack.manifest.box.width, height: pack.manifest.box.height };
    this.root = { colour: colourOfHex(theme.colours.text)! };
    this.context = {
      measurer: new PackTextMeasurer(theme, this.resources),
      picture: (ref) => this.pictureOf(ref),
      resolution: 1,
    };
    this.display.addChild(this.view.display);
    // A view paused on a frame draws again once the pack's pictures and fonts are there.
    void this.resources.ready.then(() => this.media.announce());
  }

  /** Lays the element out in a box of `width`×`height` reference pixels (a pack that fills). */
  resize(width: number, height: number): void {
    const { box } = this.pack.manifest;
    this.scope.box = {
      width: Math.max(width, box.minWidth ?? 0),
      height: Math.max(height, box.minHeight ?? 0),
    };
  }

  layout({ frame, resolution }: FrameLayout): void {
    this.resolution = Math.max(1, referenceScale(frame.height) * resolution);
  }

  update(state: Readonly<HudState>, time: number): void {
    if (!this.display.visible) return;
    if (!this.resources.loaded) return;
    try {
      this.draw(state, time);
      this.failed = false;
    } catch (error) {
      this.view.clear();
      if (!this.failed) {
        console.warn(`The style pack ${this.pack.manifest.id} could not be drawn.`, error);
      }
      this.failed = true;
    }
  }

  private draw(state: Readonly<HudState>, time: number): void {
    const { scope, program } = this;
    scope.beginFrame();
    // The history of the play is built the first time a pack that reads it is drawn.
    scope.play = program.needsPlay ? (state.packPlay?.get() ?? null) : null;
    readPackValues(
      scope.values,
      program.values,
      state,
      this.hitWindows,
      time,
      scope.play,
      state.packBeatmap ?? null,
      this.background() !== null,
    );
    scope.time = time;
    this.pictureTime = elementTime(state, time);
    this.context.resolution = this.resolution;
    const nodes = evaluateFrame(program, scope, this.context.measurer, {
      colour: this.root.colour,
      font: 'body',
      size: 16,
      weight: 400,
    });
    this.view.update(nodes, this.context);
  }

  private pictureOf(ref: ImageRef): DrawablePicture | null {
    if (ref.source === 'pack') return this.resources.images.get(ref.id) ?? null;
    if (ref.source === 'beatmap') {
      const texture = this.background();
      return texture === null ? null : { texture, slice: null };
    }
    const key = `${ref.source}:${ref.id}`;
    let picture = this.held.get(key);
    if (picture === undefined) {
      picture = this.media.use(ref.source === 'avatar' ? avatarPictureKey(ref.id) : ref.id);
      this.held.set(key, picture);
    }
    const texture = picture.textureAt(this.pictureTime);
    return texture === null ? null : { texture, slice: null };
  }

  setVisible(visible: boolean): void {
    this.display.visible = visible;
  }

  destroy(): void {
    for (const picture of this.held.values()) this.media.release(picture);
    this.held.clear();
    this.view.destroy();
    this.display.destroy({ children: true });
    this.resources.release();
  }
}
