/**
 * What the thumbnail workspace's style rows are made from (see `ThumbnailStyleInput`) and the
 * Properties of the style's own row. A change of style or option is one step of the history.
 */

import {
  themeResetItems,
  THUMBNAIL_TYPE,
  applyStyle,
  baseThemeOf,
  defaultOptions,
  keepingBoardData,
  keptOf,
  resolveOptions,
  switchThumbnailStyle,
  themeItemsUsedByThumbnail,
  withBuiltinTheme,
  withThemeItem,
  withThemeItemReset,
  withOption,
  withThemeReset,
} from '@ord/core';
import type {
  ComponentTheme,
  InstalledStylePack,
  OptionValue,
  StyleDefinition,
  ThemeItemId,
  ThumbnailDesign,
} from '@ord/core';
import { countryOptionRow } from '../ui/player-controls.ts';
import { el } from '../dom.ts';
import { helpButton } from '../help/help-button.ts';
import { planFolderUse } from '../project/style-folder-target.ts';
import type { FolderTarget } from '../project/style-folder-target.ts';
import { swapContext } from '../project/style-swap.ts';
import { currentStyles, isDraftStyle } from '../render/pack/installed-packs.ts';
import { NO_LETTER_FACTS, swapThumbnailStyle } from '@ord/core/edit';
import type { LetterFacts } from '@ord/core/edit';
import type { ThemeEdits } from '../ui/theme-edits.ts';
import type { ThumbnailScene } from './render.ts';
import { resolvedStyle, undrawnStyleLine } from './style-layer.ts';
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
  /** What the style menu's folder commands act on: the thumbnail's design. */
  readonly folder: FolderTarget;
  readonly onStyle: (styleId: string) => void;
  readonly onInstalled: (pack: InstalledStylePack) => void;
  readonly onOption: (key: string, value: OptionValue) => void;
  readonly onReset: () => void;
  /** The line about the style when the editor could not draw it (`undrawnStyleLine`); null: it drew. */
  readonly undrawn: string | null;
  /** The thumbnail's own theme: what the Theme section shows and how a change is made. */
  readonly themeSection: {
    readonly themes: readonly [Readonly<ComponentTheme>];
    /** The items its style draws from. */
    readonly used: ReadonlySet<ThemeItemId>;
    readonly letters: readonly [LetterFacts];
    readonly edits: ThemeEdits;
  };
}

/** What the Data tab's board rows (which scores the thumbnail's place is among) are made from. */
export interface ThumbnailBoardInput {
  /** The options of the thumbnail's style as the panel was drawn with. */
  readonly options: ThumbnailDesign['options'];
  /** The options as the project has them now (an edit is made from these). */
  readonly current: () => ThumbnailDesign['options'];
  /** Writes the options named, in one step of the history. */
  readonly write: (changes: readonly { key: string; value: OptionValue }[]) => void;
  /** The acronyms of the replay's mods. */
  readonly replayMods: readonly string[];
  /** Whether the thumbnail's style has the option. */
  readonly hasOption: (key: string) => boolean;
}

/** The style picker and the rows under it, and the board rows of the Data tab, made by the studio. */
export interface ThumbnailStyleRows {
  picker(input: ThumbnailStyleInput): HTMLElement;
  /** The Theme section of the thumbnail's own theme. */
  theme(input: ThumbnailStyleInput): HTMLElement;
  details(input: ThumbnailStyleInput): HTMLElement[];
  /** The "Data" section of the thumbnail's board: Order, Size and Mods, with the requests they take. */
  board(input: ThumbnailBoardInput): HTMLElement[];
}

/** What the input is made with. */
export interface StyleInputHost {
  /** The scene as drawn now (a preview included). */
  scene(): ThumbnailScene;
  /** The design as committed. */
  committed(): Readonly<ThumbnailDesign>;
  /** Commits `design` as one step of the history named `label`. */
  commit(design: ThumbnailDesign, label: string): void;
  /** Shows `design` as an edit in progress (a drag); `finish` ends it as one step, `cancel` takes it back. */
  preview(design: ThumbnailDesign): void;
  finish(label: string): void;
  cancel(): void;
  /** The acronyms of the replay's mods ("Same as replay" lists those). */
  replayMods(): readonly string[];
  /** The canvas the thumbnail is drawn on; null when there is none. */
  picture(): HTMLCanvasElement | null;
}

/**
 * What a change in the Theme section does to the thumbnail's theme: each is one step of the
 * history, named after the row and the thumbnail.
 */
function themeEditsOf(host: StyleInputHost): ThemeEdits {
  const withTheme = (theme: ComponentTheme): ThumbnailDesign => ({
    ...host.committed(),
    theme,
  });
  const theme = (): Readonly<ComponentTheme> => host.committed().theme;
  return {
    set: (item, value) =>
      host.commit(withTheme(withThemeItem(theme(), item, value)), `${item.label} of Thumbnail`),
    preview: (item, value) => host.preview(withTheme(withThemeItem(theme(), item, value))),
    finish: (item) => host.finish(`${item.label} of Thumbnail`),
    cancel: () => host.cancel(),
    setBase: (id) => host.commit(withTheme(withBuiltinTheme(id)), 'Theme of Thumbnail'),
    reset: (target) => {
      // A theme that is not based on a built-in theme has nothing to go back to.
      if (baseThemeOf(theme()) === undefined) return;
      if (target === null) {
        host.commit(withTheme(withThemeReset(theme())), 'Reset theme of Thumbnail');
        return;
      }
      const { items, label } = themeResetItems(target);
      const reset = items.reduce((now, item) => withThemeItemReset(now, item), theme());
      host.commit(withTheme(reset), `Reset ${label} of Thumbnail`);
    },
  };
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
  ) =>
    host.commit(
      applyStyle(host.committed(), style.id, keepingBoardData(options, host.committed().options)),
      label,
    );
  /** Changes to the style `styleId` when it is installed: one step of the history. */
  const switchStyle = (styleId: string) => {
    if (currentStyles().get(styleId) === undefined) return;
    host.commit(
      switchThumbnailStyle(host.committed(), styleId, currentStyles()),
      'Style of Thumbnail',
    );
  };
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
    folder: thumbnailFolderTarget(host),
    styles: currentStyles().stylesOf(THUMBNAIL_TYPE),
    undrawn: undrawnStyleLine(scene),
    themeSection: {
      themes: [scene.design.theme],
      used: themeItemsUsedByThumbnail(scene.design, currentStyles()),
      // No outline of the theme is drawn on a thumbnail.
      letters: [NO_LETTER_FACTS],
      edits: themeEditsOf(host),
    },
    thumb: (style) => thumbnailStyleTile(style, scene, style.id === resolved.styleId),
    onStyle: (styleId) => switchStyle(styleId),
    onInstalled: (pack) => switchStyle(pack.manifest.id),
    onOption: (key, value) => {
      const now = drawn();
      if (now === null) return;
      // The options it is drawn with are only the style's own: what the design keeps for other
      // versions of the style goes along, unless it is drawn in another style altogether.
      const design = host.committed();
      const held =
        now.style.id === design.styleId
          ? { ...keptOf(design.options), ...now.options }
          : now.options;
      withOptions(now.style, withOption(held, key, value), 'Option of Thumbnail');
    },
    onReset: () => {
      const now = drawn();
      if (now !== null)
        withOptions(now.style, defaultOptions(now.style.options), 'Reset options of Thumbnail');
    },
  };
}

/** The rows of the options the thumbnail's style puts under `Country`, greyed when `off`. */
export function thumbnailCountryRows(host: StyleInputHost, off: boolean): HTMLElement[] {
  const { onOption } = thumbnailStyleInput(host);
  const { styleId, options } = resolvedStyle(host.scene());
  const schema = currentStyles().get(styleId)?.options ?? [];
  const { values } = resolveOptions(schema, options);
  return schema
    .filter((spec) => spec.under === 'country')
    .map((spec) =>
      countryOptionRow({
        spec,
        schema,
        values,
        mixed: false,
        off,
        choose: (value) => onOption(spec.key, value),
      }),
    );
}

/** What the style menu's folder commands do to the thumbnail: its design is drawn in the folder's style. */
function thumbnailFolderTarget(host: StyleInputHost): FolderTarget {
  return {
    type: THUMBNAIL_TYPE,
    preview: (styleId) => {
      if (styleId === null) host.cancel();
      else host.preview(switchThumbnailStyle(host.committed(), styleId, currentStyles()));
    },
    use: (change) => {
      const design = host.committed();
      const plan = planFolderUse(design.styleId, change, isDraftStyle);
      if (plan.look === null && !plan.swap) return null;
      // A design that is not in the start is put in it first, with its theme, then in the draft.
      const first =
        plan.look === null ? design : switchThumbnailStyle(design, plan.look, currentStyles());
      host.commit(
        plan.swap ? swapThumbnailStyle(first, change.draft, swapContext()) : first,
        'Style of Thumbnail',
      );
      return null;
    },
    picture: () => host.picture(),
  };
}

/** The board rows' input for the design as it is now. */
export function thumbnailBoardInput(host: StyleInputHost): ThumbnailBoardInput {
  const design = host.committed();
  const style = currentStyles().get(resolvedStyle({ design }).styleId);
  return {
    options: design.options,
    current: () => host.committed().options,
    write: (changes) => {
      const now = host.committed();
      const options = { ...now.options };
      for (const { key, value } of changes) options[key] = value;
      host.commit({ ...now, options }, 'Data of Thumbnail');
    },
    replayMods: host.replayMods(),
    hasOption: (key) => style?.options.some((spec) => spec.key === key) === true,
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
    rows.theme(input),
    ...rows.details(input),
  ];
}
