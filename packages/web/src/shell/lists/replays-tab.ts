/**
 * The replays tab: every replay of the library in a table that sorts by any column (click a
 * heading; again for the other direction), virtually scrolled, and the selected replay's panel:
 * its beatmap, grade, player, score, accuracy, combo, mods, pp, length (at the replay's speed),
 * game, the judgement counts, and the buttons to play it, show it in its folder and delete it.
 * A replay whose beatmap is not in the library shows the beatmap's MD5 (with a copy button)
 * instead, and with the osu! API set up a button that looks the beatmap up on the website.
 */

import { acronymsInWrittenOrder } from '@ord/core';
import { READING_REPLAYS } from '../screen/library-state.ts';
import { el } from '../../dom.ts';
import { beatmapSetFileUrl } from '../../library/files.ts';
import type { IndexedReplay } from '../../library/library-index.ts';
import type { ReplayResults, ReplaySort, ReplaySortKey } from '../../library/query.ts';
import { checkedImage } from '../../ui/checked-image.ts';
import { keepingOpenMenu } from '../../ui/dropdown.ts';
import { icon } from '../../ui/icons.ts';
import { showToast } from '../../ui/toast.ts';
import type { BeatmapLookup } from '../online/beatmap-lookup.ts';
import {
  UNKNOWN,
  formatAccuracyPercent,
  formatPp,
  gradeBadge,
  modBadges,
} from '../../ui/score-parts.ts';
import { failedNote, starBadge } from './library-parts.ts';
import { formatLength } from '../screen/library-model.ts';
import { formatReplayDate, playerLabel } from '../../library/replay-model.ts';
import { openReplayMenuOn, replayMenuButton } from './replay-rows.ts';
import type { ReplayActions } from './replay-rows.ts';
import { compactReplayBadges, replayBadges } from './source-badges.ts';
import { VirtualList } from './virtual-list-view.ts';
import { formatCount } from '../../text-format.ts';

export interface ReplaysTabOptions extends ReplayActions {
  readonly lookup: BeatmapLookup;
  onSelect(id: string): void;
  onPlay(replay: IndexedReplay): void;
  onOpenInStudio(replay: IndexedReplay): void;
  onSort(sort: ReplaySort): void;
  onScroll(scrollTop: number): void;
}

/** The table's columns: heading, sort key, class. `pp` shows only when some replay has one. */
const COLUMNS: readonly { label: string; key: ReplaySortKey; className: string }[] = [
  { label: 'Grade', key: 'grade', className: 'c-grade' },
  { label: 'Player', key: 'player', className: 'c-player' },
  { label: 'Beatmap [difficulty]', key: 'beatmap', className: 'c-beatmap' },
  { label: 'Stars', key: 'stars', className: 'c-stars' },
  { label: 'Mods', key: 'mods', className: 'c-mods' },
  { label: 'Acc', key: 'accuracy', className: 'c-acc r' },
  { label: 'Combo', key: 'combo', className: 'c-combo r' },
  { label: 'Miss', key: 'misses', className: 'c-miss r' },
  { label: 'pp', key: 'pp', className: 'c-pp r' },
  { label: 'Length', key: 'length', className: 'c-length r' },
  { label: 'Date', key: 'date', className: 'c-date' },
  { label: 'Source', key: 'source', className: 'c-source' },
];

/** The direction a column sorts in first: names A→Z, numbers and dates highest first. */
function firstDirection(key: ReplaySortKey): 'asc' | 'desc' {
  return key === 'player' || key === 'beatmap' || key === 'mods' || key === 'source'
    ? 'asc'
    : 'desc';
}

export class ReplaysTab {
  readonly element: HTMLElement;
  private readonly options: ReplaysTabOptions;
  private readonly head: HTMLElement;
  private readonly body: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly list: VirtualList<IndexedReplay>;
  private selected: string | null = null;
  private sort: ReplaySort | null = null;
  private results: ReplayResults | null = null;
  private reading = false;
  private withPp = false;
  /** The replay each rendered row shows; a relist brings new ones to fill the rows with. */
  private readonly shown = new WeakMap<HTMLElement, IndexedReplay>();

  constructor(options: ReplaysTabOptions) {
    this.options = options;
    this.head = el('div', { class: 'replay-table__head', attrs: { role: 'row' } });
    this.body = el('div', {
      class: 'replay-table__body',
      attrs: { id: 'replay-table', role: 'rowgroup', 'aria-label': 'Replays' },
    });
    this.panel = el('aside', { class: 'replay-panel', attrs: { id: 'replay-panel' } });
    this.element = el('div', { class: 'replays-view' }, [
      el('div', { class: 'replay-table', attrs: { role: 'table' } }, [this.head, this.body]),
      this.panel,
    ]);
    this.list = new VirtualList<IndexedReplay>({
      element: this.body,
      key: (replay) => replay.id,
      create: () => this.row(),
      update: (row, replay) => {
        if (this.shown.get(row) !== replay) this.fill(row, replay);
        row.setAttribute('aria-selected', String(replay.id === this.selected));
      },
      onScroll: (scrollTop) => options.onScroll(scrollTop),
    });
  }

  get scrollTop(): number {
    return this.list.scrollTop;
  }

  set scrollTop(value: number) {
    this.list.scrollTop = value;
  }

  /** `reading`: a source's replays are not read yet, so none listed does not mean none exist. */
  show(results: ReplayResults, sort: ReplaySort, selected: string | null, reading = false): void {
    this.reading = reading;
    this.results = results;
    this.sort = sort;
    this.selected = selected;
    const withPp = results.replays.some((replay) => replay.pp !== null);
    const changedColumns = withPp !== this.withPp;
    this.withPp = withPp;
    this.element.classList.toggle('has-pp', withPp);
    this.renderHead();
    if (changedColumns) this.list.setItems([]);
    this.list.setItems(results.replays);
    this.body.dataset.count = String(results.replays.length);
    this.renderPanel();
  }

  setSelection(id: string | null): void {
    this.selected = id;
    this.list.refresh();
    this.renderPanel();
  }

  revealSelection(): void {
    const index = this.results?.replays.findIndex((replay) => replay.id === this.selected) ?? -1;
    if (index >= 0) this.list.reveal(index);
  }

  relayout(): void {
    this.list.relayout();
  }

  /** Shows the selected replay's panel again (what it offers depends on the osu! API). */
  refreshPanel(): void {
    this.renderPanel();
  }

  dispose(): void {
    this.list.dispose();
  }

  private renderHead(): void {
    this.head.replaceChildren(
      ...COLUMNS.filter((column) => column.key !== 'pp' || this.withPp).map((column) => {
        const sorted = this.sort?.key === column.key;
        const heading = el(
          'button',
          {
            class: `${column.className}${sorted ? ' is-sorted' : ''}`,
            attrs: {
              type: 'button',
              role: 'columnheader',
              'data-sort': column.key,
              'aria-sort': sorted
                ? this.sort!.direction === 'asc'
                  ? 'ascending'
                  : 'descending'
                : 'none',
            },
          },
          [
            column.label,
            sorted ? icon(this.sort!.direction === 'asc' ? 'chevron-up' : 'chevron-down') : null,
          ],
        );
        heading.addEventListener('click', () => {
          const direction = sorted
            ? this.sort!.direction === 'asc'
              ? 'desc'
              : 'asc'
            : firstDirection(column.key);
          this.options.onSort({ key: column.key, direction });
        });
        return heading;
      }),
    );
  }

  /** An empty row; `fill` gives it its replay, again whenever the library is listed anew. */
  private row(): HTMLElement {
    const row = el('div', { class: 'replay-table__row', attrs: { role: 'row' } });
    row.addEventListener('click', () => {
      const replay = this.shown.get(row);
      if (replay !== undefined) this.options.onSelect(replay.id);
    });
    row.addEventListener('dblclick', () => {
      const replay = this.shown.get(row);
      if (replay !== undefined && replay.difficulty !== null) this.options.onPlay(replay);
    });
    openReplayMenuOn(row, this.options, () => this.shown.get(row));
    return row;
  }

  private fill(row: HTMLElement, replay: IndexedReplay): void {
    this.shown.set(row, replay);
    const { info } = replay;
    const difficulty = replay.difficulty;
    const set = difficulty?.setId;
    const beatmap =
      difficulty === null
        ? el('span', { class: 'c-beatmap is-unknown' }, [
            icon('triangle-alert'),
            '(Unknown beatmap)',
          ])
        : el('span', { class: 'c-beatmap' }, [
            el('span', { class: 'replay-table__title', text: difficulty.info.title }),
            el('i', { text: ` [${difficulty.info.version}]` }),
          ]);
    row.dataset.replay = replay.id;
    row.dataset.beatmapMd5 = info.beatmapMd5 ?? '';
    if (set === undefined) row.dataset.unknown = '';
    else delete row.dataset.unknown;
    row.replaceChildren(
      el('span', { class: 'c-grade' }, [gradeBadge(replay.grade)]),
      el('span', { class: 'c-player', text: playerLabel(info) }),
      beatmap,
      el('span', { class: 'c-stars' }, [
        difficulty === null ? UNKNOWN : starBadge(replay.starRating),
      ]),
      el('span', { class: 'c-mods' }, [modBadges(info.mods)]),
      el('span', { class: 'c-acc r', text: formatAccuracyPercent(replay.accuracy, info.client) }),
      el('span', { class: 'c-combo r', text: `${formatCount(info.maxCombo)}x` }),
      el('span', {
        class: `c-miss r${info.counts.miss > 0 ? ' bad' : ''}`,
        text: String(info.counts.miss),
      }),
      ...(this.withPp ? [el('span', { class: 'c-pp r', text: formatPp(replay.pp) })] : []),
      el('span', {
        class: 'c-length r',
        text: replay.lengthMs === null ? UNKNOWN : formatLength(replay.lengthMs),
      }),
      el('span', { class: 'c-date', text: formatReplayDate(info.timestamp) }),
      el('span', { class: 'c-source' }, compactReplayBadges(info)),
      el('span', { class: 'corners', attrs: { 'aria-hidden': 'true' } }, [
        el('i'),
        el('i'),
        el('i'),
        el('i'),
      ]),
    );
  }

  private renderPanel(): void {
    const replay = this.results?.replays.find((entry) => entry.id === this.selected) ?? null;
    if (replay === null) {
      this.panel.dataset.state = 'empty';
      if (this.reading && !this.results?.replays.length) {
        this.panel.replaceChildren(
          el('div', { class: 'fempty' }, [el('b', { text: READING_REPLAYS })]),
        );
        return;
      }
      this.panel.replaceChildren(
        el('div', { class: 'fempty' }, [
          el('b', { text: this.results?.replays.length ? 'Nothing selected' : 'No replays' }),
          el('span', {
            text: this.results?.replays.length
              ? 'Select a replay in the table.'
              : 'Import .osr files, or change the filters.',
          }),
        ]),
      );
      return;
    }
    this.panel.dataset.state = 'ready';
    this.panel.dataset.replay = replay.id;
    keepingOpenMenu(this.panel, () =>
      this.panel.replaceChildren(
        ...(replay.difficulty === null ? this.unknownPanel(replay) : this.replayPanel(replay)),
      ),
    );
  }

  private replayPanel(replay: IndexedReplay): HTMLElement[] {
    const { info } = replay;
    const difficulty = replay.difficulty!;
    const art = el('div', { class: 'detail__art' });
    if (difficulty.info.background !== null) {
      art.append(checkedImage(beatmapSetFileUrl(difficulty.setId, difficulty.info.background)));
    }
    const { n300, n100, n50, miss } = info.counts;
    const total = Math.max(1, n300 + n100 + n50 + miss);
    const judgement = (label: string, count: number, kind: string): HTMLElement => {
      const fill = el('i');
      fill.style.width = `${(count / total) * 100}%`;
      return el('div', { class: `judgement judgement--${kind}` }, [
        el('span', { class: 'judgement__label', text: label }),
        el('span', { class: 'judgement__bar' }, [fill]),
        el('span', { class: 'judgement__count', text: formatCount(count) }),
      ]);
    };
    const values: [string, string][] = [
      ['Score', formatCount(info.score)],
      ['Accuracy', formatAccuracyPercent(replay.accuracy, info.client)],
      ['Max combo', `${formatCount(info.maxCombo)}x`],
      [
        'Mods',
        acronymsInWrittenOrder(info.mods.map((mod) => mod.acronym))
          .filter((a) => a !== 'CL')
          .join(' ') || 'None',
      ],
      ...(replay.pp === null ? [] : ([['pp', formatPp(replay.pp)]] as [string, string][])),
      // At the replay's speed, as the Auto tab shows a length under its mods.
      ['Length', replay.lengthMs === null ? UNKNOWN : formatLength(replay.lengthMs)],
      ['Game', `osu! ${info.client}`],
    ];
    const play = el(
      'button',
      {
        class: 'btn btn--primary btn--lg shbtn',
        attrs: { type: 'button', 'data-action': 'play-replay' },
      },
      [icon('play', 'solid'), 'Play'],
    );
    play.addEventListener('click', () => this.options.onPlay(replay));
    const studio = el(
      'button',
      {
        class: 'btn btn--lg shbtn',
        attrs: {
          type: 'button',
          'data-action': 'open-replay-in-studio',
          ...(replay.difficulty === null ? { disabled: '' } : {}),
          'data-tip': 'Play it with the studio open, on the 16:9 version you edited last',
        },
      },
      [icon('film'), 'Open in studio'],
    );
    studio.addEventListener('click', () => this.options.onOpenInStudio(replay));
    return [
      el('div', { class: 'replay-panel__head' }, [
        art,
        el('div', { class: 'detail__shade' }),
        el('div', { class: 'replay-panel__title' }, [
          el('div', { class: 'detail__title', text: difficulty.info.title }),
          el('div', {
            class: 'detail__artist',
            text: `[${difficulty.info.version}] · ${difficulty.info.artist}`,
          }),
        ]),
      ]),
      el('div', { class: 'replay-panel__body dfade' }, [
        el('div', { class: 'replay-panel__who' }, [
          gradeBadge(replay.grade, true),
          el('div', {}, [
            el('b', { text: playerLabel(info) }),
            el('span', { class: 'faint', text: `${formatReplayDate(info.timestamp)} · ` }),
            ...replayBadges(info),
            failedNote(replay),
          ]),
          el('span', { class: 'toolbar__spacer' }),
          starBadge(replay.starRating),
        ]),
        el(
          'div',
          { class: 'kv' },
          values.map(([key, value]) =>
            el('div', { attrs: { 'data-value': key } }, [
              el('div', { class: 'kv__key', text: key }),
              el('div', { class: 'kv__value', text: value }),
            ]),
          ),
        ),
        el('div', { class: 'judgements' }, [
          judgement('300', n300, '300'),
          judgement('100', n100, '100'),
          judgement('50', n50, '50'),
          judgement('Miss', miss, 'miss'),
        ]),
        el('div', { class: 'btnrow' }, [play, studio, replayMenuButton(replay, this.options)]),
      ]),
    ];
  }

  private unknownPanel(replay: IndexedReplay): HTMLElement[] {
    const { info } = replay;
    const md5 = info.beatmapMd5 ?? 'unknown';
    const copy = el(
      'button',
      { class: 'btn btn--sm', attrs: { type: 'button', 'data-action': 'copy-md5' } },
      [icon('copy'), 'Copy'],
    );
    copy.disabled = info.beatmapMd5 === null;
    copy.addEventListener('click', () => {
      navigator.clipboard.writeText(md5).then(
        () => showToast('The MD5 is copied.', 'success'),
        () => showToast('The MD5 could not be copied.', 'error'),
      );
    });
    return [
      el('div', { class: 'replay-panel__head replay-panel__head--unknown' }, [
        el('div', { class: 'replay-panel__title' }, [
          el('div', { class: 'detail__title', text: '(Unknown beatmap)' }),
          el('div', {
            class: 'detail__artist',
            text: `${playerLabel(info)} · ${formatReplayDate(info.timestamp)}`,
          }),
        ]),
      ]),
      el('div', { class: 'replay-panel__body', attrs: { id: 'unmatched-replay' } }, [
        el('div', { class: 'missing-note' }, [
          el('b', {}, [icon('triangle-alert'), 'Beatmap missing']),
          el('p', {
            text: 'No difficulty in the library has this MD5. Import the beatmap (the exact version the replay was played on, for example by dropping its .osz on the window) to play the replay.',
          }),
          el('div', { class: 'missing-note__md5' }, [
            el('code', { class: 'mono', text: md5, attrs: { 'data-field': 'md5' } }),
            copy,
          ]),
          el('p', { class: 'faint', text: info.fileName, attrs: { 'data-field': 'file' } }),
          info.beatmapMd5 === null ? null : this.options.lookup.element(info.beatmapMd5),
        ]),
        el('div', { class: 'replay-panel__who' }, [
          gradeBadge(replay.grade, true),
          el('div', {}, [
            el('b', { text: playerLabel(info) }),
            ...replayBadges(info),
            failedNote(replay),
          ]),
        ]),
        el('div', { class: 'btnrow' }, [replayMenuButton(replay, this.options)]),
      ]),
    ];
  }
}
