/**
 * The inspector's "Data" section of a leaderboard element: how it ranks the play (Order) and
 * which scores it lists (Mods: all, those with the replay's mods, or the combinations picked),
 * with the number of requests the osu! website is asked for. The mods filter is stored in the
 * element's options (`MODS_OPTION_KEYS`), like every other setting of the element.
 */

import {
  COMBINATION_MODS,
  MAX_COMBINATIONS,
  MAX_LEADERBOARD_REQUESTS,
  combinationName,
  combinationOf,
  combinationRefusal,
  combinationRequests,
  modsFilterFromOptions,
  modsFilterToOptions,
  requestCount,
} from '@ord/core';
import type { LeaderboardModsFilter, LeaderboardModsMode, PlacedElement } from '@ord/core';
import { el } from '../../dom.ts';
import { elementName, setOption } from '../../project/layout-edit.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { icon } from '../../ui/icons.ts';
import { formRow } from '../../ui/options-form.ts';
import { Segmented } from '../../ui/segmented.ts';
import { createSwitch } from '../../ui/switch.ts';
import { editLayout } from './edit-layout.ts';
import { section, withTip } from './parts.ts';

const MODE_LABELS: Readonly<Record<LeaderboardModsMode, string>> = {
  global: 'Global',
  replay: 'Same as replay',
  custom: 'Custom',
};

const VARIANTS = [
  ['hd', 'HD'],
  ['sd', 'SD'],
  ['pf', 'PF'],
] as const;

const REFUSALS = {
  duplicate: 'This combination is in the list already.',
  full: `At most ${MAX_COMBINATIONS} combinations.`,
  requests: `The website would be asked for more than ${MAX_LEADERBOARD_REQUESTS} requests.`,
} as const;

/** A row with its label above the control (the control needs the whole width). */
function stackRow(label: string, control: HTMLElement, tip?: string): HTMLElement {
  const row = el('div', { class: 'studio-row studio-row--stack' }, [
    el('span', { class: 'studio-row__label', text: label }),
    control,
  ]);
  return tip === undefined ? row : withTip(row, tip);
}

/** `n` requests. */
function requestsText(n: number): string {
  return `${n} request${n === 1 ? '' : 's'}`;
}

/**
 * The "Data" section of the leaderboard `element`. `replayMods` are the acronyms of the replay's
 * mods ("Same as replay" lists those); `hasOrder`: the element's style sorts by an `order`
 * option.
 */
export function leaderboardDataRows(
  state: StudioState,
  element: PlacedElement,
  replayMods: readonly string[],
  hasOrder: boolean,
): HTMLElement[] {
  const name = elementName(element);
  const filter = modsFilterFromOptions(element.options);
  const edit = (next: LeaderboardModsFilter): void =>
    editLayout(state, `Mods of ${name}`, (layout) =>
      Object.entries(modsFilterToOptions(next)).reduce(
        (changed, [key, value]) => setOption(changed, element.id, key, value),
        layout,
      ),
    );
  const rows: HTMLElement[] = [section('Data')];

  if (hasOrder) {
    const order = new Segmented<'score' | 'pp'>({
      label: 'Order',
      name: 'leaderboard-order',
      options: [
        { value: 'score', label: 'Score' },
        { value: 'pp', label: 'PP' },
      ],
      value: element.options.order === 'pp' ? 'pp' : 'score',
      onChange: (value) =>
        editLayout(state, `Order of ${name}`, (layout) =>
          setOption(layout, element.id, 'order', value),
        ),
    });
    rows.push(formRow('Order', order.element));
  }

  const mode = new Segmented<LeaderboardModsMode>({
    label: 'Mods',
    name: 'leaderboard-mods-mode',
    options: (Object.keys(MODE_LABELS) as LeaderboardModsMode[]).map((value) => ({
      value,
      label: MODE_LABELS[value],
    })),
    value: filter.mode,
    onChange: (value) => edit({ ...filter, mode: value }),
  });
  rows.push(
    stackRow(
      'Mods',
      mode.element,
      'Which scores the leaderboard lists. Shared by every leaderboard of the project.',
    ),
  );

  if (filter.mode === 'custom') rows.push(...combinationRows(filter, edit));
  if (filter.mode !== 'global') rows.push(...variantRows(filter, replayMods, edit));
  rows.push(requestsRow(filter, replayMods));
  return rows;
}

/**
 * The builder of one combination (NM clears the picks, any other mod ends NM), the "Add
 * combination" button, and the list of the combinations chosen, each with its requests and a
 * button that removes it. The mods picked for the next combination are only drawn here: they
 * are not part of the layout until the combination is added.
 */
function combinationRows(
  filter: LeaderboardModsFilter,
  edit: (next: LeaderboardModsFilter) => void,
): HTMLElement[] {
  const picks = new Set<string>();
  const nm = el('button', {
    class: 'btn btn--sm studio-scene',
    text: 'NM',
    attrs: {
      type: 'button',
      'data-mod': 'NM',
      'data-tip': 'No mods. Clears the other picks.',
    },
  });
  const buttons = COMBINATION_MODS.map((mod) =>
    el('button', {
      class: 'btn btn--sm studio-scene',
      text: mod,
      attrs: { type: 'button', 'data-mod': mod },
    }),
  );
  const current = el('span', {
    class: 'studio-combo__current',
    attrs: { 'data-studio': 'leaderboard-picked' },
  });
  const add = el('button', {
    class: 'btn btn--sm',
    text: 'Add combination',
    attrs: { type: 'button', 'data-studio': 'leaderboard-add' },
  });
  const draw = (): void => {
    const combination = combinationOf(picks);
    nm.setAttribute('aria-pressed', String(picks.size === 0));
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(picks.has(button.dataset.mod!)));
    }
    current.textContent = combinationName(combination);
    const refusal = combinationRefusal(filter, combination);
    add.disabled = refusal !== null;
    if (refusal === null) add.dataset.tip = 'Add this combination to the list.';
    else add.dataset.tip = REFUSALS[refusal];
  };
  nm.addEventListener('click', () => {
    picks.clear();
    draw();
  });
  for (const button of buttons) {
    button.addEventListener('click', () => {
      const mod = button.dataset.mod!;
      if (!picks.delete(mod)) picks.add(mod);
      draw();
    });
  }
  add.addEventListener('click', () => {
    const combination = combinationOf(picks);
    if (combinationRefusal(filter, combination) !== null) return;
    edit({ ...filter, combos: [...filter.combos, combination] });
  });
  draw();

  const chosen =
    filter.combos.length === 0
      ? [el('div', { class: 'studio-note', text: 'No combinations' })]
      : filter.combos.map((combination) => {
          const requests = combinationRequests(filter, combination.match(/../g) ?? []);
          const remove = el('button', {
            class: 'icon-btn icon-btn--sm',
            attrs: {
              type: 'button',
              'aria-label': `Remove ${combinationName(combination)}`,
              'data-tip': 'Remove',
              'data-studio': 'leaderboard-remove',
            },
          });
          remove.append(icon('x'));
          remove.addEventListener('click', () =>
            edit({ ...filter, combos: filter.combos.filter((other) => other !== combination) }),
          );
          return el(
            'div',
            {
              class: 'studio-combo',
              attrs: {
                'data-combo': combination === '' ? 'NM' : combination,
                'data-tip': requests.map((mods) => mods.join('')).join(', '),
              },
            },
            [
              el('span', { class: 'studio-combo__name', text: combinationName(combination) }),
              el('span', { class: 'studio-combo__count', text: requestsText(requests.length) }),
              remove,
            ],
          );
        });
  return [
    section('Combination'),
    el('div', { class: 'studio-scenes', attrs: { 'data-studio': 'leaderboard-mods' } }, [
      nm,
      ...buttons,
    ]),
    el('div', { class: 'studio-combo studio-combo--add' }, [current, add]),
    section('Chosen'),
    ...chosen,
  ];
}

/**
 * The three switches that also list the scores with HD, SD or PF. One that is off stays off when
 * turning it on would take more requests than the limit lets through.
 */
function variantRows(
  filter: LeaderboardModsFilter,
  replayMods: readonly string[],
  edit: (next: LeaderboardModsFilter) => void,
): HTMLElement[] {
  return [
    section('Variants'),
    ...VARIANTS.map(([key, mod]) => {
      const row = createSwitch({
        label: `Include ${mod} variants`,
        name: `leaderboard-${key}`,
        checked: filter[key],
        onChange: (checked) => edit({ ...filter, [key]: checked }),
      });
      const over =
        !filter[key] &&
        requestCount({ ...filter, [key]: true }, replayMods) > MAX_LEADERBOARD_REQUESTS;
      const control = row.querySelector('button');
      if (over && control !== null) control.disabled = true;
      return withTip(
        row,
        over
          ? `${REFUSALS.requests}`
          : `${mod} does not change the difficulty. Also list the scores of each combination with ${mod}.`,
      );
    }),
  ];
}

/** The line that tells how many requests the website is asked for. */
function requestsRow(filter: LeaderboardModsFilter, replayMods: readonly string[]): HTMLElement {
  const count = requestCount(filter, replayMods);
  return withTip(
    el('div', { class: 'studio-requests', attrs: { 'data-studio': 'leaderboard-requests' } }, [
      el('span', { text: 'Website requests' }),
      el('b', { text: requestsText(count) }),
    ]),
    'The website lists scores by the exact combination, so each variant is one request. Answers are kept, and the application sends at most 30 requests a minute. NC counts as DT.',
  );
}
