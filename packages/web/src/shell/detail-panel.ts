/**
 * The beatmaps tab's detail panel: the selected set's header (its background, title, artist,
 * sources, the song preview and the set's menu), the selected difficulty's numbers, every
 * difficulty of the set (those the filter does not match faded, still selectable), the play
 * buttons, and three tabs: the difficulty's local replays, the online leaderboard (from the
 * osu! API) and Auto's mods and cursor.
 */

import type { AutoCursorStyle, Beatmap } from '@ord/core';
import { el } from '../dom.ts';
import { beatmapSetFileUrl } from '../library/files.ts';
import type { IndexedDifficulty, IndexedReplay } from '../library/library-index.ts';
import type { SetMatch } from '../library/query.ts';
import type { AutoSettings } from '../prefs.ts';
import { attachDropdown, keepingOpenMenu } from '../ui/dropdown.ts';
import type { DropdownItem } from '../ui/dropdown.ts';
import { helpButton } from '../help/help-button.ts';
import { icon } from '../ui/icons.ts';
import { Select } from '../ui/select.ts';
import { renderAutoTab } from './auto-tab.ts';
import type { DifficultyLoader } from './difficulty-loader.ts';
import { autoModsLabel, difficultyStats } from './difficulty-stats.ts';
import type { DifficultyStats } from './difficulty-stats.ts';
import type { LeaderboardTab } from './leaderboard-tab.ts';
import {
  UNKNOWN,
  difficultyColour,
  difficultyDots,
  gradeBadge,
  replayCount,
  starBadge,
} from './library-parts.ts';
import { formatLength } from './library-model.ts';
import type { Selection } from './library-state.ts';
import { replayRows } from './replay-rows.ts';
import type { ReplayActions } from './replay-rows.ts';
import { difficultyBackgroundUrl } from './set-list.ts';
import type { PreviewPlayer } from './preview-audio.ts';
import { itemBadges } from './source-badges.ts';

type DetailTab = 'local' | 'online' | 'auto';

const CURSOR_STYLES: readonly { value: AutoCursorStyle; label: string }[] = [
  { value: 'natural', label: 'Natural' },
  { value: 'lazer', label: 'lazer' },
  { value: 'dancer', label: 'Dancer' },
];

export interface DetailPanelOptions extends ReplayActions {
  readonly preview: PreviewPlayer;
  readonly loader: DifficultyLoader;
  readonly leaderboard: LeaderboardTab;
  auto(): AutoSettings;
  onSelect(selection: Selection): void;
  /** Plays `difficulty` with Auto (null) or a replay. */
  onPlay(difficulty: IndexedDifficulty, replay: IndexedReplay | null): void;
  onAutoChange(auto: AutoSettings): void;
  /** The set's menu. */
  setMenu(match: SetMatch): DropdownItem[];
}

export class DetailPanel {
  readonly element: HTMLElement;
  private readonly options: DetailPanelOptions;
  private readonly scroller: HTMLElement;
  private tab: DetailTab = 'local';
  private match: SetMatch | null = null;
  private difficulty: IndexedDifficulty | null = null;
  private filtered = false;
  private cursorSelect: Select<AutoCursorStyle> | null = null;
  /** The header's image, kept while the background stays the same. */
  private image: { src: string; element: HTMLImageElement } | null = null;
  /** The selected difficulty's parsed file and numbers, once read (null when unreadable). */
  private loaded: { key: string; beatmap: Beatmap | null; stats: DifficultyStats | null } | null =
    null;

  constructor(options: DetailPanelOptions) {
    this.options = options;
    this.scroller = el('div', { class: 'detail__scroll' });
    this.element = el(
      'section',
      { class: 'detail', attrs: { id: 'detail', 'aria-label': 'Selected beatmap' } },
      [this.scroller],
    );
  }

  /**
   * Shows `difficulty` of `match` (null for nothing selected). `quiet` keeps the scroll
   * position (another difficulty of the same set, or the library listed again).
   */
  show(match: SetMatch | null, difficulty: IndexedDifficulty | null, filtered: boolean): void {
    const sameSet = match !== null && this.match?.set.id === match.set.id;
    const keep = sameSet ? this.scroller.scrollTop : 0;
    this.match = match;
    this.difficulty = difficulty;
    this.filtered = filtered;
    this.render(!sameSet);
    this.scroller.scrollTop = keep;
  }

  /** Auto's settings changed elsewhere (they show on the Auto button and tab). */
  refreshAuto(): void {
    this.render(false);
  }

  /** The osu! API was set up or removed: the leaderboard tab shows what it offers now. */
  refreshOnline(): void {
    if (this.tab === 'online') this.render(false);
  }

  /** The preview started or stopped. */
  setPreviewPlaying(playing: boolean): void {
    this.element.querySelector('[data-action="preview"]')?.classList.toggle('is-playing', playing);
  }

  dispose(): void {
    this.cursorSelect?.destroy();
  }

  private render(fresh: boolean): void {
    this.cursorSelect?.destroy();
    this.cursorSelect = null;
    const { match, difficulty } = this;
    // Only the online tab shown asks for a leaderboard: leaving it (or the selection) cancels one
    // that was waiting for the selection to rest.
    if (match === null || difficulty === null || this.tab !== 'online') {
      this.options.leaderboard.hide();
    }
    if (match === null || difficulty === null) {
      this.element.dataset.state = 'empty';
      this.scroller.replaceChildren(
        el('div', { class: 'fempty' }, [
          el('b', { text: 'Nothing selected' }),
          el('span', { text: 'Select a beatmap in the list.' }),
        ]),
      );
      return;
    }
    this.element.dataset.state = 'ready';
    this.element.dataset.setId = match.set.id;
    const keep = fresh ? 0 : this.scroller.scrollTop;
    keepingOpenMenu(this.scroller, () =>
      this.scroller.replaceChildren(
        this.top(match, difficulty, fresh),
        this.body(match, difficulty),
      ),
    );
    this.scroller.scrollTop = keep;
    this.loadStats(match, difficulty);
  }

  private top(match: SetMatch, difficulty: IndexedDifficulty, fresh: boolean): HTMLElement {
    const { set } = match;
    const background = difficultyBackgroundUrl(set, difficulty);
    const art = el('div', { class: 'detail__art' });
    if (background !== null) art.append(this.headerImage(background));
    const count = this.filtered
      ? `${match.matches.length} of ${set.difficulties.length} difficulties`
      : `${set.difficulties.length} ${set.difficulties.length === 1 ? 'difficulty' : 'difficulties'}`;
    const dots = (): HTMLElement =>
      difficultyDots(set.difficulties, this.filtered ? match.matches : null);
    const menuButton = el('button', {
      class: 'icon-btn icon-btn--sm detail__menu',
      attrs: { type: 'button', 'aria-label': 'Beatmap set actions', 'data-action': 'set-menu' },
    });
    menuButton.append(icon('ellipsis'));
    attachDropdown(menuButton, this.options.setMenu(match), `set:${set.id}`);
    const head = el('div', { class: 'detail__head' }, [
      art,
      el('div', { class: 'detail__shade' }),
      el('div', { class: 'detail__tcode', attrs: { 'aria-hidden': 'true' } }, [
        el('span', {}, [el('b', { text: 'LEN' }), formatLength(difficulty.info.lengthMs)]),
        el('span', {}, [
          el('b', { text: 'BPM' }),
          el('span', { text: mainBpm(difficulty, null), attrs: { 'data-field': 'tcode-bpm' } }),
        ]),
        el('span', {}, [el('b', { text: 'OBJ' }), String(difficulty.info.objectCount)]),
        el('span', {}, [el('b', { text: 'AR' }), String(difficulty.info.ar)]),
      ]),
      el('div', { class: 'detail__headline' }, [
        el('div', { class: 'detail__caps' }, [
          ...itemBadges(set.info),
          el('span', { class: 'cap', text: count }),
          dots(),
        ]),
        el('div', {
          class: 'detail__title',
          text: set.info.title,
          attrs: { 'data-field': 'title' },
        }),
        el('div', {
          class: 'detail__artist',
          text: `${set.info.artist} · mapped by ${set.info.creator}`,
        }),
        el('div', { class: 'detail__meta' }, [
          ...itemBadges(set.info),
          el('span', { text: '·' }),
          el('span', { text: count }),
          dots(),
        ]),
      ]),
      el('div', { class: 'detail__head-actions' }, [
        this.previewButton(match, difficulty),
        menuButton,
      ]),
    ]);
    const top = el('div', { class: fresh ? 'detail__top dfade' : 'detail__top' }, [
      head,
      el(
        'div',
        { class: 'detail__stats', attrs: { 'data-field': 'stats' } },
        statCells(difficulty, null),
      ),
      this.selected(difficulty),
    ]);
    return top;
  }

  /** The header's image of `url`, the same element while the URL stays (so it does not fade again). */
  private headerImage(url: string): HTMLImageElement {
    if (this.image?.src === url) return this.image.element;
    const image = el('img', { attrs: { alt: '', decoding: 'async' } });
    image.addEventListener('load', () => image.classList.add('is-in'), { once: true });
    image.addEventListener('error', () => image.remove(), { once: true });
    image.src = url;
    this.image = { src: url, element: image };
    return image;
  }

  private previewButton(match: SetMatch, difficulty: IndexedDifficulty): HTMLElement {
    const audio = difficulty.info.audio;
    const preview = el(
      'button',
      {
        class: 'preview',
        attrs: { type: 'button', 'data-action': 'preview', 'aria-label': 'Preview the song' },
      },
      [
        el('span', { class: 'preview__button' }, [icon('play', 'solid')]),
        el('span', { class: 'preview__bar' }, [el('i')]),
        el('span', { text: 'Preview' }),
      ],
    );
    preview.disabled = audio === null;
    preview.classList.toggle('is-playing', this.options.preview.playing);
    preview.addEventListener('click', () => {
      // The protocol finds the file case-insensitively, as stable names it.
      if (audio !== null) {
        this.options.preview.toggle(
          beatmapSetFileUrl(match.set.id, audio),
          difficulty.info.previewTime,
        );
      }
    });
    return preview;
  }

  private selected(difficulty: IndexedDifficulty): HTMLElement {
    const bars = (['cs', 'ar', 'od', 'hp'] as const).map((key) => {
      const value = difficulty.info[key];
      const fill = el('i');
      fill.style.setProperty('--w', `${Math.min(100, Math.max(0, value * 10))}%`);
      return el('div', { class: 'attr' }, [
        el('span', { class: 'attr__key', text: key.toUpperCase() }),
        el('span', { class: 'attr__bar' }, [fill]),
        el('span', { class: 'attr__value', text: String(Number(value.toFixed(1))) }),
      ]);
    });
    const attrs = el('div', { class: 'attrs' }, bars);
    attrs.style.setProperty('--sc', difficultyColour(difficulty));
    return el('div', { class: 'detail__selected' }, [
      starBadge(difficulty.starRating, true),
      el('div', { class: 'detail__selected-name' }, [
        el('div', {
          class: 'detail__version',
          text: difficulty.info.version,
          attrs: { 'data-field': 'version' },
        }),
        el('div', { class: 'faint', text: `mapped by ${difficulty.info.creator}` }),
      ]),
      attrs,
    ]);
  }

  private body(match: SetMatch, difficulty: IndexedDifficulty): HTMLElement {
    const { set } = match;
    const label = this.filtered
      ? `Difficulties · ${match.matches.length} of ${set.difficulties.length} match`
      : `Difficulties · ${String(set.difficulties.length).padStart(2, '0')}`;
    const rows = set.difficulties.map((entry, index) =>
      this.difficultyRow(match, entry, index, entry === difficulty),
    );
    const best = difficulty.replays[0] ?? null;
    const actions = el('div', { class: 'detail__actions' });
    if (best !== null) {
      const playBest = el(
        'button',
        {
          class: 'btn btn--primary btn--lg shbtn',
          attrs: { type: 'button', 'data-action': 'play-best' },
        },
        [icon('play', 'solid'), 'Play best replay'],
      );
      playBest.addEventListener('click', () => this.options.onPlay(difficulty, best));
      actions.append(playBest);
    }
    const mods = autoModsLabel(this.options.auto().mods);
    const playAuto = el(
      'button',
      {
        class: best === null ? 'btn btn--primary btn--lg shbtn' : 'btn btn--lg shbtn',
        attrs: { id: 'play-button', type: 'button', 'data-kbd': 'Enter' },
      },
      [
        icon('play', 'solid'),
        mods === '' ? 'Play with Auto' : `Play with Auto ${mods}`,
        el('span', { class: 'kbd', text: 'Enter' }),
      ],
    );
    playAuto.addEventListener('click', () => this.options.onPlay(difficulty, null));
    actions.append(playAuto);

    const tabs = el('div', { class: 'subtabs', attrs: { role: 'tablist' } }, [
      this.tabButton('local', 'Local replays', difficulty.replayCount),
      this.tabButton('online', 'Online leaderboard', null),
      this.tabButton('auto', 'Auto', null),
    ]);
    return el('div', { class: 'detail__body' }, [
      el('div', { class: 'sublabel', text: label }),
      el(
        'div',
        { class: 'difficulty-list', attrs: { role: 'listbox', 'aria-label': 'Difficulties' } },
        rows,
      ),
      actions,
      tabs,
      el(
        'div',
        { class: 'detail__tab', attrs: { 'data-tab': this.tab } },
        this.tabBody(difficulty),
      ),
    ]);
  }

  private difficultyRow(
    match: SetMatch,
    difficulty: IndexedDifficulty,
    index: number,
    selected: boolean,
  ): HTMLElement {
    const best = difficulty.replays[0];
    const row = el(
      'div',
      {
        class: 'difficulty-row',
        attrs: {
          role: 'option',
          tabindex: selected ? '0' : '-1',
          'aria-selected': String(selected),
          'data-set': match.set.id,
          'data-difficulty': difficulty.info.filename,
          'data-md5': difficulty.info.md5,
        },
      },
      [
        el('span', { class: 'difficulty-row__strip' }, [el('span', { class: 'ring' })]),
        el('span', { class: 'difficulty-row__no', text: String(index + 1).padStart(2, '0') }),
        el('span', { class: 'difficulty-row__grade' }, [best ? gradeBadge(best.grade) : null]),
        starBadge(difficulty.starRating),
        el('span', { class: 'difficulty-row__name', text: difficulty.info.version }),
        el('span', { class: 'difficulty-row__vals' }, [
          el('span', { text: formatLength(difficulty.info.lengthMs) }),
          el('span', { text: `AR ${Number(difficulty.info.ar.toFixed(1))}` }),
          el('span', { text: `CS ${Number(difficulty.info.cs.toFixed(1))}` }),
        ]),
        el('span', { class: 'difficulty-row__count' }, [replayCount(difficulty.replayCount)]),
        el('span', { class: 'corners', attrs: { 'aria-hidden': 'true' } }, [
          el('i'),
          el('i'),
          el('i'),
          el('i'),
        ]),
      ],
    );
    row.style.setProperty('--sc', difficultyColour(difficulty));
    if (this.filtered && !match.matches.includes(difficulty)) row.classList.add('is-dim');
    const selection = { setId: match.set.id, md5: difficulty.info.md5 };
    row.addEventListener('click', () => this.options.onSelect(selection));
    row.addEventListener('dblclick', () => this.options.onPlay(difficulty, null));
    return row;
  }

  private tabButton(tab: DetailTab, label: string, count: number | null): HTMLElement {
    const button = el(
      'button',
      {
        attrs: {
          type: 'button',
          role: 'tab',
          'aria-selected': String(this.tab === tab),
          'data-subtab': tab,
        },
      },
      [label, count === null ? null : el('span', { class: 'n', text: String(count) })],
    );
    button.addEventListener('click', () => {
      this.tab = tab;
      this.render(false);
    });
    return button;
  }

  private tabBody(difficulty: IndexedDifficulty): (HTMLElement | null)[] {
    if (this.tab === 'online') {
      this.options.leaderboard.show(difficulty);
      return [this.options.leaderboard.element];
    }
    if (this.tab === 'auto') {
      this.cursorSelect = new Select<AutoCursorStyle>({
        label: "Auto's cursor",
        prefix: 'Cursor',
        name: 'cursor',
        options: CURSOR_STYLES,
        value: this.options.auto().cursor.style,
        onChange: (style) => {
          const auto = this.options.auto();
          this.options.onAutoChange({ ...auto, cursor: { ...auto.cursor, style } });
        },
      });
      return [
        renderAutoTab({
          difficulty,
          auto: this.options.auto(),
          beatmap: this.loaded?.key === difficulty.key ? this.loaded.beatmap : null,
          cursor: this.cursorSelect.element,
          onChange: (auto) => this.options.onAutoChange(auto),
        }),
        el('div', { class: 'detail__help' }, [helpButton('auto-mods')]),
      ];
    }
    if (difficulty.replays.length === 0) {
      return [
        el('div', { class: 'empty-note' }, [
          el('b', { text: 'No replays of this difficulty yet' }),
          el('span', {
            text: 'Drop an .osr file on the window to import one, or play it with Auto.',
          }),
        ]),
      ];
    }
    return [
      replayRows(difficulty.replays, this.options, (replay) =>
        this.options.onPlay(difficulty, replay),
      ),
    ];
  }

  private loadStats(match: SetMatch, difficulty: IndexedDifficulty): void {
    const key = difficulty.key;
    if (this.loaded?.key === key) {
      this.fillStats(difficulty, this.loaded.stats);
      return;
    }
    this.loaded = { key, beatmap: null, stats: null };
    void this.options.loader.load(match.set.id, difficulty.info.filename).then(
      (beatmap) => {
        if (this.loaded?.key !== key) return;
        this.loaded = { key, beatmap, stats: beatmap === null ? null : difficultyStats(beatmap) };
        this.fillStats(difficulty, this.loaded.stats);
        if (this.tab === 'auto') this.render(false);
      },
      () => {
        // Stopped (the library is moving): the next render loads it again.
        if (this.loaded?.key === key) this.loaded = null;
      },
    );
  }

  private fillStats(difficulty: IndexedDifficulty, stats: DifficultyStats | null): void {
    this.element
      .querySelector('[data-field="stats"]')
      ?.replaceChildren(...statCells(difficulty, stats));
    const tcode = this.element.querySelector('[data-field="tcode-bpm"]');
    if (tcode) tcode.textContent = mainBpm(difficulty, stats);
  }
}

/** The main BPM: the library's, else the one read from the file; "—" while unknown. */
function mainBpm(difficulty: IndexedDifficulty, stats: DifficultyStats | null): string {
  const bpm = difficulty.bpm ?? stats?.bpmMain ?? null;
  return bpm === null ? UNKNOWN : String(Math.round(bpm));
}

function statCells(difficulty: IndexedDifficulty, stats: DifficultyStats | null): HTMLElement[] {
  const bpm = (): string => {
    if (stats === null || stats.bpmMin === null || stats.bpmMax === null) {
      return difficulty.bpm === null ? UNKNOWN : String(Math.round(difficulty.bpm));
    }
    const low = Math.round(stats.bpmMin);
    const high = Math.round(stats.bpmMax);
    return low === high ? String(low) : `${low}–${high}`;
  };
  const number = (value: number | undefined): string =>
    value === undefined ? UNKNOWN : value.toLocaleString('en-US');
  const cells: [string, string][] = [
    ['Length', formatLength(difficulty.info.lengthMs)],
    ['BPM', bpm()],
    ['Objects', difficulty.info.objectCount.toLocaleString('en-US')],
    ['Circles', number(stats?.circles)],
    ['Sliders', number(stats?.sliders)],
    ['Max combo', stats === null ? UNKNOWN : `${stats.maxCombo.toLocaleString('en-US')}x`],
  ];
  return cells.map(([key, value]) =>
    el('div', { attrs: { 'data-stat': key } }, [
      el('div', { class: 'stat__key', text: key }),
      el('div', { class: 'stat__value', text: value }),
    ]),
  );
}
