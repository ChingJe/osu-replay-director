/**
 * The property panel's rows for the look of an element of the layout: the thumbnails of the
 * styles of its type and the form of the style's options. Shared by the panel of an element
 * (selected on the monitor) and that of a clip of the element (selected on the timeline). Every
 * change is one step of the studio's history.
 */

import { isLeaderboardFilterKey, resolveStyle } from '@ord/core';
import type {
  OptionSpec,
  OptionValue,
  OptionValues,
  PlacedElement,
  StyleDefinition,
} from '@ord/core';
import { el } from '../../dom.ts';
import { boxOnStyleChange, drawnStylesOf } from '../../render/hud/hud-styles.ts';
import { describeStyleWarning } from '../../render/hud/hud.ts';
import { currentStyles } from '../../render/hud/pack/installed-packs.ts';
import { icon } from '../../ui/icons.ts';
import { showToast } from '../../ui/toast.ts';
import { importStylePack, removeStylePack } from '../style-packs.ts';
import { elementName, setOption, setStyle } from '../../project/layout-edit.ts';
import { commitVideoLoop } from '../../project/loop-link.ts';
import { optionRows } from '../../ui/options-form.ts';
import type { FileChooser } from '../../ui/options-form.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { styleThumb } from '../thumbs.ts';
import { packsFoldKey, packsOpenByDefault, pickerView, styleFoldKey } from '../style-fold.ts';
import type { StyleFolds } from '../style-fold.ts';
import { editLayout } from './edit-layout.ts';
import { leaderboardDataRows } from './leaderboard-data.ts';
import { actions, button, infoRow, problem, section, withTip } from './parts.ts';

/** The picker's button for the style `entry`. */
function styleButton(
  state: StudioState,
  element: PlacedElement,
  entry: StyleDefinition,
  name: string,
): HTMLElement {
  const button = el(
    'button',
    {
      class: 'studio-style',
      attrs: {
        type: 'button',
        'aria-pressed': String(entry.id === element.styleId),
        'data-style': entry.id,
      },
    },
    [styleThumb(element.type, entry.id), el('span', { text: entry.name })],
  );
  button.addEventListener('click', () => {
    if (entry.id === element.styleId) return;
    const box = boxOnStyleChange(element.styleId, entry.id);
    editLayout(state, `Style of ${name}`, (layout) => setStyle(layout, element.id, entry.id, box));
  });
  return button;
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

/** The "Style" heading with the "+" that installs a style pack for this element. */
function styleHeading(
  state: StudioState,
  element: PlacedElement,
  name: string,
  fold: HTMLElement,
): HTMLElement {
  const add = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'aria-label': 'Import style pack…',
      'data-tip': 'Import style pack… (.ordstyle)',
      'data-studio': 'import-style-pack',
    },
  });
  add.append(icon('plus'));
  add.addEventListener('click', () => {
    void importStylePack((pack) => {
      if (pack.manifest.type !== element.type) {
        showToast(`${pack.manifest.name} is a style for ${pack.manifest.type} elements.`);
        return;
      }
      // The element as it is now: the dialog was open while the layout could change.
      editLayout(state, `Style of ${name}`, (layout) => {
        const current = layout.elements.find((entry) => entry.id === element.id);
        if (current === undefined || current.type !== pack.manifest.type) return layout;
        return setStyle(
          layout,
          current.id,
          pack.manifest.id,
          boxOnStyleChange(current.styleId, pack.manifest.id),
        );
      });
    });
  });
  return el('div', { class: 'studio-sec studio-sec--tools' }, [fold, add]);
}

/**
 * The style picker: its heading, the tiles of the built-in styles, and the group of installed
 * packs. The picker and the group fold (see `style-fold.ts`); it draws itself again when one does.
 */
function stylePicker(
  state: StudioState,
  element: PlacedElement,
  name: string,
  styles: readonly StyleDefinition[],
  folds: StyleFolds,
): HTMLElement {
  const builtin = styles.filter((entry) => entry.pack === undefined);
  const packs = styles.filter((entry) => entry.pack !== undefined);
  const styleKey = styleFoldKey(element.type);
  const packsKey = packsFoldKey(element.type);
  const picker = el('div', { attrs: { 'data-studio': 'style-picker' } });
  const draw = (): void => {
    const styleOpen = folds.isOpen(styleKey, true);
    const packsOpen = folds.isOpen(packsKey, packsOpenByDefault(packs.length));
    const view = pickerView(
      builtin.map((entry) => entry.id),
      packs.map((entry) => entry.id),
      element.styleId,
      styleOpen,
      packsOpen,
    );
    const tiles = (list: readonly StyleDefinition[], shown: readonly string[], key: string) =>
      el(
        'div',
        { class: 'studio-styles', attrs: { 'data-studio': key } },
        list
          .filter((entry) => shown.includes(entry.id))
          .map((entry) => styleButton(state, element, entry, name)),
      );
    const styleFold = foldHeading('Style', 'fold-style', styleOpen, false);
    styleFold.addEventListener('click', () => {
      folds.setOpen(styleKey, !styleOpen);
      draw();
    });
    const parts = [styleHeading(state, element, name, styleFold)];
    if (view.builtin.length > 0) parts.push(tiles(builtin, view.builtin, 'styles'));
    if (view.packsHeading) {
      const packsFold = foldHeading('Installed packs', 'fold-style-packs', packsOpen, true);
      packsFold.addEventListener('click', () => {
        folds.setOpen(packsKey, !packsOpen);
        draw();
      });
      parts.push(packsFold);
    }
    if (view.packs.length > 0) parts.push(tiles(packs, view.packs, 'pack-styles'));
    picker.replaceChildren(...parts);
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
): HTMLElement[] {
  return optionGroups(schema, ungrouped).flatMap(([title, specs]) => [
    section(title),
    ...optionRows(specs, values, onChange, files, schema),
  ]);
}

/** What an installed pack says about itself, with the button that removes it. */
function packSection(state: StudioState, style: StyleDefinition): HTMLElement[] {
  const pack = style.pack;
  if (pack === undefined) return [];
  const remove = button(
    'Remove pack',
    'remove-style-pack',
    () => void removeStylePack(style.id, state.layout),
  );
  return [
    section('Pack'),
    infoRow('Id', style.id),
    infoRow('Version', pack.version),
    infoRow('Author', pack.author),
    infoRow('Licence', pack.license),
    ...pack.fonts.map((font) => infoRow('Font', `${font.family} (${font.license})`)),
    withTip(
      infoRow('Needs', style.needs.length === 0 ? 'nothing' : style.needs.join(', ')),
      'Worked out from the values and events the pack reads: what an export must load.',
    ),
    actions(remove),
  ];
}

/**
 * The style picker and the style's options of `element`; `folds` keeps what the picker has
 * folded. A leaderboard's data settings (its order and the mods filter) are drawn in a section
 * of their own (`replayMods`: what "Same as replay" lists). `skipFiles` leaves out the options
 * that choose a file (a clip's panel has its own row for replacing it).
 */
export function styleRows(
  state: StudioState,
  element: PlacedElement,
  files: FileChooser,
  folds: StyleFolds,
  replayMods: readonly string[],
  skipFiles = false,
): HTMLElement[] {
  const name = elementName(element);
  const styles = drawnStylesOf(element.type);
  const style = styles.find((entry) => entry.id === element.styleId);
  const parts: HTMLElement[] = [];
  if (styles.length > 0) {
    parts.push(stylePicker(state, element, name, styles, folds));
  }
  // A style the element names that is not installed: it is drawn in the type's default.
  const { warning } = resolveStyle(currentStyles(), element.type, element.styleId);
  if (warning !== null) parts.push(problem(describeStyleWarning(warning)));
  const ownsData = element.type === 'leaderboard' && style !== undefined;
  // The leaderboard's data settings have a section of their own.
  const schema: readonly OptionSpec[] =
    style === undefined
      ? []
      : style.options.filter(
          (spec) =>
            !(skipFiles && spec.kind === 'asset') &&
            !(ownsData && (spec.key === 'order' || isLeaderboardFilterKey(spec.key))),
        );
  if (ownsData) {
    parts.push(
      ...leaderboardDataRows(
        state,
        element,
        replayMods,
        style.options.some((spec) => spec.key === 'order'),
      ),
    );
  }
  if (style !== undefined && schema.length > 0) {
    parts.push(
      ...optionSections(
        schema,
        `${style.name} options`,
        element.options,
        (key, value) => {
          // A video's Loop and the Loop of its linked sound are one setting.
          if (element.type === 'video' && key === 'loop' && typeof value === 'boolean') {
            commitVideoLoop(state, element.id, value);
            return;
          }
          editLayout(state, `Option of ${name}`, (layout) =>
            setOption(layout, element.id, key, value),
          );
        },
        files,
      ),
    );
    if (style.pack !== undefined) {
      parts.push(
        actions(
          button('Reset options', 'reset-style-options', () =>
            editLayout(state, `Reset options of ${name}`, (layout) =>
              setStyle(layout, element.id, style.id, 'keep'),
            ),
          ),
        ),
      );
    }
  }
  if (style !== undefined) parts.push(...packSection(state, style));
  return parts;
}
