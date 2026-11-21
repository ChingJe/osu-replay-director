/**
 * The property panel's rows for the look of an element of the layout: the style section (the
 * thumbnails of the styles of its type and the form of the style's options; see
 * `style-section.ts`) with what editing the layout means for it. Shared by the panel of an
 * element (selected on the monitor) and that of a clip of the element (selected on the timeline).
 * Every change is one step of the studio's history.
 */

import { isLeaderboardFilterKey } from '@ord/core';
import type { PlacedElement } from '@ord/core';
import { boxOnStyleChange, drawnStylesOf } from '../../render/hud/hud-styles.ts';
import { elementName, setOption, setStyle } from '../../project/layout-edit.ts';
import { commitVideoLoop } from '../../project/loop-link.ts';
import type { FileChooser } from '../../ui/options-form.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { styleThumb } from '../thumbs.ts';
import type { StyleFolds } from '../style-fold.ts';
import { editLayout } from './edit-layout.ts';
import { leaderboardDataRows } from './leaderboard-data.ts';
import { styleSection } from './style-section.ts';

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
  const ownsData = element.type === 'leaderboard' && style !== undefined;
  return styleSection({
    state,
    type: element.type,
    describeType: (type) => `${type} elements`,
    styleId: element.styleId,
    options: element.options,
    styles,
    folds,
    files,
    thumb: (entry) => styleThumb(element.type, entry.id),
    onStyle: (styleId) => {
      const box = boxOnStyleChange(element.styleId, styleId);
      editLayout(state, `Style of ${name}`, (layout) => setStyle(layout, element.id, styleId, box));
    },
    onInstalled: (pack) => {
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
    },
    onOption: (key, value) => {
      // A video's Loop and the Loop of its linked sound are one setting.
      if (element.type === 'video' && key === 'loop' && typeof value === 'boolean') {
        commitVideoLoop(state, element.id, value);
        return;
      }
      editLayout(state, `Option of ${name}`, (layout) => setOption(layout, element.id, key, value));
    },
    onReset: () =>
      editLayout(state, `Reset options of ${name}`, (layout) =>
        setStyle(layout, element.id, element.styleId, 'keep'),
      ),
    // The leaderboard's data settings have a section of their own.
    hidden: (spec) =>
      (skipFiles && spec.kind === 'asset') ||
      (ownsData && (spec.key === 'order' || isLeaderboardFilterKey(spec.key))),
    before: (chosen) =>
      ownsData
        ? leaderboardDataRows(
            state,
            element,
            replayMods,
            chosen.options.some((spec) => spec.key === 'order'),
          )
        : [],
  });
}
