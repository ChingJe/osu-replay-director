/**
 * What draws a validated style pack with PixiJS, whatever the pack is placed in: the compiled
 * program, the scope its expressions read, the pack's pictures and fonts, the measuring of
 * texts and the tree of Pixi objects (`pack-view.ts`). A host fills the scope with the values of
 * its own kind of pack (the HUD element the play's values, a scene the values of the play's
 * scene data), gives the time and puts `display` where the pack belongs; the renderer evaluates
 * the pack's nodes against all that and brings the tree to show them. A frame is a function of
 * what the host fills in alone, so a seek, the preview and an export draw the same.
 *
 * Nothing is drawn until the pack's images and fonts have loaded. An error while drawing a frame
 * (which a validated pack should never cause) leaves the pack out of that frame and is reported
 * once.
 */

import { Container } from 'pixi.js';
import {
  FrameScope,
  roleColour,
  compilePack,
  evaluateFrame,
  paramValues,
  themeValues,
  sceneTimingOf,
} from '@ord/core';
import type {
  ComponentTheme,
  FrameNode,
  ImageRef,
  OptionValues,
  PackProgram,
  Value,
} from '@ord/core';
import { packResources } from './pack-resources.ts';
import type { PackResources, PackSource } from './pack-resources.ts';
import { PackTextMeasurer } from './pack-text.ts';
import { PackView } from './pack-view.ts';
import { packFailure } from './undrawn.ts';
import type { PackFailure } from './undrawn.ts';
import type { DrawablePicture, ViewContext } from './pack-view.ts';

const programs = new WeakMap<PackSource['manifest'], PackProgram>();

/** The compiled program of a pack, made once per installed manifest. */
export function programOf(pack: Readonly<PackSource>): PackProgram {
  let program = programs.get(pack.manifest);
  if (program === undefined) {
    program = compilePack(pack.manifest);
    programs.set(pack.manifest, program);
  }
  return program;
}

export interface PackRendererInit {
  readonly pack: Readonly<PackSource>;
  /** The option values of the pack's parameters, every one given. */
  readonly options: OptionValues;
  readonly theme: Readonly<ComponentTheme>;
  /**
   * The pictures that are not the pack's own (those of the library, the players' avatars and the
   * beatmap's background), at `time` ms of the pack's pictures' own time; null while there is none.
   */
  readonly pictures: (ref: ImageRef, time: number) => DrawablePicture | null;
  /** Called once the pack's own pictures and fonts have loaded, for a paused view to draw again. */
  readonly onReady: () => void;
}

export class PackRenderer {
  /** What the pack draws, in its own box's pixels; the host puts it where it belongs. */
  readonly display = new Container();
  readonly program: PackProgram;
  readonly scope: FrameScope;
  readonly resources: PackResources;
  readonly manifest: Readonly<PackSource>['manifest'];
  private readonly view = new PackView();
  private readonly context: {
    measurer: PackTextMeasurer;
    resolution: number;
    holdsShrunk?: boolean;
  } & ViewContext;
  private readonly root: { colour: ReturnType<typeof roleColour> };
  private readonly pictures: PackRendererInit['pictures'];
  /** The frame as last drawn: what the lines of the pack's wrapping texts are read from. */
  private drawn: readonly FrameNode[] = [];
  private pictureTime = 0;
  private problem: PackFailure | null = null;
  private warned = false;
  private resolution = 1;
  /** Whether the pack is a card that leaves by movements of its own, without the program's fade. */
  private readonly leavesByItself: boolean;

  constructor(init: PackRendererInit) {
    const { pack, theme } = init;
    this.manifest = pack.manifest;
    this.program = programOf(pack);
    this.pictures = init.pictures;
    this.resources = packResources(pack);
    this.resources.acquire();
    this.scope = new FrameScope(this.program.vars);
    this.scope.params = paramValues(pack.manifest, init.options, theme);
    this.scope.theme = themeValues(theme);
    this.scope.box = { width: pack.manifest.box.width, height: pack.manifest.box.height };
    this.root = { colour: roleColour(theme, 'text') };
    const { scene } = pack.manifest;
    this.leavesByItself =
      scene !== undefined && !sceneTimingOf({ ...pack.manifest, scene }, this.scope.params).fade;
    this.context = {
      measurer: new PackTextMeasurer(theme, this.resources),
      picture: (ref) => this.pictureOf(ref),
      resolution: 1,
    };
    this.display.addChild(this.view.display);
    // A view paused on a frame draws again once the pack's pictures and fonts are there.
    void this.resources.ready.then(() => init.onReady());
  }

  /** Settles when the pack's own pictures and fonts have loaded or failed. */
  get ready(): Promise<void> {
    return this.resources.ready;
  }

  /** The parameters' values, by key (a host that fills template parameters changes them). */
  get params(): Map<string, Value> {
    return this.scope.params as Map<string, Value>;
  }

  /** Why the last frame shows nothing of the pack; null when it drew. */
  get failure(): PackFailure | null {
    return this.problem;
  }

  /** The frame as last drawn. */
  get nodes(): readonly FrameNode[] {
    return this.drawn;
  }

  /** Lays the pack out in a box of `width`×`height` reference pixels (a pack that fills). */
  resize(width: number, height: number): void {
    const { box } = this.manifest;
    this.scope.box = {
      width: Math.max(width, box.minWidth ?? 0),
      height: Math.max(height, box.minHeight ?? 0),
    };
  }

  /** Device pixels per pixel of the pack: how finely text and blurs are drawn. */
  layout(resolution: number): void {
    this.resolution = resolution;
  }

  /**
   * Draws a frame. `fill` puts the values and the time of the frame in the scope (it runs after
   * the scope has forgotten the variables of the last frame); `pictureTime` is the time the
   * pictures of the library are shown at. Draws nothing until the pack's resources have loaded.
   */
  frame(fill: (scope: FrameScope) => void, pictureTime: number): void {
    this.problem = null;
    if (!this.resources.loaded) return;
    try {
      this.scope.beginFrame();
      fill(this.scope);
      this.pictureTime = pictureTime;
      this.context.resolution = this.resolution;
      // What shrinks on the way out has been seen at full size: a new picture for each step of
      // its shrinking would be drawn and uploaded in the middle of the movement.
      this.context.holdsShrunk =
        this.leavesByItself && this.scope.play?.since('scene.exit', this.scope.time) != null;
      const nodes = evaluateFrame(this.program, this.scope, this.context.measurer, {
        colour: this.root.colour,
        font: 'body',
        size: 16,
        weight: 400,
      });
      this.drawn = nodes;
      this.view.update(nodes, this.context);
      this.warned = false;
    } catch (error) {
      this.view.clear();
      this.drawn = [];
      this.problem = packFailure(this.manifest.id, error);
      if (!this.warned) {
        console.warn(`The style pack ${this.manifest.id} could not be drawn.`, error);
      }
      this.warned = true;
    }
  }

  private pictureOf(ref: ImageRef): DrawablePicture | null {
    if (ref.source === 'pack') return this.resources.images.get(ref.id) ?? null;
    return this.pictures(ref, this.pictureTime);
  }

  destroy(): void {
    this.view.destroy();
    this.display.destroy({ children: true });
    this.resources.release();
  }
}
