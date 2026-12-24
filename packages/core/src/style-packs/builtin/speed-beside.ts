/** Which built-in styles write a speed of their own beside the mods, where an icon hides nothing. */

import type { OptionValues } from '../../styles/option-schema.ts';
import type { StyleNode } from '../types.ts';
import { BUILTIN_PACKS } from './index.ts';
import { ROW_SPEED_TEXT, SPEED_TEXT } from './shared.ts';

function writesSpeed(node: Readonly<StyleNode>): boolean {
  if (node.text === SPEED_TEXT || node.text === ROW_SPEED_TEXT) return true;
  const item = node.item as StyleNode | undefined;
  const children = (node.children ?? []) as readonly StyleNode[];
  return (item !== undefined && writesSpeed(item)) || children.some(writesSpeed);
}

let writers: ReadonlySet<string> | null = null;

/**
 * Whether the style `styleId` with `options` writes the speed beside the mods it draws. A style
 * that is not built in may write it nowhere, so it does not count.
 */
export function writesSpeedBeside(styleId: string, options: OptionValues): boolean {
  writers ??= new Set(
    BUILTIN_PACKS.filter(({ manifest }) => manifest.root.some(writesSpeed)).map(
      ({ manifest }) => manifest.id,
    ),
  );
  return writers.has(styleId) && options.speed !== false;
}
