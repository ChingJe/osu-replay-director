/**
 * The layout's elements as an edit time line's plan and audio schedule take them (element id →
 * type and file), and the files a job reads.
 */

import { SHA256_HEX } from '../asset-refs.ts';
import type { AssetRef } from '../asset-refs.ts';
import type { VideoLayout } from '../layout/layout.ts';
import { BUILTIN_STYLES } from '../styles/builtin-styles.ts';
import type { ElementType } from '../styles/element-types.ts';

/** An element of the layout: its type, and the file it draws from (null for an element without one). */
export interface JobElement {
  type: ElementType;
  asset: AssetRef | null;
}

/**
 * Every element of `layout` by id with its file, found among `assets` (an `ExportLook.assets`)
 * by the hash its asset option holds. An element whose option names a file not in `assets` has
 * none; a job that passes the check has every file listed.
 */
export function jobElements(
  layout: Readonly<VideoLayout>,
  assets: readonly AssetRef[],
): Map<string, JobElement> {
  const byHash = new Map(assets.map((asset) => [asset.sha256, asset]));
  const elements = new Map<string, JobElement>();
  for (const element of layout.elements) {
    const style = BUILTIN_STYLES.get(element.styleId);
    let asset: AssetRef | null = null;
    for (const spec of style?.options ?? []) {
      if (spec.kind !== 'asset') continue;
      const value = element.options[spec.key];
      if (typeof value !== 'string' || !SHA256_HEX.test(value)) continue;
      asset = byHash.get(value) ?? null;
      break;
    }
    elements.set(element.id, { type: element.type, asset });
  }
  return elements;
}
