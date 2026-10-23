/**
 * Source labels of library items: the source an item is listed under, with
 * a lock when it is read from an osu! folder (read-only), and fainter labels
 * for the other sources that hold the same item. A replay downloaded from the
 * osu! website is labelled API in place of Imported.
 */

import type { BeatmapSetInfo, LibrarySource, ReplayInfo } from '@ord/core';
import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import { SOURCE_LABELS, isReadOnlySource, itemSources } from './source-model.ts';
import type { FilterSource } from './source-model.ts';

/** The label of one source; `faint` for a source that also holds the item. */
export function sourceBadge(source: LibrarySource, faint = false): HTMLElement | null {
  if (!(source in SOURCE_LABELS)) return null;
  const label = SOURCE_LABELS[source as FilterSource];
  const readOnly = isReadOnlySource(source);
  const tip = faint
    ? `Also in ${source === 'imported' ? 'the imported files' : `osu! ${source}`}`
    : readOnly
      ? 'Read-only: from the osu! folder'
      : 'Imported into the app’s library';
  return el(
    'span',
    {
      class: `src src--${source}${faint ? ' src--faint' : ''}`,
      attrs: { 'data-source': source, 'data-tip': tip, ...(faint ? { 'data-also': '' } : {}) },
    },
    [readOnly ? icon('lock') : null, label],
  );
}

/** The labels of an item: its own source first, then the others that hold it too. */
export function itemBadges(item: Pick<BeatmapSetInfo, 'id' | 'alsoIn'>): HTMLElement[] {
  return itemSources(item)
    .map((source, index) => sourceBadge(source, index > 0))
    .filter((badge) => badge !== null);
}

/** The labels of a replay: as {@link itemBadges}, with API for one downloaded from the website. */
export function replayBadges(
  info: Pick<ReplayInfo, 'id' | 'alsoIn' | 'apiScoreId'>,
): HTMLElement[] {
  const badges = itemBadges(info);
  if (info.apiScoreId === undefined || badges[0]?.dataset.source !== 'imported') return badges;
  const api = el('span', {
    class: 'src src--api',
    text: 'API',
    attrs: { 'data-source': 'api', 'data-tip': 'Downloaded from the osu! website' },
  });
  return [api, ...badges.slice(1)];
}
