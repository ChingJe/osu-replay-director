/**
 * The outline of the letters a themed clip draws: what the Inspector's rows know of them, and the
 * values that are not worth storing because they draw what is drawn without them.
 */

import { outlineDefault } from '../style-packs/outline-defaults.ts';
import {
  NO_OUTLINE_FACTS,
  canOutline,
  outlineFacts,
  outlineFactsOf,
  styleTexts,
} from '../style-packs/outline-reads.ts';
import type { OutlineFacts } from '../style-packs/outline-reads.ts';
import type { DrawnText } from '../style-packs/outline-frames.ts';
import { themeOutline } from '../style-packs/run/theme-outline.ts';
import { themeValues } from '../style-packs/run/theme-values.ts';
import { colourOfHex } from '../style-packs/run/values.ts';
import { resolveStoredOptions } from '../scenes/stored-options.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import { resolveStyle } from '../styles/registry.ts';
import type { StyleDefinition, StyleRegistry } from '../styles/registry.ts';
import { AUTO_ITEM, withThemeItem } from '../theme/theme-items.ts';
import type { ThemeItem, ThemeItemValue } from '../theme/theme-items.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import type { ElementClip, FailClip, SceneClip } from './edit-timeline.ts';

type OutlinedClip = Readonly<ElementClip | SceneClip | FailClip>;

/** The style an element or a card is drawn in, with the values of its options. */
export function drawnStyle(
  clip: Readonly<ElementClip | SceneClip>,
  styles: StyleRegistry,
): { style: StyleDefinition; options: OptionValues } | null {
  const type = clip.kind === 'scene' ? clip.scene : clip.type;
  const { style, warning } = resolveStyle(styles, type, clip.styleId);
  if (style === null) return null;
  // A style that is not installed is drawn in the default one, with that one's own options.
  const { values } = resolveStoredOptions(style, warning === null ? clip.options : {});
  return { style, options: values };
}

/** The stamp of the Freeze effect and the line under it, as it draws them: no edge of their own. */
function freezeTexts(theme: Readonly<ComponentTheme>): DrawnText[] {
  const values = themeValues(theme);
  // The stamp is in the Miss colour, which is no role's.
  const letters = [
    ['others', theme.colours.judgement.miss],
    ['text', theme.colours.text],
  ] as const;
  const size = 100;
  return letters.map(([group, ink]) => ({
    group,
    kept: false,
    size,
    outline: themeOutline(values, group, [colourOfHex(ink)!], size),
  }));
}

/** What the outline rows of the Inspector know of the letters `clip` draws. */
export function outlineFactsOfClip(clip: OutlinedClip, styles: StyleRegistry): OutlineFacts {
  if (clip.kind === 'fail') {
    if (clip.style !== 'freeze') return NO_OUTLINE_FACTS;
    return outlineFacts(new Set(['text', 'others']), clip.theme, freezeTexts);
  }
  const drawn = drawnStyle(clip, styles);
  return drawn === null ? NO_OUTLINE_FACTS : outlineFactsOf(drawn.style, drawn.options, clip.theme);
}

/**
 * Whether the outline item `item` of `clip` need not be stored as `value`: it is what the row
 * stands at without it, and the letters are drawn the same. A width of 0 takes an edge off, so it
 * is stored wherever some text of the style can have one, in any state of the play.
 */
export function isRedundantOutline(
  clip: OutlinedClip,
  styles: StyleRegistry,
  item: Readonly<ThemeItem>,
  value: ThemeItemValue,
): boolean {
  if (value !== outlineDefault(clip.theme, outlineFactsOfClip(clip, styles), item)) return false;
  const drawn = clip.kind === 'fail' ? null : drawnStyle(clip, styles);
  const followsNone = item.group === undefined || clip.theme.text.outline === undefined;
  if (value === 0 && followsNone && drawn !== null && canOutline(drawn.style)) return false;
  const edges = (stored: ThemeItemValue): string => {
    const theme = withThemeItem(clip.theme, item, stored);
    let texts: readonly DrawnText[] = [];
    if (drawn !== null) texts = styleTexts(drawn.style, drawn.options, theme);
    else if (clip.kind === 'fail' && clip.style === 'freeze') texts = freezeTexts(theme);
    return JSON.stringify(texts.map((text) => text.outline));
  };
  return edges(value) === edges(AUTO_ITEM);
}
