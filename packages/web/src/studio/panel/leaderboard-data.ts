/**
 * The inspector's "Data" section of a leaderboard clip: how it ranks the play (Order), how many
 * of the scores the API gave it lists (Size) and which scores it lists (Mods: all, those with the
 * replay's mods, or the combinations picked),
 * with the number of requests the osu! website is asked for. The mods filter is stored in the
 * clip's options (`MODS_OPTION_KEYS`), like every other setting of the clip. Every edit is
 * made from the project as it is when it is applied, never from what the panel was drawn with.
 */

import {
  COMBINATION_MODS,
  MAX_COMBINATIONS,
  MAX_LEADERBOARD_REQUESTS,
  MODS_MODE_LABELS,
  MODS_OPTION_KEYS,
  combinationName,
  combinationOf,
  combinationRefusal,
  combinationRequests,
  LEADERBOARD_SIZES,
  LEADERBOARD_SIZE_KEY,
  leaderboardOrderOf,
  leaderboardSizeOf,
  modsFilterFromOptions,
  modsFilterToOptions,
  modsOfCombination,
  requestCount,
} from '@ord/core';
import type { LeaderboardModsFilter, LeaderboardModsMode, LeaderboardSize } from '@ord/core';
import type { ElementClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { icon } from '../../ui/icons.ts';
import { formRow } from '../../ui/options-form.ts';
import { Segmented } from '../../ui/segmented.ts';
import { createSwitch } from '../../ui/switch.ts';
import { section, withTip } from './parts.ts';

/** Mods that cannot be in one combination: choosing one turns the other off, as in osu!. */
const EXCLUSIVE: Readonly<Record<string, string>> = { EZ: 'HR', HR: 'EZ', HT: 'DT', DT: 'HT' };

const VARIANTS = [
  ['hd', 'HD'],
  ['sd', 'SD'],
  ['pf', 'PF'],
] as const;

/** The `data-prop` of the combination builder: the option that stores the combinations. */
const COMBOS_PROP = `option:${MODS_OPTION_KEYS.combos}`;

/** The request count above which the line that shows it turns amber. */
const MANY_REQUESTS = 12;

/** What the SD and PF switches do, for their tooltips. */
const KEEP_TIPS = {
  sd: 'Keep the scores set with SD. The website lists them with the plain mods and cannot leave them out, so when this is off they are dropped here.',
  pf: 'Keep the scores set with PF. The website lists them with the plain mods and cannot leave them out, so when this is off they are dropped here.',
} as const;

const REFUSALS = {
  duplicate: 'This combination is in the list already.',
  full: `At most ${MAX_COMBINATIONS} combinations.`,
  requests: `The website would be asked for more than ${MAX_LEADERBOARD_REQUESTS} requests.`,
} as const;

/** Changes the filter the project has now: `change` gets it and gives the one to store. */
type FilterEdit = (change: (current: LeaderboardModsFilter) => LeaderboardModsFilter) => void;

/** A row with its label above the control (the control needs the whole width). */
function stackRow(label: string, control: HTMLElement, prop: string, tip?: string): HTMLElement {
  const row = el('div', { class: 'studio-row studio-row--stack', attrs: { 'data-prop': prop } }, [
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
 * The "Data" section of the leaderboard clip `clip`. `replayMods` are the acronyms of the replay's
 * mods ("Same as replay" lists those); `hasOption` tells whether the clip's style has an option
 * (`order` and the size are not every style's).
 */
export function leaderboardDataRows(
  state: StudioState,
  clip: ElementClip,
  replayMods: readonly string[],
  hasOption: (key: string) => boolean,
): HTMLElement[] {
  const filter = modsFilterFromOptions(clip.options);
  // The filter is read from the project again when the edit is applied: two controls used before
  // the panel is drawn again each change their own part.
  const edit: FilterEdit = (change) => {
    const now = state.timeline.video
      .flatMap((track) => track.clips)
      .find((candidate) => candidate.id === clip.id);
    if (now?.kind !== 'element') return;
    const next = change(modsFilterFromOptions(now.options));
    state.edit(
      Object.entries(modsFilterToOptions(next)).map(([key, value]) => ({
        op: 'setLook' as const,
        clips: [clip.id],
        option: { key, value },
      })),
    );
  };
  const rows: HTMLElement[] = [section('Data')];

  if (hasOption('order')) {
    const order = new Segmented<'score' | 'pp'>({
      label: 'Order',
      name: 'leaderboard-order',
      options: [
        { value: 'pp', label: 'PP' },
        { value: 'score', label: 'Score' },
      ],
      value: leaderboardOrderOf(currentStyles(), clip),
      onChange: (value) =>
        void state.edit({ op: 'setLook', clips: [clip.id], option: { key: 'order', value } }),
    });
    rows.push(formRow('Order', order.element, 'option:order'));
  }

  if (hasOption(LEADERBOARD_SIZE_KEY)) {
    const size = new Segmented<`${LeaderboardSize}`>({
      label: 'Leaderboard size',
      name: 'leaderboard-size',
      options: LEADERBOARD_SIZES.map((choice) => ({
        value: `${choice}`,
        label: `${choice}`,
      })),
      value: `${leaderboardSizeOf(currentStyles(), clip)}`,
      onChange: (value) =>
        void state.edit({
          op: 'setLook',
          clips: [clip.id],
          option: { key: LEADERBOARD_SIZE_KEY, value },
        }),
    });
    rows.push(
      withTip(
        formRow('Leaderboard size', size.element, `option:${LEADERBOARD_SIZE_KEY}`),
        'How many of the scores the osu! API gave the leaderboard lists. A play below all of them has no place. Shared by every leaderboard of the project.',
      ),
    );
  }

  const mode = new Segmented<LeaderboardModsMode>({
    label: 'Mods',
    name: 'leaderboard-mods-mode',
    options: (Object.keys(MODS_MODE_LABELS) as LeaderboardModsMode[]).map((value) => ({
      value,
      label: MODS_MODE_LABELS[value],
    })),
    value: filter.mode,
    onChange: (value) => edit((current) => ({ ...current, mode: value })),
  });
  rows.push(
    stackRow(
      'Mods',
      mode.element,
      `option:${MODS_OPTION_KEYS.mode}`,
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
function combinationRows(filter: LeaderboardModsFilter, edit: FilterEdit): HTMLElement[] {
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
      if (!picks.delete(mod)) {
        picks.add(mod);
        // Easy Hard Rock and Half Time Double Time cannot be played: the new pick replaces the old.
        const opposite = EXCLUSIVE[mod];
        if (opposite !== undefined) picks.delete(opposite);
      }
      draw();
    });
  }
  add.addEventListener('click', () => {
    const combination = combinationOf(picks);
    edit((current) =>
      combinationRefusal(current, combination) === null
        ? { ...current, combos: [...current.combos, combination] }
        : current,
    );
  });
  draw();

  const chosen =
    filter.combos.length === 0
      ? [el('div', { class: 'studio-note', text: 'No combinations' })]
      : filter.combos.map((combination) => {
          const requests = combinationRequests(filter, modsOfCombination(combination));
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
            edit((current) => ({
              ...current,
              combos: current.combos.filter((other) => other !== combination),
            })),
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
    el(
      'div',
      {
        class: 'studio-scenes',
        attrs: { 'data-studio': 'leaderboard-mods', 'data-prop': COMBOS_PROP },
      },
      [nm, ...buttons],
    ),
    el('div', { class: 'studio-combo studio-combo--add', attrs: { 'data-prop': COMBOS_PROP } }, [
      current,
      add,
    ]),
    section('Chosen'),
    ...chosen,
  ];
}

/**
 * The three switches that also list the scores with HD, SD or PF. HD is one more request for
 * each combination, so it stays off when turning it on would take more requests than the limit
 * lets through. SD and PF are not asked for (the website ignores them): they only keep or drop
 * the scores that carry them, whatever the number of requests.
 */
function variantRows(
  filter: LeaderboardModsFilter,
  replayMods: readonly string[],
  edit: FilterEdit,
): HTMLElement[] {
  return [
    section('Variants'),
    ...VARIANTS.map(([key, mod]) => {
      const label = `Include ${mod} variants`;
      const row = formRow(
        label,
        createSwitch({
          label,
          stateText: { on: '', off: '' },
          name: `leaderboard-${key}`,
          checked: filter[key],
          onChange: (checked) => edit((current) => ({ ...current, [key]: checked })),
        }),
        `option:${MODS_OPTION_KEYS[key]}`,
      );
      // The label takes the width the row has and the switch sits at its right end, as in the demo.
      row.classList.add('studio-row--switch');
      const over =
        key === 'hd' &&
        !filter.hd &&
        requestCount({ ...filter, hd: true }, replayMods) > MAX_LEADERBOARD_REQUESTS;
      const control = row.querySelector('button');
      if (over && control !== null) control.disabled = true;
      return withTip(
        row,
        key !== 'hd'
          ? KEEP_TIPS[key]
          : over
            ? REFUSALS.requests
            : 'HD does not change the difficulty. Also list the scores of each combination with HD (one more request each).',
      );
    }),
  ];
}

/** The line that tells how many requests the website is asked for. */
function requestsRow(filter: LeaderboardModsFilter, replayMods: readonly string[]): HTMLElement {
  const count = requestCount(filter, replayMods);
  return withTip(
    el(
      'div',
      {
        class: `studio-requests${count > MANY_REQUESTS ? ' studio-requests--many' : ''}`,
        attrs: { 'data-studio': 'leaderboard-requests' },
      },
      [el('span', { text: 'Website requests' }), el('b', { text: requestsText(count) })],
    ),
    `The website lists scores by the exact combination: each combination takes a request with and without HD, and NC counts as DT. SD and PF are not asked for. Answers are kept, and the application sends at most ${MAX_LEADERBOARD_REQUESTS} requests a minute.`,
  );
}
