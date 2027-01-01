/**
 * The local replays of the selected difficulty, in the detail panel: best first, each with its
 * grade, player, mods, accuracy, combo, misses, pp (the column shows once pp values are known),
 * date and source, a play button and a menu, which a right-click opens too.
 */

import { el } from '../../dom.ts';
import type { IndexedReplay } from '../../library/library-index.ts';
import { tipWhenClipped } from '../../ui/clipped-tip.ts';
import { attachDropdown, openContextMenu } from '../../ui/dropdown.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import { icon } from '../../ui/icons.ts';
import { formatAccuracyPercent, formatPp, gradeBadge, modBadges } from '../../ui/score-parts.ts';
import { failedNote } from './library-parts.ts';
import { formatReplayDate, playerLabel } from '../../library/replay-model.ts';
import { replayBadges } from './source-badges.ts';
import { formatCount } from '../../text-format.ts';

export interface ReplayActions {
  /** The items of a replay's "…" menu. */
  replayMenu(replay: IndexedReplay): DropdownItem[];
}

/** The words of a row's button, which a narrow panel leaves to its icon. */
export function buttonLabel(text: string): HTMLElement {
  return el('span', { class: 'replay-row__label', text });
}

/** A replay's "…" button. */
export function replayMenuButton(replay: IndexedReplay, actions: ReplayActions): HTMLElement {
  const button = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: { type: 'button', 'aria-label': 'Replay actions', 'data-action': 'replay-menu' },
  });
  button.append(icon('ellipsis'));
  attachDropdown(button, () => actions.replayMenu(replay), `replay:${replay.id}`);
  return button;
}

/** Opens the menu of the replay `replayOf` gives (none: no menu) at a right-click on `row`. */
export function openReplayMenuOn(
  row: HTMLElement,
  actions: ReplayActions,
  replayOf: () => IndexedReplay | undefined,
): void {
  row.addEventListener('contextmenu', (event) => {
    const replay = replayOf();
    if (replay === undefined) return;
    event.preventDefault();
    openContextMenu(actions.replayMenu(replay), event.clientX, event.clientY);
  });
}

export function playerName(name: string): HTMLElement {
  const label = el('span', { class: 'pl', text: name });
  tipWhenClipped(label);
  return label;
}

/**
 * `replays` in the columns of every list of replays: `endOf` is what stands at the end of a row,
 * `finish` what is done with a row once it is made.
 */
export function replayTable(
  replays: readonly IndexedReplay[],
  endOf: (replay: IndexedReplay) => HTMLElement[],
  finish: (row: HTMLElement, replay: IndexedReplay) => void,
): HTMLElement {
  const withPp = replays.some((replay) => replay.pp !== null);
  const head = el(
    'div',
    { class: 'replay-row replay-row--head', attrs: { 'aria-hidden': 'true' } },
    [
      el('span'),
      el('span', { text: 'Player' }),
      el('span', { class: 'mods', text: 'Mods' }),
      el('span', { class: 'r', text: 'Acc' }),
      el('span', { class: 'r combo', text: 'Combo' }),
      el('span', { class: 'r', text: 'Miss' }),
      withPp ? el('span', { class: 'r pp', text: 'pp' }) : null,
      el('span', { class: 'date', text: 'Date' }),
      el('span'),
    ],
  );
  const rows = replays.map((replay) => {
    const { info } = replay;
    const { n300, n100, n50, miss } = info.counts;
    const row = el(
      'div',
      {
        class: 'replay-row',
        attrs: {
          'data-replay': replay.id,
          'data-beatmap-md5': info.beatmapMd5 ?? '',
          'data-tip': `${n300} / ${n100} / ${n50} / ${miss}`,
        },
      },
      [
        el('span', {}, [gradeBadge(replay.grade)]),
        el('span', { class: 'replay-row__player' }, [
          playerName(playerLabel(info)),
          failedNote(replay),
        ]),
        modBadges(info.mods),
        el('span', { class: 'r', text: formatAccuracyPercent(replay.accuracy, info.client) }),
        el('span', { class: 'r combo', text: `${formatCount(info.maxCombo)}x` }),
        el('span', { class: `r miss${miss > 0 ? ' bad' : ''}`, text: String(miss) }),
        withPp ? el('span', { class: 'r pp', text: formatPp(replay.pp) }) : null,
        el('span', { class: 'date', text: formatReplayDate(info.timestamp) }),
        el('span', { class: 'replay-row__end' }, endOf(replay)),
      ],
    );
    finish(row, replay);
    return row;
  });
  return el('div', { class: withPp ? 'replay-rows has-pp' : 'replay-rows' }, [head, ...rows]);
}

export function replayRows(
  replays: readonly IndexedReplay[],
  actions: ReplayActions,
  onPlay: (replay: IndexedReplay) => void,
): HTMLElement {
  const endOf = (replay: IndexedReplay): HTMLElement[] => {
    const play = el(
      'button',
      {
        class: 'btn btn--sm',
        attrs: { type: 'button', 'data-action': 'play-replay', 'data-tip': 'Play this replay' },
      },
      [icon('play', 'solid'), buttonLabel('Play')],
    );
    play.addEventListener('click', (event) => {
      event.stopPropagation();
      onPlay(replay);
    });
    const sources = el('span', { class: 'replay-row__sources' }, replayBadges(replay.info));
    return [sources, play, replayMenuButton(replay, actions)];
  };
  return replayTable(replays, endOf, (row, replay) => {
    row.addEventListener('dblclick', () => onPlay(replay));
    openReplayMenuOn(row, actions, () => replay);
  });
}
