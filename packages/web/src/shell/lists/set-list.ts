/**
 * The beatmaps tab's list: one item per beatmap set, drawn as a compact row, a background
 * banner or a grid card depending on the list style (the markup is the same; the stylesheet
 * and the list's metrics differ). Difficulties are not listed here: the selected set's are in
 * the detail panel. While filtering, a set shows the dots of its matching difficulties only,
 * with "n of m".
 *
 * Only the items in view are in the DOM (`VirtualList`); their thumbnails load from the list's
 * centre outwards and fade in. In the banner style the list can curve like a carousel.
 */

import { el } from '../../dom.ts';
import { beatmapSetFileUrl } from '../../library/files.ts';
import type { IndexedDifficulty, IndexedSet } from '../../library/library-index.ts';
import type { SetMatch } from '../../library/query.ts';
import { arcOffset } from './list-layout.ts';
import { difficultyDots, replayCount } from './library-parts.ts';
import type { Selection } from '../screen/library-state.ts';
import { itemBadges } from './source-badges.ts';
import {
  ThumbnailCancelled,
  Thumbnails,
  coverBandHeight,
  decodeThumbnail,
  thumbnailDelay,
} from '../../library/thumbnails.ts';
import { libraryPictures } from '../../library/library-pictures.ts';
import { VirtualList } from './virtual-list-view.ts';

/** The background of a set: that of its first difficulty that names one, as an `ord://` URL. */
function setBackgroundUrl(set: IndexedSet): string | null {
  const background = set.difficulties.find((difficulty) => difficulty.info.background !== null);
  return background ? beatmapSetFileUrl(set.id, background.info.background!) : null;
}

/** The background shown for a difficulty: its own, else its set's (see `setBackgroundUrl`). */
export function difficultyBackgroundUrl(
  set: IndexedSet,
  difficulty: IndexedDifficulty,
): string | null {
  const own = difficulty.info.background;
  return own === null ? setBackgroundUrl(set) : beatmapSetFileUrl(set.id, own);
}

export interface SetListOptions {
  /** The scroll container (`#beatmap-sets`). */
  readonly element: HTMLElement;
  /** The set was clicked. */
  onSelect(setId: string): void;
  /** The set was double-clicked. */
  onPlay(setId: string): void;
  onScroll(scrollTop: number): void;
}

/** Widths thumbnails are decoded at are rounded up to this, so that few sizes are cached. */
const WIDTH_STEP = 64;

export class SetList {
  readonly list: VirtualList<SetMatch>;
  private readonly element: HTMLElement;
  private selection: Selection | null = null;
  private filtered = false;
  /** The list's size and the screen's density when the pictures in view were last asked for. */
  private thumbnailSizeKey = '';
  private readonly thumbnails = new Thumbnails<ImageBitmap>({
    cache: libraryPictures.scope(),
    decode: decodeThumbnail,
    release: (bitmap) => bitmap.close(),
  });
  /** The pending thumbnail of each rendered item, to cancel when it leaves the view. */
  private readonly loads = new Map<HTMLElement, AbortController>();

  constructor(options: SetListOptions) {
    this.element = options.element;
    this.list = new VirtualList<SetMatch>({
      element: options.element,
      key: (match) => match.set.id,
      create: (match) => this.create(match, options),
      update: (element, match) => this.update(element, match),
      onRendered: () => this.afterRender(),
      onScroll: (scrollTop) => options.onScroll(scrollTop),
    });
  }

  /** Shows `sets`; `filtered` when the filter is narrowing them (the items show "n of m"). */
  setSets(sets: readonly SetMatch[], filtered: boolean): void {
    this.filtered = filtered;
    this.list.setItems(sets);
    this.element.dataset.count = String(sets.length);
  }

  setSelection(selection: Selection | null): void {
    if (this.selection?.setId === selection?.setId) {
      this.selection = selection;
      return;
    }
    this.selection = selection;
    this.list.refresh();
    this.applyArc();
  }

  /**
   * Brings the selected set into view: centred in the banner style, unless `keep` (a restored
   * position), which only scrolls when the set is out of view.
   */
  revealSelection(keep = false): void {
    if (this.selection === null) return;
    const id = this.selection.setId;
    const index = this.list.all.findIndex((match) => match.set.id === id);
    if (index < 0) return;
    const banners = document.documentElement.dataset.listStyle === 'banners';
    this.list.reveal(index, banners && !keep ? 'centre' : 'nearest');
    this.applyArc();
  }

  /** The appearance changed: the metrics and thumbnail sizes may differ. */
  relayout(): void {
    for (const controller of this.loads.values()) controller.abort();
    this.loads.clear();
    for (const { element } of this.list.entries()) delete element.dataset.thumb;
    this.list.relayout();
  }

  /** Stops loading thumbnails and forgets the decoded ones (before the library moves). */
  stopLoading(): void {
    for (const controller of this.loads.values()) controller.abort();
    this.loads.clear();
    this.thumbnails.stop();
    for (const { element } of this.list.entries()) delete element.dataset.thumb;
  }

  dispose(): void {
    this.stopLoading();
    this.list.dispose();
  }

  private create(match: SetMatch, options: SetListOptions): HTMLElement {
    const { set } = match;
    const element = el(
      'div',
      {
        class: 'library-set',
        attrs: { role: 'option', 'data-set-id': set.id, 'aria-selected': 'false' },
      },
      [
        el('div', { class: 'library-set__in' }, [
          el('span', { class: 'library-set__art' }, [el('canvas')]),
          el('span', { class: 'library-set__shade' }),
          el('div', { class: 'library-set__body' }, [
            el('div', { class: 'library-set__title', text: set.info.title }),
            el('div', { class: 'library-set__artist', text: set.info.artist }),
            el('div', { class: 'library-set__meta' }),
          ]),
        ]),
        el('span', { class: 'corners', attrs: { 'aria-hidden': 'true' } }, [
          el('i'),
          el('i'),
          el('i'),
          el('i'),
        ]),
      ],
    );
    element.addEventListener('click', () => options.onSelect(set.id));
    element.addEventListener('dblclick', () => options.onPlay(set.id));
    return element;
  }

  private update(element: HTMLElement, match: SetMatch): void {
    const { set, matches } = match;
    // A relist may bring new details for a set that stays in view (its key is its id).
    element.querySelector('.library-set__title')!.textContent = set.info.title;
    element.querySelector('.library-set__artist')!.textContent = set.info.artist;
    element.title = `${set.info.artist} - ${set.info.title} (${set.info.creator})`;
    const url = setBackgroundUrl(set) ?? '';
    if (element.dataset.thumbUrl !== url) {
      if (element.dataset.thumbUrl !== undefined) this.forgetThumbnail(element);
      element.dataset.thumbUrl = url;
    }
    element.setAttribute('aria-selected', String(this.selection?.setId === set.id));
    const meta = element.querySelector<HTMLElement>('.library-set__meta')!;
    const shown = this.filtered ? matches : set.difficulties;
    const parts: (HTMLElement | null)[] = [
      difficultyDots(shown),
      this.filtered
        ? el('span', {
            class: 'match-count',
            text: `${matches.length} of ${set.difficulties.length}`,
            attrs: { 'data-field': 'matches' },
          })
        : null,
      replayCount(set.replayCount),
      el('span', { class: 'library-set__sources' }, itemBadges(set.info)),
    ];
    meta.replaceChildren(...parts.filter((part) => part !== null));
  }

  /** Drops an item's thumbnail (its set's background changed), so that it loads again. */
  private forgetThumbnail(element: HTMLElement): void {
    this.loads.get(element)?.abort();
    this.loads.delete(element);
    delete element.dataset.thumb;
    delete element.dataset.thumbLoading;
    const canvas = element.querySelector('canvas');
    canvas?.classList.remove('is-in', 'is-fading');
    if (canvas !== null) canvas.width = 0;
  }

  private afterRender(): void {
    const rendered = new Set<HTMLElement>();
    const box = this.element.getBoundingClientRect();
    const ratio = window.devicePixelRatio || 1;
    // The list got wider or narrower, or moved to a screen of another density: a picture cut to
    // the band of the old box does not fit the new one (a banner would show a stretched middle),
    // so those of the items in view are asked for again, at the new size.
    const sizeKey = `${this.element.clientWidth}x${this.element.clientHeight}@${ratio}`;
    if (sizeKey !== this.thumbnailSizeKey) {
      this.thumbnailSizeKey = sizeKey;
      for (const controller of this.loads.values()) controller.abort();
      this.loads.clear();
      for (const { element } of this.list.entries()) delete element.dataset.thumb;
    }
    for (const { element, item } of this.list.entries()) {
      rendered.add(element);
      if (element.dataset.thumb !== undefined || this.loads.has(element)) continue;
      const url = setBackgroundUrl(item.set);
      const canvas = element.querySelector('canvas')!;
      if (url === null) {
        element.dataset.thumb = 'none';
        continue;
      }
      const art = canvas.parentElement!;
      const width = Math.ceil((art.clientWidth * ratio) / WIDTH_STEP) * WIDTH_STEP || WIDTH_STEP;
      // Cut to what the box shows: a banner is a thin band of the picture.
      const height =
        art.clientWidth > 0 && art.clientHeight > 0
          ? coverBandHeight(width, { w: art.clientWidth, h: art.clientHeight })
          : undefined;
      const cached = this.thumbnails.cached(url, width, height);
      if (cached !== null) {
        draw(canvas, cached, false);
        element.dataset.thumb = 'ready';
        continue;
      }
      if (this.thumbnails.hasFailed(url, width, height)) {
        element.dataset.thumb = 'none';
        continue;
      }
      const rect = element.getBoundingClientRect();
      const delay = thumbnailDelay(rect.top + rect.height / 2, box.top, box.height);
      const controller = new AbortController();
      this.loads.set(element, controller);
      element.dataset.thumbLoading = '';
      this.thumbnails.request(url, width, delay, controller.signal, height).then(
        (bitmap) => {
          this.loads.delete(element);
          delete element.dataset.thumbLoading;
          draw(canvas, bitmap, true);
          element.dataset.thumb = 'ready';
        },
        (error: unknown) => {
          if (this.loads.get(element) === controller) this.loads.delete(element);
          delete element.dataset.thumbLoading;
          if (!(error instanceof ThumbnailCancelled)) element.dataset.thumb = 'none';
        },
      );
    }
    // Items that left the view no longer need their image.
    for (const [element, controller] of this.loads) {
      if (rendered.has(element)) continue;
      controller.abort();
      this.loads.delete(element);
    }
    this.applyArc();
  }

  /** The banner list's curve: each banner pushed right by its distance from the centre. */
  private applyArc(): void {
    const root = document.documentElement.dataset;
    const on = root.listStyle === 'banners' && root.arc === 'on';
    const half = this.element.clientHeight / 2;
    const top = this.element.scrollTop;
    for (const { element } of this.list.entries()) {
      if (!on) {
        element.style.removeProperty('--arc');
        continue;
      }
      const centre = element.offsetTop + element.offsetHeight / 2 - top - half;
      element.style.setProperty('--arc', `${arcOffset(centre, half).toFixed(1)}px`);
    }
  }
}

/** Draws a decoded thumbnail into an item's canvas; `fade` lets it fade in. */
function draw(canvas: HTMLCanvasElement, bitmap: ImageBitmap, fade: boolean): void {
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0);
  canvas.classList.toggle('is-fading', fade);
  canvas.classList.add('is-in');
}
