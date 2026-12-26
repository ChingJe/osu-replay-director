// What `--style-preview` draws. The styles' files are served from memory under
// `ord://style/<hash>/…`, so nothing is read from the folder while the page draws.

import { createHash } from 'node:crypto';
import { CLASSIC_THEME } from '@ord/core';
import type { FrameShape } from '@ord/core';
import { lookPreviewStyles, previewCases, singlePreviewStyle } from '@ord/core/style-commands';
import type { FolderStyle } from '@ord/core/style-folders';
import type { PreviewStyleInput } from '@ord/core/style-commands';
import type { FolderPack, FolderRead } from '@ord/server';

export interface PreviewCaseJob {
  style: string;
  state: string;
  request: unknown;
  moving: boolean;
}

export interface PreviewJobData {
  styles: { key: string; manifest: unknown; sha256: string | null; theme: unknown }[];
  cases: PreviewCaseJob[];
  whole: { style: string; box: unknown; request: unknown }[];
  shape: FrameShape;
}

export interface ServedStyle {
  files: ReadonlyMap<string, Buffer>;
}

export interface PreviewPlan {
  job: PreviewJobData;
  /** By hash. */
  served: Map<string, ServedStyle>;
  styles: { key: string; id: string; type: string }[];
  /** Element types of a look that are the skin's own: not drawn (they need a skin). */
  skipped: string[];
}

function hashOf(files: ReadonlyMap<string, Buffer>): string {
  const hash = createHash('sha256');
  for (const name of [...files.keys()].sort()) {
    hash.update(name);
    hash.update('\0');
    hash.update(files.get(name)!);
  }
  return hash.digest('hex');
}

function planOf(
  inputs: readonly PreviewStyleInput[],
  filesOf: (input: PreviewStyleInput) => ReadonlyMap<string, Buffer>,
  only: string | null,
  shape: FrameShape,
): PreviewPlan {
  const plan: PreviewPlan = {
    job: { styles: [], cases: [], whole: [], shape },
    served: new Map(),
    styles: [],
    skipped: [],
  };
  for (const input of inputs) {
    let sha256: string | null = null;
    if (input.held) {
      const files = filesOf(input);
      sha256 = hashOf(files);
      plan.served.set(sha256, { files });
    }
    const { manifest } = input;
    const hud = input.role === null || input.role.kind === 'element';
    plan.job.styles.push({ key: input.key, manifest, sha256, theme: input.theme });
    plan.styles.push({ key: input.key, id: manifest.id, type: manifest.type });
    const cases = previewCases(manifest, input.theme, input.options);
    if (only === null || manifest.type === only) {
      for (const entry of cases) {
        plan.job.cases.push({
          style: input.key,
          state: entry.state,
          request: entry.request,
          moving: entry.moving,
        });
      }
    }
    const ordinary = cases.find((entry) => entry.state === 'ordinary')?.request;
    if (hud && ordinary?.surface === 'hud') {
      plan.job.whole.push({ style: input.key, box: input.box, request: ordinary });
    }
  }
  return plan;
}

export function previewInputs(read: FolderRead): PreviewStyleInput[] {
  const styles = new Map<string, FolderStyle>(
    [...read.packs].map(([folder, { pack }]) => [
      folder,
      { manifest: pack.manifest, needs: pack.needs, sha256: '0'.repeat(64) },
    ]),
  );
  if (read.kind === 'look' && read.layout !== null) return lookPreviewStyles(read.layout, styles);
  if (read.kind === 'style') {
    const own = styles.get('');
    return own === undefined ? [] : [singlePreviewStyle(own)];
  }
  // A look whose layout.json is not sound: each style that is is drawn on its own, in the classic theme.
  return [...styles].map(([folder, style]) => ({ ...singlePreviewStyle(style), key: folder }));
}

/** A look says its shape itself: styles of both shapes can be in it. */
function shapeOfFolder(read: FolderRead): FrameShape {
  if (read.layout !== null) return read.layout.shape ?? 'horizontal';
  const packs = [...read.packs.values()];
  const vertical = packs.every(({ pack }) => pack.manifest.orientation === 'vertical');
  return packs.length > 0 && vertical ? 'vertical' : 'horizontal';
}

export function previewPlan(read: FolderRead, only: string | null): PreviewPlan {
  const held = new Map<string, FolderPack>(read.packs);
  const plan = planOf(
    previewInputs(read),
    (input) => held.get(input.key === 'style' ? '' : input.key)!.files,
    only,
    shapeOfFolder(read),
  );
  plan.job.styles = plan.job.styles.map((style) => ({
    ...style,
    theme: style.theme ?? CLASSIC_THEME,
  }));
  return plan;
}
