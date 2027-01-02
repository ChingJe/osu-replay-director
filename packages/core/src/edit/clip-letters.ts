/**
 * The outline and shadow of the letters a themed clip draws: what the Inspector's rows know of them,
 * and the values that are not worth storing because they draw what is drawn without them.
 */

import { letterItemDefault } from '../style-packs/letter-defaults.ts';
import {
  NO_LETTER_FACTS,
  canOutline,
  canShadow,
  castShadow,
  letterFactsOf,
  styleTexts,
} from '../style-packs/letter-reads.ts';
import type { LetterFacts } from '../style-packs/letter-reads.ts';
import type { DrawnText } from '../style-packs/letter-frames.ts';
import { resolveStoredOptions } from '../scenes/stored-options.ts';
import type { OptionValues } from '../styles/option-schema.ts';
import { resolveStyle } from '../styles/registry.ts';
import type { StyleDefinition, StyleRegistry } from '../styles/registry.ts';
import type { FrameShape } from '../styles/reference-frame.ts';
import { AUTO_ITEM, withThemeItem } from '../theme/theme-items.ts';
import type { ThemeItem, ThemeItemValue } from '../theme/theme-items.ts';
import type { ElementClip, SceneClip } from './edit-timeline.ts';

type ThemedClip = Readonly<ElementClip | SceneClip>;

/** The style an element or a card is drawn in, with the values of its options. */
export function drawnStyle(
  clip: Readonly<ElementClip | SceneClip>,
  styles: StyleRegistry,
  shape: FrameShape,
): { style: StyleDefinition; options: OptionValues } | null {
  const type = clip.kind === 'scene' ? clip.scene : clip.type;
  const { style, warning } = resolveStyle(styles, type, clip.styleId, {
    options: clip.options,
    shape,
  });
  if (style === null) return null;
  // A style that is not installed is drawn in the default one, with that one's own options.
  const { values } = resolveStoredOptions(style, warning === null ? clip.options : {});
  return { style, options: values };
}

/** What the outline and shadow rows of the Inspector know of the letters `clip` draws. */
export function letterFactsOfClip(
  clip: ThemedClip,
  styles: StyleRegistry,
  shape: FrameShape,
): LetterFacts {
  const drawn = drawnStyle(clip, styles, shape);
  return drawn === null ? NO_LETTER_FACTS : letterFactsOf(drawn.style, drawn.options, clip.theme);
}

/**
 * Whether the outline or shadow item `item` of `clip` need not be stored as `value`: it is what the
 * row stands at without it, and the letters are drawn the same. A width or a shadow of 0 takes one
 * off, so it is stored wherever some text or line of the style can have one, in any state of the
 * play.
 */
export function isRedundantLetterItem(
  clip: ThemedClip,
  styles: StyleRegistry,
  item: Readonly<ThemeItem>,
  value: ThemeItemValue,
  shape: FrameShape,
): boolean {
  if (value !== letterItemDefault(clip.theme, letterFactsOfClip(clip, styles, shape), item)) {
    return false;
  }
  const drawn = drawnStyle(clip, styles, shape);
  if (value === 0 && drawn !== null) {
    const followsNone = item.group === undefined || clip.theme.text.outline === undefined;
    const takesOff = item.id === 'textShadow' ? canShadow : canOutline;
    if (followsNone && takesOff(drawn.style)) return false;
  }
  const letters = (stored: ThemeItemValue): string => {
    const theme = withThemeItem(clip.theme, item, stored);
    const texts: readonly DrawnText[] =
      drawn === null ? [] : styleTexts(drawn.style, drawn.options, theme);
    return JSON.stringify(texts.map((text) => [text.outline, castShadow(text)]));
  };
  return letters(value) === letters(AUTO_ITEM);
}
