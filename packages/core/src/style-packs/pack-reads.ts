import type { StylePackManifest } from './types.ts';

/** The matches of `pattern`, which is global, in every part of a pack that can hold expressions. */
export function packReads(
  manifest: Readonly<StylePackManifest>,
  pattern: RegExp,
): RegExpExecArray[] {
  return [
    ...JSON.stringify([manifest.vars, manifest.root, manifest.keyframes]).matchAll(pattern),
  ];
}
