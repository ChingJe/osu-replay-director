/**
 * The filter panel, which floats over the list under the Filters button, and the row of
 * removable chips under the search bar. Both edit the screen's one filter (as does the search
 * box): the panel's ranges (star rating, AR, CS, OD, HP, length, BPM) are two-thumbed sliders
 * whose ends mean "no bound"; then the difficulty name, the sources (with their counts), the
 * game a replay was recorded with, the date, and per tab "only beatmaps with replays" or the
 * mods and the player.
 *
 * The panel is built when it opens (and when the tab changes) and only updated in place while
 * it is open, so that a thumb being dragged or a field being typed in keeps going.
 */

import { acronymsInWrittenOrder } from '@ord/core';
import { el } from '../../dom.ts';
import {
  BEATMAP_SOURCES,
  MOD_FILTER_ACRONYMS,
  RANGE_KEYS,
  RANGE_SPECS,
} from '../../library/filter.ts';
import type {
  BeatmapSource,
  ClientFilter,
  DatePreset,
  LibraryFilter,
  LibraryTab,
  RangeFilter,
  RangeKey,
} from '../../library/filter.ts';
import type { LibraryIndex } from '../../library/library-index.ts';
import { closeWhenLeft } from '../../ui/dismiss.ts';
import { helpButton } from '../../help/help-button.ts';
import { icon } from '../../ui/icons.ts';
import { Select } from '../../ui/select.ts';
import { onSlider } from '../../ui/slider-press.ts';
import {
  conditionChips,
  formatRangeValue,
  rangeFromSlider,
  rangeLabel,
  sliderPositions,
  toggleModFilter,
  withRange,
} from './library-state.ts';
import type { FilterConditionId } from '../../library/filter.ts';
import { formatCount } from '../../text-format.ts';

const SOURCE_LABELS: Readonly<Record<BeatmapSource, string>> = {
  stable: 'stable',
  lazer: 'lazer',
  imported: 'Imported',
};

const DATE_OPTIONS: readonly { value: DatePreset; label: string }[] = [
  { value: 'd7', label: 'Last 7 days' },
  { value: 'd30', label: 'Last 30 days' },
  { value: 'd90', label: 'Last 90 days' },
  { value: 'all', label: 'All time' },
];

const CLIENT_OPTIONS: readonly { value: ClientFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'stable', label: 'stable' },
  { value: 'lazer', label: 'lazer' },
];

/** The player menu's value for "any player". */
const ANY_PLAYER = '\u0000any';

export interface FilterPanelOptions {
  /** The Filters button: a press on it is not "outside" the panel. */
  readonly button: HTMLElement;
  /** The filter is to change to this. */
  onChange(filter: LibraryFilter): void;
  /** Reset: no conditions and no text. */
  onReset(): void;
  /** The panel opened or closed. */
  onToggle(open: boolean): void;
}

/** A group of buttons of which one is on (a segmented control). */
function segments<T extends string>(
  name: string,
  options: readonly { value: T; label: string }[],
  onPick: (value: T) => void,
): HTMLElement {
  const group = el('div', { class: 'fseg', attrs: { role: 'radiogroup', 'data-fseg': name } });
  for (const option of options) {
    const button = el('button', {
      text: option.label,
      attrs: { type: 'button', role: 'radio', 'data-value': option.value, 'aria-checked': 'false' },
    });
    button.addEventListener('click', () => onPick(option.value));
    group.append(button);
  }
  return group;
}

function setSegment(group: Element | null, value: string): void {
  for (const button of group?.querySelectorAll<HTMLElement>('[data-value]') ?? []) {
    button.setAttribute('aria-checked', String(button.dataset.value === value));
  }
}

export class FilterPanel {
  readonly element: HTMLElement;
  private readonly options: FilterPanelOptions;
  private filter: LibraryFilter | null = null;
  private tab: LibraryTab = 'beatmaps';
  private index: LibraryIndex | null = null;
  private builtFor: string | null = null;
  private dismiss: AbortController | null = null;
  private player: Select<string> | null = null;

  constructor(options: FilterPanelOptions) {
    this.options = options;
    this.element = el('div', {
      class: 'filter-panel',
      attrs: {
        id: 'filter-panel',
        role: 'region',
        'aria-label': 'Filters',
        tabindex: '-1',
        hidden: '',
      },
    });
    this.element.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      this.close();
      this.options.button.focus();
    });
  }

  get isOpen(): boolean {
    return !this.element.hidden;
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  open(): void {
    if (this.isOpen) return;
    this.element.hidden = false;
    this.builtFor = null;
    this.render();
    this.dismiss = new AbortController();
    closeWhenLeft(
      (target) =>
        this.element.contains(target) ||
        this.options.button.contains(target) ||
        // The menus of its selects are put in the body.
        (target instanceof Element && target.closest('.menu') !== null),
      (cause) => {
        if (cause === 'pointer') this.close();
      },
      this.dismiss.signal,
    );
    this.options.onToggle(true);
  }

  close(): void {
    if (!this.isOpen) return;
    this.element.hidden = true;
    this.dismiss?.abort();
    this.dismiss = null;
    this.player?.destroy();
    this.player = null;
    this.element.replaceChildren();
    this.builtFor = null;
    this.options.onToggle(false);
  }

  /** The filter, the tab or the library changed. */
  update(filter: LibraryFilter, tab: LibraryTab, index: LibraryIndex): void {
    this.filter = filter;
    this.tab = tab;
    this.index = index;
    if (this.isOpen) this.render();
  }

  dispose(): void {
    this.close();
  }

  private change(filter: LibraryFilter): void {
    this.filter = filter;
    this.options.onChange(filter);
  }

  private render(): void {
    const filter = this.filter;
    if (filter === null) return;
    const shape = `${this.tab}\n${this.index?.players.map((player) => player.name).join('\n')}`;
    if (this.builtFor !== shape) {
      this.builtFor = shape;
      this.build();
    }
    this.sync(filter);
  }

  private build(): void {
    this.player?.destroy();
    this.player = null;
    const replays = this.tab === 'replays';
    const ranges = RANGE_KEYS.map((key) => this.rangeGroup(key));
    const name = el('input', {
      class: 'ftext',
      attrs: {
        type: 'text',
        placeholder: 'e.g. insane, extra',
        'data-field': 'difficulty-name',
        spellcheck: 'false',
      },
    });
    name.addEventListener('input', () => {
      if (this.filter) this.change({ ...this.filter, difficultyName: name.value.trim() });
    });
    const sources = el(
      'div',
      { class: 'fsources', attrs: { role: 'group', 'aria-label': 'Sources' } },
      BEATMAP_SOURCES.map((source) => {
        const dot = el('span', { class: 'dot' });
        dot.style.setProperty('--dc', `var(--color-src-${source})`);
        const chip = el(
          'button',
          {
            class: 'chip',
            attrs: { type: 'button', 'aria-pressed': 'false', 'data-source-chip': source },
          },
          [dot, SOURCE_LABELS[source], el('b', { text: '0' })],
        );
        chip.addEventListener('click', () => {
          if (!this.filter) return;
          const on = this.filter.sources.includes(source);
          const next = on
            ? this.filter.sources.filter((entry) => entry !== source)
            : BEATMAP_SOURCES.filter(
                (entry) => entry === source || this.filter!.sources.includes(entry),
              );
          this.change({ ...this.filter, sources: next });
        });
        return chip;
      }),
    );
    const group = (label: string, content: HTMLElement, extra?: HTMLElement | null): HTMLElement =>
      el('div', { class: 'fg' }, [
        el('div', { class: 'fh' }, [el('span', { text: label }), extra ?? null]),
        content,
      ]);
    const row: HTMLElement[] = [
      group('Source', sources, helpButton('sources')),
      group(
        replays ? 'Date played' : 'Date added',
        segments(
          'date',
          DATE_OPTIONS,
          (date) => this.filter && this.change({ ...this.filter, date }),
        ),
      ),
    ];
    if (replays) {
      row.push(
        group(
          'Game',
          segments(
            'client',
            CLIENT_OPTIONS,
            (client) => this.filter && this.change({ ...this.filter, client }),
          ),
        ),
        group(
          'Mods',
          el(
            'div',
            { class: 'fmods' },
            acronymsInWrittenOrder(MOD_FILTER_ACRONYMS).map((acronym) => {
              const button = el('button', {
                class: `fmod mod mod--${acronym}`,
                text: acronym,
                attrs: { type: 'button', 'aria-pressed': 'false', 'data-mod': acronym },
              });
              button.addEventListener('click', () => {
                if (this.filter)
                  this.change({ ...this.filter, mods: toggleModFilter(this.filter.mods, acronym) });
              });
              return button;
            }),
          ),
          el('small', { text: 'must include all selected' }),
        ),
      );
      const players = this.index?.players ?? [];
      this.player = new Select<string>({
        label: 'Player',
        name: 'player-filter',
        small: true,
        options: [
          { value: ANY_PLAYER, label: 'All players' },
          ...players.map((player) => ({
            value: player.name,
            label: `${player.name} (${player.count})`,
          })),
        ],
        value: this.filter?.player ?? ANY_PLAYER,
        onChange: (value) =>
          this.filter &&
          this.change({ ...this.filter, player: value === ANY_PLAYER ? null : value }),
      });
      row.push(group('Player', this.player.element));
    } else {
      const only = el('input', { attrs: { type: 'checkbox', 'data-field': 'only-with-replays' } });
      only.addEventListener(
        'change',
        () => this.filter && this.change({ ...this.filter, onlyWithReplays: only.checked }),
      );
      row.push(el('label', { class: 'fg fck' }, [only, 'Only beatmaps with replays']));
    }
    const reset = el('button', {
      class: 'btn btn--sm',
      text: 'Reset',
      attrs: { type: 'button', 'data-action': 'reset-filters' },
    });
    reset.addEventListener('click', () => this.options.onReset());
    this.element.replaceChildren(
      el('div', { class: 'fgrid' }, [...ranges, group('Difficulty name', name)]),
      el('div', { class: 'frow' }, [
        ...row,
        el('span', { class: 'toolbar__spacer' }),
        el('div', { class: 'fg fend' }, [
          el('span', { class: 'fhint', text: 'Conditions also work in the search box.' }),
          helpButton('search-syntax'),
          reset,
        ]),
      ]),
    );
  }

  private rangeGroup(key: RangeKey): HTMLElement {
    const spec = RANGE_SPECS[key];
    const thumb = (end: 'lo' | 'hi'): HTMLInputElement =>
      el('input', {
        class: end,
        attrs: {
          type: 'range',
          min: String(spec.min),
          max: String(spec.max),
          step: String(spec.step),
          'aria-label': `${spec.label} ${end === 'lo' ? 'minimum' : 'maximum'}`,
        },
      });
    const low = thumb('lo');
    const high = thumb('hi');
    const onInput = (): void => {
      if (!this.filter) return;
      this.change(
        withRange(this.filter, key, rangeFromSlider(key, Number(low.value), Number(high.value))),
      );
    };
    for (const input of [low, high]) {
      let before: RangeFilter | null = null;
      input.addEventListener('pointerdown', () => (before = this.filter?.ranges[key] ?? null));
      const takeBack = (): void => {
        if (this.filter && before) this.change(withRange(this.filter, key, before));
      };
      onSlider(input, { move: onInput, takeBack, drop: takeBack });
    }
    const plus = spec.openEnded ? '+' : '';
    return el(
      'div',
      { class: `fg fr${key === 'stars' ? ' fr--stars' : ''}`, attrs: { 'data-range': key } },
      [
        el('div', { class: 'fh' }, [el('span', { text: spec.label }), el('output')]),
        el('div', { class: 'dual' }, [
          el('div', { class: 'dual__track' }),
          el('div', { class: 'dual__fill' }),
          low,
          high,
        ]),
        el('div', { class: 'ends' }, [
          el('span', { text: formatRangeValue(key, spec.min) }),
          el('span', { text: `${formatRangeValue(key, spec.max)}${plus}` }),
        ]),
      ],
    );
  }

  private sync(filter: LibraryFilter): void {
    for (const key of RANGE_KEYS) {
      const group = this.element.querySelector<HTMLElement>(`[data-range="${key}"]`);
      if (!group) continue;
      const spec = RANGE_SPECS[key];
      const range = filter.ranges[key];
      const [low, high] = sliderPositions(key, range);
      const inputs = group.querySelectorAll<HTMLInputElement>('input');
      const [lowInput, highInput] = [inputs[0]!, inputs[1]!];
      // While a thumb is dragged the thumbs stay where they are (they may cross: the range
      // takes the lower as its minimum); otherwise they show the range.
      const dragging = document.activeElement === lowInput || document.activeElement === highInput;
      if (!dragging) {
        lowInput.value = String(low);
        highInput.value = String(high);
      }
      const from =
        ((Math.min(Number(lowInput.value), Number(highInput.value)) - spec.min) /
          (spec.max - spec.min)) *
        100;
      const to =
        ((Math.max(Number(lowInput.value), Number(highInput.value)) - spec.min) /
          (spec.max - spec.min)) *
        100;
      const fill = group.querySelector<HTMLElement>('.dual__fill')!;
      fill.style.left = `${from}%`;
      fill.style.width = `${Math.max(0, to - from)}%`;
      group.querySelector('output')!.textContent = rangeLabel(key, range);
      group.classList.toggle('is-active', range.min !== null || range.max !== null);
    }
    const name = this.element.querySelector<HTMLInputElement>('[data-field="difficulty-name"]');
    if (name && document.activeElement !== name) name.value = filter.difficultyName;
    const counts = this.index?.sourceCounts;
    for (const chip of this.element.querySelectorAll<HTMLElement>('[data-source-chip]')) {
      const source = chip.dataset.sourceChip as BeatmapSource;
      chip.setAttribute('aria-pressed', String(filter.sources.includes(source)));
      const count = counts ? counts[source][this.tab === 'replays' ? 'replays' : 'sets'] : 0;
      chip.querySelector('b')!.textContent = formatCount(count);
    }
    setSegment(this.element.querySelector('[data-fseg="date"]'), filter.date);
    setSegment(this.element.querySelector('[data-fseg="client"]'), filter.client);
    for (const button of this.element.querySelectorAll<HTMLElement>('[data-mod]')) {
      button.setAttribute(
        'aria-pressed',
        String(filter.mods.includes(button.dataset.mod as never)),
      );
    }
    const only = this.element.querySelector<HTMLInputElement>('[data-field="only-with-replays"]');
    if (only) only.checked = filter.onlyWithReplays;
    this.player?.setValue(filter.player ?? ANY_PLAYER);
  }
}

export interface ConditionChipsOptions {
  onRemove(id: FilterConditionId): void;
  onClear(): void;
  /** A chip itself was clicked: the panel opens. */
  onOpen(): void;
}

/** The row of active conditions under the search bar; hidden when there are none. */
export class ConditionChips {
  readonly element: HTMLElement;
  private readonly options: ConditionChipsOptions;

  constructor(options: ConditionChipsOptions) {
    this.options = options;
    this.element = el('div', { class: 'filter-chips', attrs: { id: 'filter-chips', hidden: '' } });
  }

  update(filter: LibraryFilter, tab: LibraryTab): void {
    const chips = conditionChips(filter, tab);
    this.element.hidden = chips.length === 0;
    if (chips.length === 0) {
      this.element.replaceChildren();
      return;
    }
    const clear = el('button', {
      class: 'fclear',
      text: 'Clear all',
      attrs: { type: 'button', 'data-action': 'clear-filters' },
    });
    clear.addEventListener('click', () => this.options.onClear());
    this.element.replaceChildren(
      el('span', { class: 'label', text: 'Filters' }),
      ...chips.map((chip) => {
        const remove = el('button', {
          attrs: {
            type: 'button',
            'aria-label': `Remove ${chip.label}`,
            'data-chip-remove': chip.id,
          },
        });
        remove.append(icon('x'));
        remove.addEventListener('click', (event) => {
          event.stopPropagation();
          this.options.onRemove(chip.id);
        });
        const element = el(
          'span',
          {
            class: chip.id === 'range:stars' ? 'fchip fchip--stars' : 'fchip',
            attrs: { 'data-chip': chip.id, role: 'button', tabindex: '0' },
          },
          [el('span', { text: chip.label }), remove],
        );
        element.addEventListener('click', () => this.options.onOpen());
        // The chip acts as a button: Enter or Space opens the panel, Delete removes the chip.
        element.addEventListener('keydown', (event) => {
          if (event.target !== element) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            this.options.onOpen();
          } else if (event.key === 'Delete' || event.key === 'Backspace') {
            event.preventDefault();
            this.options.onRemove(chip.id);
          }
        });
        return element;
      }),
      clear,
    );
  }
}
