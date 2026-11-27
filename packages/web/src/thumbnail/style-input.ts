/**
 * What the thumbnail workspace's style rows are made from (see `ThumbnailStyleInput`) and the
 * Properties of the style's own row. A change of style or option is one step of the history.
 */

import { THUMBNAIL_TYPE, applyStyle, defaultOptions, resolveOptions } from '@ord/core';
import type { InstalledStylePack, OptionValue, StyleDefinition, ThumbnailDesign } from '@ord/core';
import { el } from '../dom.ts';
import { helpButton } from '../help/help-button.ts';
import { currentStyles } from '../render/pack/installed-packs.ts';
import type { ThumbnailScene } from './render.ts';
import { resolvedStyle } from './style-layer.ts';
import { thumbnailStyleTile } from './style-thumb.ts';

/**
 * What the style rows are made from: the style in use and its option values, the styles on offer
 * and what the user does with them. (The studio adds its own state to make the rows; see
 * `studio/style/thumbnail-style-rows.ts`.)
 */
export interface ThumbnailStyleInput {
  readonly styleId: string;
  readonly options: ThumbnailDesign['options'];
  readonly styles: readonly StyleDefinition[];
  readonly thumb: (style: StyleDefinition) => HTMLElement;
  readonly onStyle: (styleId: string) => void;
  readonly onInstalled: (pack: InstalledStylePack) => void;
  readonly onOption: (key: string, value: OptionValue) => void;
  readonly onReset: () => void;
}

/** The style picker and the rows under it, made by the studio. */
export interface ThumbnailStyleRows {
  picker(input: ThumbnailStyleInput): HTMLElement;
  details(input: ThumbnailStyleInput): HTMLElement[];
}

/** What the input is made with. */
export interface StyleInputHost {
  /** The scene as drawn now (a preview included). */
  scene(): ThumbnailScene;
  /** The design as committed. */
  committed(): Readonly<ThumbnailDesign>;
  /** Commits `design` as one step of the history named `label`. */
  commit(design: ThumbnailDesign, label: string): void;
}

/**
 * The style rows' input for the design as it is now. A design whose style is not installed is
 * drawn in the default style (`resolvedStyle`); a change of option or "Reset options" then acts
 * on the style it is drawn in, which the design takes on with it (the rows themselves show only
 * the note for such a style, so nothing calls them for it today).
 */
export function thumbnailStyleInput(host: StyleInputHost): ThumbnailStyleInput {
  const scene = host.scene();
  const resolved = resolvedStyle(scene);
  const withOptions = (
    style: StyleDefinition,
    options: ThumbnailDesign['options'],
    label: string,
  ) => host.commit(applyStyle(host.committed(), style.id, options), label);
  /** The style in use as it is drawn, with the options it is drawn with. */
  const drawn = () => {
    const now = resolvedStyle({ design: host.committed() });
    const style = currentStyles().get(now.styleId);
    return style === undefined
      ? null
      : { style, options: resolveOptions(style.options, now.options).values };
  };
  return {
    styleId: scene.design.styleId,
    options: scene.design.options,
    styles: currentStyles().stylesOf(THUMBNAIL_TYPE),
    thumb: (style) => thumbnailStyleTile(style, scene, style.id === resolved.styleId),
    onStyle: (styleId) => {
      const style = currentStyles().get(styleId);
      if (style !== undefined)
        withOptions(style, defaultOptions(style.options), 'Style of Thumbnail');
    },
    onInstalled: (pack) => {
      const style = currentStyles().get(pack.manifest.id);
      if (style !== undefined)
        withOptions(style, defaultOptions(style.options), 'Style of Thumbnail');
    },
    onOption: (key, value) => {
      const now = drawn();
      if (now !== null)
        withOptions(now.style, { ...now.options, [key]: value }, 'Option of Thumbnail');
    },
    onReset: () => {
      const now = drawn();
      if (now !== null)
        withOptions(now.style, defaultOptions(now.style.options), 'Reset options of Thumbnail');
    },
  };
}

/** The Properties of the style's row: the style's options and pack, under its name. */
export function styleContent(
  input: ThumbnailStyleInput,
  rows: ThumbnailStyleRows,
  name: string,
): HTMLElement[] {
  return [
    el('div', { class: 'studio-insp__head thumb-props__head' }, [
      el('span', { class: 'studio-insp__kind', text: 'Layer · Style (locked)' }),
      el('span', { class: 'thumb-props__style', text: name }),
      helpButton('thumbnail-editing'),
    ]),
    ...rows.details(input),
  ];
}
