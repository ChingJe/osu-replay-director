/**
 * The page of `--style-preview`: draws the styles of a folder in made-up states with the same
 * renderer and the same code the look checks of the built-in styles use (`look-draw.ts`), and
 * says which texts do not fit or overlap (the text box checker). The main process gives it the
 * styles (validated manifests, whose pictures and fonts it serves at `ord://style/<hash>/…`) and
 * the states to draw; it answers with the pictures as PNG data and the findings. Nothing else of
 * the application is reached from here.
 */

import { Container, Graphics, RenderTexture } from 'pixi.js';
import { ELEMENT_TYPE_INFO, REFERENCE_FRAMES } from '@ord/core';
import {
  checkTextBoxes,
  fromPreviewJson,
  previewFindings,
  shrinkFloors,
} from '@ord/core/style-commands';
import type { ComponentTheme, LayoutRect, StylePackManifest } from '@ord/core';
import type { LookRequest } from '@ord/core/style-commands';
import { loadHudFont } from '../render/hud/font.ts';
import { placeInBox } from '../render/hud/placement.ts';
import { PackRenderer } from '../render/pack/pack-renderer.ts';
import { PackTextMeasurer } from '../render/pack/pack-text.ts';
import { useSoftwareTextCanvases } from '../render/text-canvas.ts';
import {
  GROUND,
  drawMoments,
  fillOf,
  groundCanvas,
  onGround,
  picture,
  pictureOf,
  renderer,
} from './look-draw.ts';

/** A style to draw: its manifest, and the hash its pictures and fonts are served under. */
export interface PreviewStyle {
  readonly key: string;
  readonly manifest: StylePackManifest;
  readonly sha256: string | null;
  readonly theme: ComponentTheme;
}

/** One picture of a style in a state. */
export interface PreviewJobCase {
  readonly style: string;
  readonly state: string;
  readonly request: LookRequest;
  readonly moving: boolean;
}

/** An element of the whole picture: where it sits, and the state it is drawn in. */
export interface PreviewPlaced {
  readonly style: string;
  readonly box: LayoutRect | null;
  readonly request: Extract<LookRequest, { surface: 'hud' }>;
}

export interface PreviewJob {
  readonly styles: readonly PreviewStyle[];
  readonly cases: readonly PreviewJobCase[];
  /** The elements of the whole picture, back to front; none: no whole picture. */
  readonly whole: readonly PreviewPlaced[];
}

/** A text that does not fit or overlaps another, in words. */
export interface PreviewFinding {
  readonly rule: string;
  readonly text: string;
}

export interface PreviewPicture {
  readonly style: string;
  readonly state: string;
  readonly moment: string;
  /** The picture as a PNG data URL. */
  readonly png: string;
  readonly findings: readonly PreviewFinding[];
}

export interface PreviewAnswer {
  readonly pictures: readonly PreviewPicture[];
  /** The whole picture as a PNG data URL; null when the job had none. */
  readonly whole: string | null;
  /** What could not be drawn, as sentences. */
  readonly problems: readonly string[];
}

declare global {
  interface Window {
    ordStylePreview?: { drawJson(job: string): Promise<PreviewAnswer> };
  }
}

async function drawCase(
  style: PreviewStyle,
  entry: PreviewJobCase,
  pictures: PreviewPicture[],
): Promise<void> {
  const pack = { manifest: style.manifest, sha256: style.sha256 };
  await drawMoments(entry.request, pack, 1, async ({ name, draw }) => {
    const report = checkTextBoxes(
      draw.nodes,
      style.manifest.box,
      new PackTextMeasurer(entry.request.theme, draw.resources),
      entry.request.theme.fonts,
    );
    const canvas = await picture(draw.display, style.manifest.box);
    pictures.push({
      style: style.key,
      state: entry.state,
      moment: name,
      png: onGround(canvas, GROUND[entry.request.surface]),
      findings: previewFindings(report, entry.moving, shrinkFloors(style.manifest)),
    });
  });
}

/**
 * The frame of a video with every element of `placed` drawn in it, as the studio places them, as a
 * PNG data URL: the vertical frame when all their styles are made for it (exported for the look
 * checks' harness, which draws it the same way).
 */
export async function drawWhole(
  styles: ReadonlyMap<string, PreviewStyle>,
  placed: readonly PreviewPlaced[],
): Promise<string> {
  const vertical = placed.every(
    ({ style }) => styles.get(style)!.manifest.orientation === 'vertical',
  );
  const frame = REFERENCE_FRAMES[vertical ? 'vertical' : 'horizontal'];
  const stage = new Container();
  const ground = new Graphics().rect(0, 0, frame.width, frame.height).fill(GROUND.hud);
  stage.addChild(ground);
  const drawers: PackRenderer[] = [];
  try {
    for (const entry of placed) {
      const style = styles.get(entry.style)!;
      const { manifest } = style;
      const natural = { x: manifest.place.x, y: manifest.place.y, ...manifest.box };
      const rect = entry.box ?? {
        x: natural.x,
        y: natural.y,
        width: natural.width,
        height: natural.height,
      };
      const fills = manifest.box.resize === 'fill';
      const draw = new PackRenderer({
        pack: { manifest, sha256: style.sha256 },
        options: entry.request.options,
        theme: style.theme,
        pictures: pictureOf,
        onReady: () => {},
      });
      drawers.push(draw);
      await draw.ready;
      if (fills) draw.resize(rect.width, rect.height);
      const uniform =
        ELEMENT_TYPE_INFO[manifest.type as keyof typeof ELEMENT_TYPE_INFO].sizing === 'uniform';
      const placement = placeInBox(
        {
          frameWidth: frame.width,
          frameHeight: frame.height,
          rect,
          anchor: 'auto',
          rotation: 0,
        },
        fills ? rect : { width: manifest.box.width, height: manifest.box.height },
        fills ? false : uniform,
      );
      draw.layout(placement.contentScale);
      const [fill, time] = fillOf(entry.request, manifest, 'still');
      draw.frame(fill, time);
      draw.display.position.set(placement.x, placement.y);
      draw.display.pivot.set(placement.pivotX, placement.pivotY);
      draw.display.scale.set(placement.scaleX, placement.scaleY);
      stage.addChild(draw.display);
    }
    const gl = await renderer();
    const texture = RenderTexture.create({
      width: frame.width,
      height: frame.height,
    });
    try {
      gl.render({ container: stage, target: texture, clear: true });
      const canvas = gl.extract.canvas({ target: texture }) as HTMLCanvasElement;
      return groundCanvas(canvas, GROUND.hud).toDataURL('image/png');
    } finally {
      texture.destroy(true);
    }
  } finally {
    for (const draw of drawers) draw.destroy();
    stage.destroy({ children: false });
  }
}

/** Sets `window.ordStylePreview`. */
export function startStylePreview(): void {
  useSoftwareTextCanvases();
  window.ordStylePreview = {
    async drawJson(text) {
      const job = fromPreviewJson(text) as PreviewJob;
      await loadHudFont();
      const styles = new Map(job.styles.map((style) => [style.key, style]));
      const pictures: PreviewPicture[] = [];
      const problems: string[] = [];
      for (const entry of job.cases) {
        try {
          await drawCase(styles.get(entry.style)!, entry, pictures);
        } catch (error) {
          problems.push(
            `${entry.style}, ${entry.state}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
      let whole: string | null = null;
      if (job.whole.length > 0) {
        try {
          whole = await drawWhole(styles, job.whole);
        } catch (error) {
          problems.push(
            `the whole picture: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
      return { pictures, whole, problems };
    },
  };
}
