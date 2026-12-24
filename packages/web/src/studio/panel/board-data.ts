/**
 * The inspector's "Data" section of every clip that shows the play's place on a leaderboard (a
 * leaderboard, a card that reads it, a text with `{rank}`, the thumbnail): how it ranks the play
 * (Order), how many of the scores the API gave it lists (Size) and which scores it lists (Mods:
 * all, those with the replay's mods, or the combinations picked), with the number of requests the
 * osu! website is asked for. The settings are stored in the clip's own options (`BOARD_DATA_KEYS`),
 * like every other setting of the clip, so editing one clip changes no other. With several clips
 * selected the section shows what they have in common (a row where they differ says `Mixed`) and
 * an edit is written to each of them. Every edit is made from the project as it is when it is
 * applied, never from what the panel was drawn with.
 */

import {
  WEBSITE_SCORES,
  BOARD_DATA_KEYS,
  BOARD_SCORES_FROM_KEY,
  COMBINATION_MODS,
  DEFAULT_SCORES_FROM,
  LEADERBOARD_SIZES,
  LEADERBOARD_SIZE_KEY,
  MAX_COMBINATIONS,
  MAX_LEADERBOARD_REQUESTS,
  MODS_MODE_LABELS,
  MODS_OPTION_KEYS,
  acronymsInWrittenOrder,
  boardQueryFromOptions,
  chosenScoresFrom,
  combinationLabel,
  combinationOf,
  combinationRefusal,
  combinationRequests,
  leaderboardRequests,
  modsFilterFromOptions,
  modsFilterToOptions,
  modsOfCombination,
  readsBoard,
  requestCount,
  scoresFromOf,
  sourcedQuery,
  usesWebsite,
  boardQueryOf,
} from '@ord/core';
import type {
  LeaderboardModsFilter,
  LeaderboardModsMode,
  LeaderboardOrder,
  LeaderboardSize,
  OptionValue,
  SceneData,
  ScoresFrom,
  UnsetScoresFrom,
} from '@ord/core';
import type { ElementClip, SceneClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { boardNeeds, drawsBoard, ownerOf as owner } from '../../project/website-needs.ts';
import type { WebsiteLineOf } from '../../ui/website-line.ts';
import { icon } from '../../ui/icons.ts';
import { Segmented } from '../../ui/segmented.ts';
import { createSwitch } from '../../ui/switch.ts';
import type { ModsDraft } from './mods-draft.ts';
import { dataOffTip } from './place-use.ts';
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

/** What each choice of Scores from lists, for the tooltips. */
const SCORES_FROM_CHOICES: readonly { value: ScoresFrom; label: string; tip: string }[] = [
  {
    value: WEBSITE_SCORES,
    label: 'Website',
    tip: 'The difficulty’s leaderboard on the osu! website.',
  },
  {
    value: 'local',
    label: 'Local replays',
    tip: 'The replays of this difficulty in your library: stable, lazer and imported, anyone’s. No website requests.',
  },
  {
    value: 'both',
    label: 'Both',
    tip: 'The website’s scores and your local replays; a local replay of a score the website lists shows once.',
  },
];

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

/** One clip (or the thumbnail) whose Data the section edits. */
export interface BoardDataTarget {
  readonly id: string;
  /** Its stored options as the panel was drawn with. */
  readonly options: Readonly<Record<string, unknown>>;
  /** What it takes its scores from, chosen or not; absent: the website. */
  readonly scoresFrom?: ScoresFrom;
}

/** What the "Data" section is made from. */
export interface BoardDataInput {
  /** The clips shown (one, or several selected together). */
  readonly targets: readonly BoardDataTarget[];
  /** The stored options of target `id` as the project has them now; null when it is gone. */
  readonly current: (id: string) => Readonly<Record<string, unknown>> | null;
  /** Writes one option to the targets named, in one step of the history. */
  readonly write: (changes: readonly { id: string; key: string; value: OptionValue }[]) => void;
  /** Makes `Scores from` of the targets named one nobody chose; absent: they have no such row. */
  readonly unsetSource?: (ids: readonly string[]) => void;
  /** The acronyms of the replay's mods ("Same as replay" lists those). */
  readonly replayMods: readonly string[];
  /** Whether the style of every target has the option (`order` and the size are not every style's). */
  readonly hasOption: (key: string) => boolean;
  /** Whether the targets are leaderboards (what the tooltip says the section is for). */
  readonly leaderboards: boolean;
  /** Keeps the mods picked for the next combination while the panel is drawn again. */
  readonly draft: ModsDraft;
  readonly line?: HTMLElement | null;
  /**
   * Why nothing in the section can be changed (the tip it shows), when what it sets decides no
   * place that is drawn; absent or null: it can. The values stay as they were stored.
   */
  readonly off?: string | null;
}

/** Changes the filter of each target: `change` gets the one it has now and gives the one to store. */
type FilterEdit = (change: (current: LeaderboardModsFilter) => LeaderboardModsFilter) => void;

/** A row with its label above the control (the control needs the whole width). */
function stackRow(
  label: string,
  control: HTMLElement,
  prop: string,
  tip?: string,
  mixed = false,
): HTMLElement {
  const row = el(
    'div',
    { class: 'studio-row studio-row--stack', attrs: { 'data-prop': prop, 'data-focus-key': prop } },
    [labelOf(label, mixed), control],
  );
  return tip === undefined ? row : withTip(row, tip);
}

/** A row's label, with the note that the clips selected differ on it. */
function labelOf(label: string, mixed: boolean): HTMLElement {
  return el('span', { class: 'studio-row__label' }, [
    label,
    ...(mixed ? [el('span', { class: 'studio-row__mixed', text: 'Mixed' })] : []),
  ]);
}

/** A row like the generic form's, with the note that the clips selected differ on it. */
function dataRow(label: string, control: HTMLElement, prop: string, mixed: boolean): HTMLElement {
  return el('div', { class: 'studio-row', attrs: { 'data-prop': prop, 'data-focus-key': prop } }, [
    labelOf(label, mixed),
    control,
  ]);
}

/**
 * A row of a setting that the mods mode does not use (the combinations of a filter that is not
 * custom, the variants of the global one): kept in the panel, hidden, so that every setting of the
 * clip has its row whatever the mode.
 */
function parked(prop: string): HTMLElement {
  const row = el('div', { attrs: { 'data-prop': prop, 'data-focus-key': prop } });
  row.hidden = true;
  return row;
}

/** `n` requests. */
function requestsText(n: number): string {
  return `${n} request${n === 1 ? '' : 's'}`;
}

/** The values of the data options of `target`, by key (a missing one is the default). */
function valuesOf({ options, scoresFrom }: BoardDataTarget): Record<string, OptionValue> {
  const query = boardQueryFromOptions(options);
  return {
    order: query.order,
    [LEADERBOARD_SIZE_KEY]: String(query.size),
    [BOARD_SCORES_FROM_KEY]: scoresFrom ?? DEFAULT_SCORES_FROM,
    ...modsFilterToOptions(query.mods),
  };
}

/** The row of where the scores come from, with the reset that leaves it to the osu! API again. */
function scoresFromRow(
  input: BoardDataInput,
  value: ScoresFrom | null,
  choose: (value: ScoresFrom) => void,
): HTMLElement {
  const chosen = input.targets.filter(({ options }) => chosenScoresFrom(options) !== null);
  const from = new Segmented<ScoresFrom>({
    label: 'Scores from',
    name: 'leaderboard-scores-from',
    options: SCORES_FROM_CHOICES.map(({ value: choice, label }) => ({ value: choice, label })),
    value,
    again: chosen.length < input.targets.length,
    onChange: choose,
  });
  for (const { value: choice, tip } of SCORES_FROM_CHOICES) {
    from.element.querySelector<HTMLElement>(`[data-value="${choice}"]`)!.dataset.tip = tip;
  }
  const reset = el(
    'button',
    {
      class: 'icon-btn icon-btn--sm',
      attrs: {
        type: 'button',
        'aria-label': 'Reset Scores from',
        'data-tip':
          'Back to nothing chosen: the website’s scores while the osu! API is set up, else your local replays',
        'data-studio': 'leaderboard-scores-from-reset',
      },
    },
    [icon('rotate-ccw', 'sm')],
  );
  reset.style.visibility = chosen.length > 0 ? 'visible' : 'hidden';
  reset.addEventListener('click', () => input.unsetSource?.(chosen.map(({ id }) => id)));
  const row = stackRow(
    'Scores from',
    from.element,
    `option:${BOARD_SCORES_FROM_KEY}`,
    undefined,
    value === null,
  );
  row.querySelector('.studio-row__label')!.append(reset);
  return row;
}

/**
 * The "Data" section of the clips `input` names. With several clips, a row where they differ is
 * marked `Mixed` and shows no value; an edit is written to every one of them.
 */
export function boardDataRows(input: BoardDataInput): HTMLElement[] {
  const { targets, replayMods } = input;
  const all = targets.map(valuesOf);
  const mixed = (key: string): boolean => all.some((values) => values[key] !== all[0]![key]);
  const same = (key: string): OptionValue | null => (mixed(key) ? null : all[0]![key]!);
  const filters = targets.map((target) => modsFilterFromOptions(target.options));
  // Each clip's filter is read from the project again when the edit is applied: two controls
  // used before the panel is drawn again each change their own part, and each clip keeps what is
  // its own of the filter.
  const edit: FilterEdit = (change) => {
    const changes: { id: string; key: string; value: OptionValue }[] = [];
    for (const target of targets) {
      const now = input.current(target.id);
      if (now === null) continue;
      const before = modsFilterFromOptions(now);
      const next = modsFilterToOptions(change(before));
      const was = modsFilterToOptions(before);
      for (const [key, value] of Object.entries(next)) {
        if (was[key] !== value) changes.push({ id: target.id, key, value });
      }
    }
    if (changes.length > 0) input.write(changes);
  };
  const setAll = (key: string, value: OptionValue): void =>
    input.write(targets.map((target) => ({ id: target.id, key, value })));
  const tip = input.leaderboards
    ? targets.length === 1
      ? 'Which scores this leaderboard lists and how it ranks them. This clip’s own: other leaderboards and the cards keep theirs.'
      : 'One edit sets it in every selected clip that has it.'
    : targets.length === 1
      ? 'Which scores the place this clip writes is among. This clip’s own: the leaderboards keep theirs.'
      : 'One edit sets it in every selected clip that has it.';
  const rows: HTMLElement[] = [withTip(section('Data'), tip)];
  if (input.line != null) rows.push(input.line);

  if (input.hasOption(BOARD_SCORES_FROM_KEY)) {
    const value = same(BOARD_SCORES_FROM_KEY) as ScoresFrom | null;
    rows.push(scoresFromRow(input, value, (chosen) => setAll(BOARD_SCORES_FROM_KEY, chosen)));
  }

  if (input.hasOption('order')) {
    const order = new Segmented<LeaderboardOrder>({
      label: 'Order',
      name: 'leaderboard-order',
      options: [
        { value: 'pp', label: 'PP' },
        { value: 'score', label: 'Score' },
      ],
      value: same('order') as LeaderboardOrder | null,
      onChange: (value) => setAll('order', value),
    });
    rows.push(dataRow('Order', order.element, 'option:order', mixed('order')));
  }

  if (input.hasOption(LEADERBOARD_SIZE_KEY)) {
    const size = new Segmented<`${LeaderboardSize}`>({
      label: 'Leaderboard size',
      name: 'leaderboard-size',
      options: LEADERBOARD_SIZES.map((choice) => ({ value: `${choice}`, label: `${choice}` })),
      value: same(LEADERBOARD_SIZE_KEY) as `${LeaderboardSize}` | null,
      onChange: (value) => setAll(LEADERBOARD_SIZE_KEY, value),
    });
    rows.push(
      withTip(
        dataRow(
          'Leaderboard size',
          size.element,
          `option:${LEADERBOARD_SIZE_KEY}`,
          mixed(LEADERBOARD_SIZE_KEY),
        ),
        'How many of the scores the osu! API gave the board lists. A play below all of them has no place.',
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
    value: same(MODS_OPTION_KEYS.mode) as LeaderboardModsMode | null,
    onChange: (value) => edit((current) => ({ ...current, mode: value })),
  });
  rows.push(
    stackRow(
      'Mods',
      mode.element,
      `option:${MODS_OPTION_KEYS.mode}`,
      'Which scores this clip’s board lists.',
      mixed(MODS_OPTION_KEYS.mode),
    ),
  );

  const lead = filters[0]!;
  const sameMode = !mixed(MODS_OPTION_KEYS.mode);
  if (sameMode && lead.mode === 'custom') {
    rows.push(
      ...combinationRows(
        lead,
        edit,
        mixed(MODS_OPTION_KEYS.combos),
        input.draft.picksFor(
          targets.map((target) => target.id),
          all,
        ),
      ),
    );
  } else {
    input.draft.clear();
    rows.push(parked(COMBOS_PROP));
  }
  if (sameMode && lead.mode !== 'global') {
    rows.push(...variantRows(lead, replayMods, edit, (key) => mixed(MODS_OPTION_KEYS[key])));
  } else {
    for (const [key] of VARIANTS) rows.push(parked(`option:${MODS_OPTION_KEYS[key]}`));
  }
  rows.push(
    requestsRow(
      filters.filter((_, index) => usesWebsite(targets[index]!)),
      replayMods,
    ),
  );
  if (input.off != null) switchOff(rows, input.off);
  return rows;
}

/**
 * Greys out the rows of the section: every control is disabled and shows `tip` (the reason) in
 * place of its own, and so do the section's heading and each of its rows, which show the value
 * the clip stores. Nothing is removed or changed in the clip.
 */
function switchOff(rows: readonly HTMLElement[], tip: string): void {
  for (const row of rows) {
    // A setting the mods mode does not use is parked, hidden: it stays as it is.
    if (row.hidden) continue;
    row.classList.add('studio-data--off');
    row.dataset.tip = tip;
    for (const part of row.querySelectorAll<HTMLElement>('[data-tip]')) part.dataset.tip = tip;
    for (const control of row.querySelectorAll<HTMLElement>('button, input, select, textarea')) {
      (control as HTMLButtonElement).disabled = true;
      // A control that is off shows the reason where the pointer is on it.
      control.dataset.tip = tip;
    }
  }
}

/**
 * The builder of one combination (NM clears the picks, any other mod ends NM), the "Add
 * combination" button, and the list of the combinations chosen, each with its requests and a
 * button that removes it. The mods picked for the next combination (`picks`, kept by the panel's
 * `ModsDraft`) are not part of the layout until the combination is added.
 */
function combinationRows(
  filter: LeaderboardModsFilter,
  edit: FilterEdit,
  mixed: boolean,
  picks: Set<string>,
): HTMLElement[] {
  const nm = el('button', {
    class: 'btn btn--sm studio-scene',
    text: 'NM',
    attrs: {
      type: 'button',
      'data-mod': 'NM',
      'data-tip': 'No mods. Clears the other picks.',
    },
  });
  const buttons = acronymsInWrittenOrder(COMBINATION_MODS).map((mod) =>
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
    current.textContent = combinationLabel(modsOfCombination(combination));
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

  const chosen = mixed
    ? [el('div', { class: 'studio-note', text: 'Mixed: the clips have different combinations' })]
    : filter.combos.length === 0
      ? [el('div', { class: 'studio-note', text: 'No combinations' })]
      : filter.combos.map((combination) => {
          const mods = modsOfCombination(combination);
          const name = combinationLabel(mods);
          const requests = combinationRequests(filter, mods);
          const remove = el('button', {
            class: 'icon-btn icon-btn--sm',
            attrs: {
              type: 'button',
              'aria-label': `Remove ${name}`,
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
                'data-tip': requests.map(combinationLabel).join(', '),
              },
            },
            [
              el('span', { class: 'studio-combo__name', text: name }),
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
        attrs: {
          'data-studio': 'leaderboard-mods',
          'data-prop': COMBOS_PROP,
          'data-focus-key': COMBOS_PROP,
        },
      },
      [nm, ...buttons],
    ),
    el(
      'div',
      {
        class: 'studio-combo studio-combo--add',
        attrs: { 'data-prop': COMBOS_PROP, 'data-focus-key': COMBOS_PROP },
      },
      [current, add],
    ),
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
  differs: (key: (typeof VARIANTS)[number][0]) => boolean,
): HTMLElement[] {
  return [
    section('Variants'),
    ...VARIANTS.map(([key, mod]) => {
      const label = `Include ${mod} variants`;
      const row = dataRow(
        label,
        createSwitch({
          label,
          stateText: { on: '', off: '' },
          name: `leaderboard-${key}`,
          checked: filter[key],
          onChange: (checked) => edit((current) => ({ ...current, [key]: checked })),
        }),
        `option:${MODS_OPTION_KEYS[key]}`,
        differs(key),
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

/**
 * The line that tells how many requests the website is asked for to make the boards of `filters`
 * (one for each clip): the same request is asked once, however many of the clips need it, so
 * clips with the same filter add nothing.
 */
function requestsRow(
  filters: readonly LeaderboardModsFilter[],
  replayMods: readonly string[],
): HTMLElement {
  const asked = new Set<string>();
  for (const filter of filters) {
    if (filter.mode === 'global') asked.add('');
    else for (const mods of leaderboardRequests(filter, replayMods)) asked.add(mods.join(','));
  }
  const count = filters.length === 1 ? requestCount(filters[0]!, replayMods) : asked.size;
  return withTip(
    el(
      'div',
      {
        class: `studio-requests${count > MANY_REQUESTS ? ' studio-requests--many' : ''}`,
        attrs: { 'data-studio': 'leaderboard-requests' },
      },
      [el('span', { text: 'Website requests' }), el('b', { text: requestsText(count) })],
    ),
    `The website lists scores by the exact combination: each combination takes a request with and without HD, and NC counts as DT. SD and PF are not asked for. Asked once and kept: clips asking for the same scores share the answer, and Order and Size add none. The application sends at most ${MAX_LEADERBOARD_REQUESTS} requests a minute.`,
  );
}

/** The clip `id` of the project's time line (an element or a card), or null when it is gone. */
function lookClipOf(state: StudioState, id: string): ElementClip | SceneClip | null {
  for (const track of state.timeline.video) {
    for (const clip of track.clips) {
      if (clip.id === id && (clip.kind === 'element' || clip.kind === 'scene')) return clip;
    }
  }
  return null;
}

/**
 * The "Data" section of the element or card clips `clips` (one, or several selected together):
 * those that show the play's place on a leaderboard, each with the board of its own. Nothing when
 * none does (a text without `{rank}`, a card that does not read the place): the section is not
 * offered for what draws no place. `replayMods`: what "Same as replay" lists; `draft`: the
 * panel's `ModsDraft`; `data`: the play's scene data, null when it is not there (and for elements,
 * which always draw their place): the section is greyed out when none of the clips draws a place
 * (`dataOffTip`). `unset` is what a leaderboard nobody chose a source for lists.
 */
export function clipBoardDataRows(
  state: StudioState,
  clips: readonly (ElementClip | SceneClip)[],
  replayMods: readonly string[],
  draft: ModsDraft,
  data: SceneData | null,
  line: WebsiteLineOf,
  unset: UnsetScoresFrom,
): HTMLElement[] {
  const styles = currentStyles();
  const styleOf = (clip: ElementClip | SceneClip) => styles.get(clip.styleId);
  const targets = clips.filter(
    (clip) =>
      BOARD_DATA_KEYS.every((key) => styleOf(clip)?.options.some((spec) => spec.key === key)) &&
      readsBoard(styles, owner(clip)),
  );
  if (targets.length === 0) return [];
  const off = dataOffTip(targets, data);
  const ranked = targets.filter((clip) => drawsBoard(styles, clip));
  const queryOf = (clip: ElementClip | SceneClip) => boardQueryOf(styles, owner(clip));
  return boardDataRows({
    targets: targets.map((clip) => ({
      id: clip.id,
      options: clip.options,
      scoresFrom: scoresFromOf(sourcedQuery(queryOf(clip), unset)),
    })),
    current: (id) => lookClipOf(state, id)?.options ?? null,
    write: (changes) =>
      void state.edit(
        changes.map(({ id, key, value }) => ({
          op: 'setLook' as const,
          clips: [id],
          option: { key, value },
        })),
      ),
    unsetSource: (ids) =>
      void state.edit({ op: 'setLook', clips: [...ids], unset: BOARD_SCORES_FROM_KEY }),
    replayMods,
    hasOption: (key) => targets.every((clip) => styleOf(clip)?.options.some((s) => s.key === key)),
    leaderboards: targets.every((clip) => clip.kind === 'element' && clip.type === 'leaderboard'),
    draft,
    off,
    line: off === null ? line('board', () => boardNeeds(ranked.map(queryOf), unset)) : null,
  });
}
