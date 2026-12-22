/**
 * What the monitor shows of the video: one or two renderers of its frames (`PreviewRenderer`),
 * each with a canvas of its own.
 *
 * - The quick one draws what the preview plays: its shorter side at most
 *   `PREVIEW_SHORT_SIDE`, without motion blur, from a quick warm-up.
 * - The full one draws a frame exactly as the export does: at the export's size, with its motion
 *   blur, from the frame the playbacks started at. A still frame is drawn by it once the preview
 *   has stood still (`DrawHow.full`).
 *
 * The full one is made (the first time a frame is drawn by it) only when it would draw differently
 * from the quick one: a video taller than the preview's limit, or one the export blurs. Otherwise
 * the quick one draws both and nothing is made twice. The canvas of the renderer that drew the
 * frame last is the one shown.
 */

import type { MotionBlurSettings } from '@ord/core';
import { PreviewRenderer } from './preview-renderer.ts';
import type { PreviewProject, PreviewRendererInput, PreviewScenes } from './preview-renderer.ts';
import type { DrawHow, DrawOutcome, PreviewPicture } from './preview-transport.ts';

/**
 * The class of the canvas on show. A renderer puts its canvas into the monitor's holder when it
 * is made, at its own pixel size; the stylesheet shows only the canvas with this class, so the
 * one made for the exact frames takes no room in the holder (it would move the picture on show)
 * until `show` fits it to the monitor and gives it the class.
 */
const SHOWN_CLASS = 'preview-canvas--on';

export interface PreviewScreenInput extends Omit<PreviewRendererInput, 'size' | 'motionBlur'> {
  /** The size the preview plays at. */
  readonly size: { readonly width: number; readonly height: number };
  /** The video's size: what a still frame is drawn at. */
  readonly videoSize: { readonly width: number; readonly height: number };
  /** The export's motion blur: what a still frame is drawn with. */
  readonly motionBlur: MotionBlurSettings;
}

export class PreviewScreen implements PreviewPicture {
  private readonly input: PreviewScreenInput;
  private readonly quick: PreviewRenderer;
  private full: Promise<PreviewRenderer> | null = null;
  private fullMade: PreviewRenderer | null = null;
  /** Whether a still frame needs a renderer of its own. */
  private readonly separate: boolean;
  private shown: PreviewRenderer;
  private project: PreviewProject;
  private scenes: PreviewScenes | null = null;
  private disposed = false;
  onViews: () => void = () => {};
  onNeedScenes: () => void = () => {};
  onSkins: () => void = () => {};

  private constructor(input: PreviewScreenInput, quick: PreviewRenderer) {
    this.input = input;
    this.quick = quick;
    this.shown = quick;
    this.project = input.project;
    this.separate =
      input.motionBlur.enabled ||
      input.videoSize.width !== input.size.width ||
      input.videoSize.height !== input.size.height;
    quick.canvas.classList.add('preview-canvas', SHOWN_CLASS);
    this.hook(quick);
  }

  static async create(input: PreviewScreenInput): Promise<PreviewScreen> {
    const quick = await PreviewRenderer.create({
      ...input,
      motionBlur: { enabled: false, frames: 1, shutter: 1 },
    });
    return new PreviewScreen(input, quick);
  }

  private hook(renderer: PreviewRenderer): void {
    renderer.onViews = () => this.onViews();
    renderer.onNeedScenes = () => this.onNeedScenes();
    renderer.onSkins = () => this.onSkins();
  }

  /** The canvas of the renderer that drew the frame on show. */
  get canvas(): HTMLCanvasElement {
    return this.shown.canvas;
  }

  private renderers(): PreviewRenderer[] {
    return this.fullMade === null ? [this.quick] : [this.quick, this.fullMade];
  }

  get resolvedRects(): PreviewRenderer['resolvedRects'] {
    return this.shown.resolvedRects;
  }

  textLines(id: string): ReturnType<PreviewRenderer['textLines']> {
    return this.shown.textLines(id);
  }

  /** The playbacks the renderers hold in all. */
  get sessions(): number {
    return this.renderers().reduce((sum, renderer) => sum + renderer.sessions, 0);
  }

  /** Whether the frame on show waits for the data of a card (it is not the final frame yet). */
  get waiting(): boolean {
    return this.shown.waiting;
  }

  /** Whether every renderer has the scene data and the views made from it. */
  get scenesPrepared(): boolean {
    return this.renderers().every((renderer) => renderer.scenesPrepared);
  }

  /** Whether the WebGL context of a renderer was lost. */
  get lost(): boolean {
    return this.renderers().some((renderer) => renderer.lost);
  }

  sync(project: PreviewProject, scenes: PreviewScenes | null): void {
    this.project = project;
    this.scenes = scenes;
    for (const renderer of this.renderers()) renderer.sync(project, scenes);
  }

  /** The renderer of the exact frames, made when first asked for; null when it cannot be made. */
  private async exactRenderer(): Promise<PreviewRenderer | null> {
    this.full ??= PreviewRenderer.create({
      ...this.input,
      size: this.input.videoSize,
      project: this.project,
    }).then((renderer) => {
      if (this.disposed) {
        renderer.dispose();
        return renderer;
      }
      this.fullMade = renderer;
      renderer.canvas.classList.add('preview-canvas');
      this.hook(renderer);
      renderer.sync(this.project, this.scenes);
      return renderer;
    });
    try {
      return await this.full;
    } catch (error) {
      // Made again the next time an exact frame is asked for.
      this.full = null;
      console.warn('The preview could not make the renderer of exact frames:', error);
      return null;
    }
  }

  async draw(index: number, how: DrawHow): Promise<DrawOutcome | undefined> {
    if (this.disposed) return undefined;
    const exact = how.full && this.separate ? await this.exactRenderer() : null;
    if (this.disposed) return undefined;
    // Without the exact renderer the quick one draws, and the frame is not the video's own.
    const failed = how.full && this.separate && exact === null;
    const renderer = exact ?? this.quick;
    const whole = await renderer.draw(index, failed ? { ...how, full: false } : how);
    this.show(renderer);
    if (failed) return 'approximate';
    // With one renderer for both kinds of picture, a quick draw that went on from where the
    // playbacks exactly were is the exact frame already (its pictures and videos were waited for).
    return whole && how.wait && !this.separate ? 'exact' : undefined;
  }

  private show(renderer: PreviewRenderer): void {
    if (renderer === this.shown) return;
    // The canvas that takes over fills the monitor as the one before did.
    const { width, height } = this.shown.canvas.style;
    this.shown = renderer;
    renderer.canvas.style.width = width;
    renderer.canvas.style.height = height;
    for (const other of this.renderers()) {
      other.canvas.classList.toggle(SHOWN_CLASS, other === renderer);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.quick.dispose();
    this.fullMade?.dispose();
    void this.full?.then(
      (renderer) => renderer.dispose(),
      () => {},
    );
  }
}
