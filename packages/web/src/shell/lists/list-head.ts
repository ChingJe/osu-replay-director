/**
 * The header above a list of the library screen. Above the beatmap sets: the sort (key and
 * direction), the count, the scan of the local osu! installations, the background computation
 * of star ratings and pp, and the read-only legend. Above the replays: the count and the legend.
 */

import type { PerformanceProgress } from '@ord/core';
import { el } from '../../dom.ts';
import { helpButton } from '../../help/help-button.ts';
import { BEATMAP_SORT_KEYS } from '../../library/query.ts';
import type { BeatmapSort, BeatmapSortKey } from '../../library/query.ts';
import { performanceText } from '../../messages.ts';
import { icon } from '../../ui/icons.ts';
import { Select } from '../../ui/select.ts';

const SORT_LABELS: Readonly<Record<BeatmapSortKey, string>> = {
  title: 'Title',
  artist: 'Artist',
  stars: 'Stars',
  added: 'Date added',
  played: 'Last played',
  replays: 'Replays',
};

export type ListHeadConfig =
  | {
      readonly list: 'beatmaps';
      /** The sort shown first. */
      readonly sort: BeatmapSort;
      /** The scan of the local installations (`SourcesBar.scanLabel`). */
      readonly scanLabel: HTMLElement;
      /** The user picked another sort. */
      onSort(sort: BeatmapSort): void;
    }
  | { readonly list: 'replays' };

/** The read-only legend: a lock means the item is in an osu! folder. */
function lockLegend(): HTMLElement {
  return el('span', { class: 'lock-legend' }, [
    icon('lock'),
    '= from osu! folder, read-only',
    helpButton('lock'),
  ]);
}

export class ListHead {
  readonly element: HTMLElement;
  private readonly countText: HTMLElement;
  /** The background computation of star ratings and pp, while it runs (beatmaps only). */
  private readonly ppText: HTMLElement | null = null;
  private readonly sortSelect: Select<BeatmapSortKey> | null = null;
  private readonly directionButton: HTMLButtonElement | null = null;
  private sort: BeatmapSort | null = null;

  constructor(config: ListHeadConfig) {
    if (config.list === 'replays') {
      this.countText = el('span', { class: 'list-count', attrs: { id: 'replay-count' } });
      this.element = el('div', { class: 'list-head' }, [
        this.countText,
        el('span', { class: 'toolbar__spacer' }),
        lockLegend(),
      ]);
      return;
    }
    this.sort = config.sort;
    this.ppText = el('span', {
      class: 'scan-text',
      attrs: { id: 'pp-progress', 'data-state': 'idle', 'aria-live': 'polite' },
    });
    const sortSelect = new Select<BeatmapSortKey>({
      label: 'Sort by',
      prefix: 'Sort',
      name: 'sort',
      small: true,
      options: BEATMAP_SORT_KEYS.map((key) => ({ value: key, label: SORT_LABELS[key] })),
      value: config.sort.key,
      onChange: (key) => {
        const direction = key === 'title' || key === 'artist' ? 'asc' : 'desc';
        config.onSort({ key, direction });
      },
    });
    this.sortSelect = sortSelect;
    const directionButton = el('button', {
      class: 'icon-btn icon-btn--sm',
      attrs: { type: 'button', 'data-action': 'sort-direction' },
    });
    directionButton.append(icon('arrow-up-down'));
    directionButton.addEventListener('click', () => {
      const { key, direction } = this.sort!;
      config.onSort({ key, direction: direction === 'asc' ? 'desc' : 'asc' });
    });
    this.directionButton = directionButton;
    this.countText = el('span', { class: 'list-count', attrs: { id: 'set-count' } });
    this.element = el('div', { class: 'list-head' }, [
      el('span', { class: 'list-head__sort' }, [sortSelect.element, directionButton]),
      this.countText,
      config.scanLabel,
      this.ppText,
      el('span', { class: 'toolbar__spacer' }),
      lockLegend(),
    ]);
  }

  /** Shows the list's count and, above the beatmap sets, `sort`. */
  update(count: string, sort?: BeatmapSort): void {
    this.countText.textContent = count;
    if (sort === undefined || this.sortSelect === null || this.directionButton === null) return;
    this.sort = sort;
    this.sortSelect.setValue(sort.key);
    this.directionButton.setAttribute(
      'aria-label',
      sort.direction === 'asc'
        ? 'Ascending: click for descending'
        : 'Descending: click for ascending',
    );
    this.directionButton.dataset.direction = sort.direction;
  }

  /** Shows the background computation of star ratings and pp (beatmaps only). */
  showPerformance(progress: PerformanceProgress): void {
    if (this.ppText === null) return;
    const running = progress.done < progress.total;
    this.ppText.dataset.state = running ? 'scanning' : 'idle';
    this.ppText.replaceChildren(
      ...(running
        ? [el('span', { class: 'spinner' }), el('span', { text: performanceText(progress) })]
        : []),
    );
  }

  dispose(): void {
    this.sortSelect?.destroy();
  }
}
