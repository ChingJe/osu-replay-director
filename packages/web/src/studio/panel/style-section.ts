/**
 * The property panel's rows for choosing and tuning a style, shared by everything that has one:
 * a HUD element (`element-rows.ts`) and a card (`scene-inspector.ts`). A section is the style
 * picker (the tiles of the built-in styles, the "Installed packs" group and the "+" that installs
 * a pack of this type), a note when the chosen style is not installed, the form of the style's
 * options, "Reset options" and the button that removes an installed pack (what a pack says about
 * itself is in the tip of its tile). What a change does (which history step, which part of the project) is the
 * caller's: the section only tells it.
 */

import { isOfferedIn, resolveStyle } from '@ord/core';
import { hasOptionsToReset, shapeOf, videoKindOf } from '@ord/core/edit';
import type {
  ComponentTheme,
  InstalledStylePack,
  OptionSpec,
  OptionValue,
  OptionValues,
  StyleDefinition,
  StyledType,
} from '@ord/core';
import { el } from '../../dom.ts';
import { describeStyleWarning } from '../../render/hud/hud.ts';
import { offeredStyles, otherVideoNote, shownDraftIds } from './offered-styles.ts';
import {
  currentStyles,
  installedPacksUnread,
  isDraftStyle,
  packSourceOf,
} from '../../render/pack/installed-packs.ts';
import type { FolderTarget } from '../../project/style-folder-target.ts';
import { LaterEdit, mayApply } from '../../project/later-edit.ts';
import { linksOf } from '../../project/style-links.ts';
import type { StyleLinks } from '../../project/style-links.ts';
import { attachDropdown } from '../../ui/dropdown.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import { icon } from '../../ui/icons.ts';
import { showToast } from '../../ui/toast.ts';
import { optionRows } from '../../ui/options-form.ts';
import type { ThemeOwner } from '../../ui/options-form.ts';
import type { FileChooser, RoleColours } from '../../ui/options-form.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { packsFoldKey, packsOpenByDefault, pickerView, styleFold } from '../style/style-fold.ts';
import type { StyleFolds } from '../style/style-fold.ts';
import { newFolderItem, openFolderItem } from '../style/style-folder-commands.ts';
import { folderRows } from '../style/style-folder-rows.ts';
import { importStylePack, removeStylePack } from '../style/style-packs.ts';
import { actions, button, problem, section, withFocusTip, withTip } from './parts.ts';
import { themeSection } from './theme-section.ts';
import type { ThemeSectionInput } from './theme-section.ts';

/** What a style section is made from and what it tells the caller. */
export interface StyleSectionInput {
  readonly state: StudioState;
  /** The element type or the scene whose styles are offered. */
  readonly type: StyledType;
  /** What a pack of a type styles, for the refusal of one of another type: `combo elements`, `the Results card`. */
  readonly describeType: (type: string) => string;
  /**
   * The style in use, and its option values (as stored: the form resolves them). Null for
   * several clips in different styles: no tile is selected and there are no options.
   */
  readonly styleId: string | null;
  readonly options: OptionValues;
  /** The options whose values differ between the clips shown (their fields are blank). */
  readonly mixed?: ReadonlySet<string>;
  /** The styles the picker offers, built-in ones first (the application draws them) and the installed packs'. */
  readonly styles: readonly StyleDefinition[];
  readonly folds: StyleFolds;
  readonly files: FileChooser;
  /** The picture of a style's tile; without it the picker is a plain list of names. */
  readonly thumb?: (style: StyleDefinition) => HTMLElement;
  /**
   * What the folder commands of the "+" menu act on (the clips, cards or thumbnail this section
   * is of); without it the menu only imports a pack.
   */
  readonly folder?: FolderTarget;
  /** A style was picked (not the one in use). */
  readonly onStyle: (styleId: string) => void;
  /** A pack of this type was installed from the "+": use it. */
  readonly onInstalled: (pack: InstalledStylePack) => void;
  readonly onOption: (key: string, value: OptionValue) => void;
  /** "Reset options" (shown where it has something to put back): the options back to their defaults. */
  readonly onReset: () => void;
  /** Options the caller shows elsewhere; they are left out of the form. */
  readonly hidden?: (spec: OptionSpec) => boolean;
  /** An option as the form shows it, for the caller to name what the style cannot. */
  readonly named?: (spec: OptionSpec) => OptionSpec;
  /** The line about a clip the preview could not draw (`notDrawnAt`); absent or null: none. */
  readonly undrawn?: string | null;
  /** Rows the caller puts between the note and the form for the style in use (the leaderboard's data). */
  readonly before?: (style: StyleDefinition) => HTMLElement[];
  /** Rows the caller puts after the form of the style's options (the clips' `Mod icons`). */
  readonly after?: (style: StyleDefinition) => HTMLElement[];
  /**
   * The theme whose colours the roles of the colour options stand for (the swatches show them):
   * the clip's own, or that of the first when several are shown.
   */
  readonly theme: Readonly<ComponentTheme>;
  /**
   * The Theme section of the clips' own themes (the themes shown, what their styles draw from and
   * what a change does), under the picker. Without it the section has none.
   */
  readonly themeSection?: Omit<ThemeSectionInput, 'folds' | 'owner'>;
}

/** The picker's button for the style `entry`. */
function styleButton(input: StyleSectionInput, entry: StyleDefinition): HTMLElement {
  const tile = el(
    'button',
    {
      class: input.thumb === undefined ? 'studio-style studio-style--plain' : 'studio-style',
      attrs: {
        type: 'button',
        'aria-pressed': String(entry.id === input.styleId),
        'data-style': entry.id,
        'data-focus-key': `style:${entry.id}`,
      },
    },
    [...(input.thumb === undefined ? [] : [input.thumb(entry)]), el('span', { text: entry.name })],
  );
  tile.addEventListener('click', () => {
    if (entry.id !== input.styleId) input.onStyle(entry.id);
  });
  return tile;
}

/** A heading with an arrow that folds what is under it; `name` is its `data-studio`. */
function foldHeading(label: string, name: string, open: boolean, sub: boolean): HTMLButtonElement {
  return el(
    'button',
    {
      class: `studio-sec studio-sec--fold${sub ? ' studio-sec--sub' : ''}`,
      attrs: { type: 'button', 'aria-expanded': String(open), 'data-studio': name },
    },
    [icon('chevron-down', 'sm'), el('span', { text: label })],
  );
}

/** The menu's item that imports a style pack file. */
function importItem(input: StyleSectionInput): DropdownItem {
  return {
    label: 'Import style pack…',
    icon: null,
    name: 'import-style-pack',
    run: () => {
      const work = new LaterEdit(input.state);
      void importStylePack(async (pack) => {
        if (pack.manifest.type !== input.type) {
          showToast(
            `${pack.manifest.name} is a style for ${input.describeType(pack.manifest.type)}.`,
          );
          return;
        }
        const style = currentStyles().get(pack.manifest.id);
        const video = videoKindOf(input.state.project.timeline);
        if (style !== undefined && !isOfferedIn(currentStyles(), style, video)) {
          showToast(`Installed ${pack.manifest.name}. ${otherVideoNote('It', style, video)}`);
          return;
        }
        if (await mayApply(work, pack.manifest.name, showToast, 'installed'))
          input.onInstalled(pack);
      });
    },
  };
}

/** The items of the "+" menu: import a pack, and (where the clips are followed) make or open a folder. */
function plusItems(input: StyleSectionInput, links: StyleLinks | null): DropdownItem[] {
  const items = [importItem(input)];
  if (links === null || input.folder === undefined) return items;
  const commands = {
    type: input.type,
    describeType: input.describeType,
    links,
    target: input.folder,
    styleId: input.styleId,
    video: videoKindOf(input.state.project.timeline),
  };
  // A video cannot be styled by a pack, so nothing of a folder is offered for it.
  const usable = input.type !== 'video';
  const make = newFolderItem(commands);
  items.push(
    { ...make, disabled: !usable || make.disabled === true },
    { ...openFolderItem(commands), disabled: !usable },
  );
  return items;
}

/** The "Style" heading with the "+" whose menu imports a style pack of this type or makes or opens a style folder. */
function styleHeading(
  input: StyleSectionInput,
  fold: HTMLElement,
  links: StyleLinks | null,
): HTMLElement {
  const add = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'aria-label': 'Add a style',
      'data-tip': 'Import a style pack, or make or open a style folder',
      'data-studio': 'style-menu',
    },
  });
  add.append(icon('plus'));
  attachDropdown(add, plusItems(input, links), 'style-menu');
  return el('div', { class: 'studio-sec studio-sec--tools' }, [fold, add]);
}

/**
 * The style picker: its heading, the tiles of the built-in styles, and the group of installed
 * packs, of those the project's shape of video takes and the one in use. The picker and the group
 * fold (see `style-fold.ts`); it draws itself again when one does.
 */
export function stylePicker(input: StyleSectionInput): HTMLElement {
  const { folds } = input;
  const links = input.folder === undefined ? null : linksOf(input.state);
  // The folder the style in use is a version of, if it is one of a folder of one style that is
  // watched (a folder of a whole look has its row in the Layouts tab).
  const found = input.styleId === null ? null : (links?.linkOf(input.styleId) ?? null);
  const folder = found?.kind === 'style' ? found : null;
  const video = videoKindOf(input.state.project.timeline);
  const registry = currentStyles();
  const styles = offeredStyles(
    input.styles,
    input.styleId,
    shownDraftIds(links?.states() ?? [], input.styleId),
    isDraftStyle,
  ).filter((entry) => entry.id === input.styleId || isOfferedIn(registry, entry, video));
  const isPack = (entry: StyleDefinition): boolean =>
    entry.pack !== undefined && !isDraftStyle(entry.id);
  const own = styles.filter((entry) => !isPack(entry));
  const installed = styles.filter(isPack);
  const fold = styleFold(input.type);
  const packsKey = packsFoldKey(input.type);
  const picker = el('div', {
    attrs: { 'data-studio': 'style-picker', 'data-prop': 'style', 'data-focus-key': 'style' },
  });
  const rows = [
    ...(installedPacksUnread() ? [problem('The installed style packs could not be read.')] : []),
    ...(links === null || folder === null ? [] : folderRows(links, input.state, folder)),
  ];
  // One style leaves nothing to choose: the heading stays, for the "+" that imports another and
  // for the tip about the style, and the tiles and folds go.
  if (styles.length === 1 && (input.styles.length === 1 || styles[0]!.id === input.styleId)) {
    const only = styles[0]!;
    const label = withFocusTip(el('span', { text: 'Style' }), aboutStyle(only), 'About this style');
    picker.append(styleHeading(input, label, links), ...rows);
    return picker;
  }
  const draw = (): void => {
    const styleOpen = folds.isOpen(fold.key, fold.open);
    const packsOpen = folds.isOpen(packsKey, packsOpenByDefault(installed.length));
    const tiles = (list: readonly StyleDefinition[], shownIds: readonly string[], key: string) =>
      el(
        'div',
        {
          class: input.thumb === undefined ? 'studio-styles studio-styles--list' : 'studio-styles',
          attrs: { 'data-studio': key },
        },
        list
          .filter((entry) => shownIds.includes(entry.id))
          .map((entry) => withTip(styleButton(input, entry), aboutStyle(entry))),
      );
    const styleFold = foldHeading('Style', 'fold-style', styleOpen, false);
    styleFold.addEventListener('click', () => {
      folds.setOpen(fold.key, !styleOpen);
      draw();
    });
    const parts = [styleHeading(input, styleFold, links)];
    const view = pickerView(
      own.map((entry) => entry.id),
      installed.map((entry) => entry.id),
      input.styleId ?? '',
      styleOpen,
      packsOpen,
    );
    if (view.builtin.length > 0) parts.push(tiles(own, view.builtin, 'styles'));
    if (view.packsHeading) {
      const packsFold = foldHeading('Installed packs', 'fold-style-packs', packsOpen, true);
      packsFold.addEventListener('click', () => {
        folds.setOpen(packsKey, !packsOpen);
        draw();
      });
      parts.push(packsFold);
    }
    if (view.packs.length > 0) parts.push(tiles(installed, view.packs, 'pack-styles'));
    picker.replaceChildren(...parts, ...rows);
  };
  draw();
  return picker;
}

/** `schema` by section title: options without a group under `ungrouped` first, then each group in order. */
export function optionGroups(
  schema: readonly OptionSpec[],
  ungrouped: string,
): [string, OptionSpec[]][] {
  const groups = new Map<string, OptionSpec[]>();
  for (const spec of schema) {
    const title = spec.group ?? ungrouped;
    const list = groups.get(title) ?? [];
    list.push(spec);
    groups.set(title, list);
  }
  return [...groups];
}

/** The options of `schema` in sections: those without a group first, then each group in turn. */
function optionSections(
  schema: readonly OptionSpec[],
  ungrouped: string,
  values: OptionValues,
  onChange: (key: string, value: OptionValue) => void,
  files: FileChooser,
  roles: RoleColours,
  mixed: ReadonlySet<string> | undefined,
  owner: ThemeOwner,
): HTMLElement[] {
  return optionGroups(schema, ungrouped).flatMap(([title, specs]) => [
    section(title),
    ...optionRows(specs, values, onChange, files, schema, roles, mixed, owner),
  ]);
}

/** What the theme's roles stand for: the swatches of the colour options show them. */
function roleColours({ accent, colours }: Readonly<ComponentTheme>): RoleColours {
  return { accent, text: colours.text, muted: colours.muted, surface: colours.surface };
}

/**
 * What a style says about itself, for a tip: its name, id, version, author, licence, the fonts
 * it brings and what it needs. The application's own styles are packs too, and say the same.
 */
function aboutStyle(style: StyleDefinition): string {
  const info = packSourceOf(style.id)?.manifest;
  const lines = [style.name, style.id];
  if (info !== undefined) {
    lines.push(`Version ${info.version}`, `Author ${info.author}`, `Licence ${info.license}`);
  }
  for (const font of style.pack?.fonts ?? []) lines.push(`Font ${font.family} (${font.license})`);
  lines.push(
    `Needs ${style.needs.length === 0 ? 'nothing' : style.needs.join(', ')} (worked out from the values and events the pack reads: what an export must load)`,
  );
  return lines.join(' · ');
}

/** The button that removes an installed pack (the application's own styles cannot be removed). */
function removePackRow(state: StudioState, style: StyleDefinition): HTMLElement[] {
  if (style.pack === undefined || isDraftStyle(style.id)) return [];
  return [
    actions(
      button(
        'Remove pack',
        'remove-style-pack',
        () =>
          void removeStylePack(style.id, {
            timeline: state.timeline,
            thumbnail: state.project.thumbnail,
          }),
      ),
    ),
  ];
}

/**
 * The rows under the picker: the note when the style is not installed, the caller's rows, the
 * options, "Reset options" and the button that removes an installed pack.
 */
export function styleDetails(input: StyleSectionInput): HTMLElement[] {
  const { styles } = input;
  const parts: HTMLElement[] = [];
  if (input.undrawn !== null && input.undrawn !== undefined) parts.push(problem(input.undrawn));
  if (input.styleId === null) return parts;
  const style = styles.find((entry) => entry.id === input.styleId);
  // A style that is not installed: it is drawn in the type's default.
  const { warning } = resolveStyle(currentStyles(), input.type, input.styleId, {
    options: input.options,
    shape: shapeOf(input.state.timeline),
  });
  if (warning !== null) parts.push(problem(describeStyleWarning(warning)));
  if (style === undefined) return parts;
  parts.push(...(input.before?.(style) ?? []));
  const schema = style.options
    .filter((spec) => input.hidden?.(spec) !== true)
    .map((spec) => input.named?.(spec) ?? spec);
  if (schema.length > 0) {
    parts.push(
      ...optionSections(
        schema,
        `${style.name} options`,
        input.options,
        input.onOption,
        input.files,
        roleColours(input.theme),
        input.mixed,
        input.type === 'thumbnail' ? 'thumbnail' : 'clip',
      ),
    );
    if (hasOptionsToReset(input.state.timeline, schema)) {
      parts.push(actions(button('Reset options', 'reset-style-options', input.onReset)));
    }
  }
  parts.push(...(input.after?.(style) ?? []));
  parts.push(...removePackRow(input.state, style));
  return parts;
}

/** The section's rows: picker, the Theme section (for clips that have a theme), then the details. */
export function styleSection(input: StyleSectionInput): HTMLElement[] {
  return [
    ...(input.styles.length > 0 ? [stylePicker(input)] : []),
    ...(input.themeSection === undefined
      ? []
      : [themeSection({ ...input.themeSection, owner: 'clips', folds: input.folds })]),
    ...styleDetails(input),
  ];
}
