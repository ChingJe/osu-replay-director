/**
 * The Player section's two list fields: the badges (leave one of the website's off, add a picture
 * of your own) and the plays per month (a count typed for each month). The value is each clip's
 * own; with several clips selected the rows edit together only while the clips show the same list
 * (`Mixed` otherwise: Reset makes them one list again), and an edit changes each clip's own, so
 * that one never overwrites what another clip has.
 */

import { PLAYER_LIST_LIMITS, badgeLabelOf, playerValues, shownMonthly } from '@ord/core';
import type {
  PlayerBadges,
  PlayerMonthly,
  PlayerOverrides,
  SceneData,
  ShownBadge,
} from '@ord/core';
import { clipOfPlay, playField, styledClipsOf } from '@ord/core/edit';
import type { ElementClip, OtherPlay, SceneClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { pictureUrl } from '../../render/media/pictures.ts';
import { icon } from '../../ui/icons.ts';
import { pickPicture } from '../../ui/player-controls.ts';
import { NUMBER_KINDS } from '../../ui/player-numbers.ts';
import { formatCount } from '../../text-format.ts';
import type { PanelContext } from './context.ts';
import { gridYears, monthName, monthsOfYear } from './month-grid.ts';
import type { ShownYear } from './month-grid.ts';

type StyledClip = ElementClip | SceneClip;

/** The player of the play as a clip shows it (its own values on the data). */
function shownOf(ctx: PanelContext, clip: StyledClip): ReturnType<typeof playerValues> | null {
  const data: SceneData | null = ctx.sceneData;
  return data === null
    ? null
    : playerValues(clip.player, { name: data.player.name, online: data.player.online });
}

/** A new name for a badge: unique among the badges of a clip. */
function newBadgeName(): string {
  return `b${Math.random().toString(36).slice(2, 10)}`;
}

/** A badge, small: its picture, or a box with its first letter when its picture was not downloaded. */
function badgeBox(ctx: PanelContext, badge: ShownBadge): HTMLElement {
  const sha = badge.own === null ? (ctx.sceneData?.pictures[badge.key] ?? null) : badge.own.sha256;
  const box = el('span', { class: 'player-badge__pic' });
  if (sha === null) {
    box.append(el('span', { text: badge.description.slice(0, 1) }));
  } else {
    box.append(
      el('img', {
        attrs: {
          src: badge.own === null ? pictureUrl(sha) : `ord://asset/${sha}`,
          alt: '',
          draggable: 'false',
        },
      }),
    );
  }
  return box;
}

/** Clips, and which of their players an edit is of: the second one of cards of two plays. */
interface ListTarget {
  readonly clips: readonly StyledClip[];
  readonly play?: OtherPlay | undefined;
}

type ListOf<F extends 'badges' | 'monthly'> = NonNullable<PlayerOverrides[F]>;

/**
 * Changes the list `field` of each clip of `those`, one edit for the clips that have the same;
 * `change` gives undefined to take the clip's entries away, null to leave the clip as it is.
 */
function editEach<F extends 'badges' | 'monthly'>(
  state: PanelContext['state'],
  { clips: those, play }: ListTarget,
  field: F,
  change: (own: ListOf<F> | undefined) => ListOf<F> | undefined | null,
): void {
  const ids = new Set(those.map((clip) => clip.id));
  const groups = new Map<string, { own: ListOf<F> | undefined; clips: string[] }>();
  for (const clip of styledClipsOf(state.committed.timeline)) {
    if (!ids.has(clip.id)) continue;
    const { player } = play === undefined ? clip : (clipOfPlay(clip, play) as StyledClip);
    const own = player?.[field] as ListOf<F> | undefined;
    const key = JSON.stringify(own ?? null);
    const group: { own: ListOf<F> | undefined; clips: string[] } = groups.get(key) ?? {
      own,
      clips: [],
    };
    group.clips.push(clip.id);
    groups.set(key, group);
  }
  const edits = [...groups.values()].flatMap(({ own, clips }) => {
    const value = change(own);
    return value === null
      ? []
      : [{ op: 'setPlayer' as const, clips, ...playField(play ?? 1), field, value }];
  });
  if (edits.length > 0) void state.edit(edits);
}

const NO_BADGES: PlayerBadges = Object.freeze({ removed: [], added: [] });

function addBadge(
  state: PanelContext['state'],
  target: ListTarget,
  picture: PlayerBadges['added'][number]['picture'],
): void {
  const badge = { id: newBadgeName(), picture, label: badgeLabelOf(picture.name) };
  editEach(state, target, 'badges', (own = NO_BADGES) =>
    own.added.length >= PLAYER_LIST_LIMITS.addedBadges
      ? null
      : { ...own, added: [...own.added, badge] },
  );
}

function removeBadge(state: PanelContext['state'], target: ListTarget, badge: ShownBadge): void {
  editEach(state, target, 'badges', (own = NO_BADGES) => {
    const next =
      badge.own === null
        ? { ...own, removed: [...own.removed, badge.key] }
        : { ...own, added: own.added.filter((added) => added.id !== badge.key) };
    return next.removed.length === 0 && next.added.length === 0 ? undefined : next;
  });
}

/**
 * The badges field of `those` (the clips that show it): what they show now, each badge with a ×,
 * and a button that adds a picture of your own as a badge.
 */
export function badgesControl(
  ctx: PanelContext,
  those: readonly StyledClip[],
  play?: OtherPlay,
): { control: HTMLElement; below: HTMLElement | null } {
  const shown = those.map((clip) => {
    const badges = shownOf(ctx, clip)?.badges;
    return { list: badges?.list ?? [], total: badges?.total ?? 0 };
  });
  // Clips can list the same pictures and still write other numbers.
  const mixed = shown.some((badges) => JSON.stringify(badges) !== JSON.stringify(shown[0]));
  const { list: first, total } = shown[0] ?? { list: [], total: 0 };
  const count = total === 0 ? 'None' : `${formatCount(total)} ${total === 1 ? 'badge' : 'badges'}`;
  const label = mixed ? 'Mixed' : count;
  const control = el('span', { class: 'player-badges__count', text: label });
  if (mixed) {
    control.dataset.tip =
      'These clips show different badges. Reset them to follow the website, then change them together.';
    return { control, below: null };
  }
  const current = those[0]?.player?.badges ?? NO_BADGES;
  const cells = first.map((badge) => {
    const remove = el('button', {
      class: 'player-badge__x',
      attrs: {
        type: 'button',
        'aria-label': `Remove the badge ${badge.description}`,
        'data-tip': 'Remove this badge',
        'data-studio': 'player-badge-remove',
      },
    });
    remove.append(icon('x', 'sm'));
    remove.addEventListener('click', () => removeBadge(ctx.state, { clips: those, play }, badge));
    const cell = el('span', { class: 'player-badge' }, [badgeBox(ctx, badge), remove]);
    cell.dataset.tip = badge.description;
    return cell;
  });
  const add = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'aria-label': 'Add a picture as a badge',
      'data-tip': 'Add a picture of your own as a badge',
      'data-studio': 'player-badge-add',
    },
  });
  add.append(icon('plus', 'sm'));
  add.disabled = current.added.length >= PLAYER_LIST_LIMITS.addedBadges;
  add.addEventListener('click', () => {
    add.disabled = true;
    void pickPicture(ctx.files, (message) => ctx.state.say(message))
      .then((picture) => {
        if (picture !== null) addBadge(ctx.state, { clips: those, play }, picture);
      })
      .finally(() => {
        add.disabled = false;
      });
  });
  return {
    control,
    below: el('div', { class: 'player-badges', attrs: { 'data-studio': 'player-badges' } }, [
      ...cells,
      add,
    ]),
  };
}

/** `‹ 2026 ›`: the year of the grid, in the accent colour when a month of it is typed. */
function yearStepper(
  shown: ShownYear,
  {
    year,
    first,
    last,
    edited,
    play,
  }: {
    year: number;
    first: number;
    last: number;
    edited: boolean;
    play: OtherPlay | undefined;
  },
): HTMLElement {
  const step = (by: -1 | 1): HTMLButtonElement => {
    const name = by < 0 ? 'earlier' : 'later';
    const label = by < 0 ? 'Earlier year' : 'Later year';
    const button = el('button', {
      class: 'icon-btn icon-btn--sm',
      attrs: {
        type: 'button',
        'aria-label': label,
        'data-tip': label,
        'data-studio': `player-months-${name}`,
        'data-focus-key': `months${play ?? ''}:${name}`,
      },
    });
    button.append(icon(by < 0 ? 'chevron-left' : 'chevron-right', 'sm'));
    button.disabled = by < 0 ? year <= first : year >= last;
    return button;
  };
  const [earlier, later] = [step(-1), step(1)];
  const turns = (button: HTMLButtonElement, to: number, end: number, back: HTMLButtonElement) =>
    button.addEventListener('click', () => {
      // The redraw gives the focus back to the button that had it, and this one is off in the last
      // year of its way.
      if (to === end) {
        back.disabled = false;
        back.focus();
      }
      shown.show(to);
    });
  turns(earlier, year - 1, first, later);
  turns(later, year + 1, last, earlier);
  return el('span', { class: 'player-year' }, [
    earlier,
    el('span', {
      class: `player-year__name${edited ? ' is-edited' : ''}`,
      text: String(year),
      attrs: { 'data-studio': 'player-months-year', 'aria-live': 'polite' },
    }),
    later,
  ]);
}

/**
 * The plays-per-month field of `those`: a year at a time, a cell for each of its months, typed with
 * the count the clips show for it (the website's count as the hint, unless a clip shows its own
 * months alone); an emptied cell takes the typed count away.
 */
export function monthlyControl(
  ctx: PanelContext,
  those: readonly StyledClip[],
  play?: OtherPlay,
): { control: HTMLElement; below: HTMLElement | null } {
  const shown = those.map((clip) => shownOf(ctx, clip)?.monthly ?? []);
  const mixed = shown.some((list) => JSON.stringify(list) !== JSON.stringify(shown[0]));
  if (mixed) {
    const control = el('span', { class: 'player-badges__count', text: 'Mixed' });
    control.dataset.tip =
      'These clips show different counts. Reset them to follow the website, then change them together.';
    return { control, below: null };
  }
  const ownOnly = those.some((clip) => clip.player?.ownMonthlyOnly === true);
  const website = ownOnly ? [] : (ctx.sceneData?.player.online?.monthlyPlayCounts ?? []);
  const hint = new Map(shownMonthly(undefined, website).map((entry) => [entry.month, entry.count]));
  const list = shown[0] ?? [];
  const { first, last, start } = gridYears(
    list,
    ctx.sceneData?.player.playedAt ?? null,
    Date.now(),
  );
  const year = ctx.monthYear.yearFor(ctx.state.selected.clips) ?? start;
  const counts = new Map(list.map((entry) => [entry.month, entry.count]));
  const isEdited = (month: string): boolean =>
    those.some((clip) => Object.hasOwn(clip.player?.monthly ?? {}, month));
  const months = monthsOfYear(year);
  const cells = months.map((month) => {
    const edited = isEdited(month);
    const input = el('input', {
      attrs: {
        type: 'text',
        value: edited ? String(counts.get(month) ?? '') : '',
        placeholder: hint.has(month) ? String(hint.get(month)) : '—',
        maxlength: '12',
        'aria-label': `Plays in ${monthName(month)} ${year}`,
        'data-field': `player${play ?? ''}-monthly-${month}`,
      },
    });
    let kept = input.value;
    const done = (): void => {
      if (!input.isConnected || 'replaced' in input.dataset) return;
      const raw = input.value.trim();
      if (raw === kept) {
        input.value = kept;
        return;
      }
      let count: number | null = null;
      if (raw !== '') {
        const value = NUMBER_KINDS.playCount!.parse(raw);
        if (value === undefined || value === null) {
          input.value = kept;
          input.setAttribute('aria-invalid', 'true');
          return;
        }
        input.removeAttribute('aria-invalid');
        count = value;
      }
      kept = raw;
      ctx.monthYear.keep(year);
      editEach(ctx.state, { clips: those, play }, 'monthly', (own) => {
        const next: PlayerMonthly = { ...own };
        if (count === null) delete next[month];
        else next[month] = count;
        return Object.keys(next).length === 0 ? undefined : next;
      });
    };
    input.addEventListener('change', done);
    input.addEventListener('blur', done);
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key !== 'Enter') return;
      done();
      input.blur();
    });
    return el('label', { class: `player-month${edited ? ' is-edited' : ''}` }, [
      el('span', { text: monthName(month) }),
      el('span', { class: 'input input--sm studio-num' }, [input]),
    ]);
  });
  return {
    control: yearStepper(ctx.monthYear, { year, first, last, edited: months.some(isEdited), play }),
    below: el('div', { class: 'player-months', attrs: { 'data-studio': 'player-months' } }, cells),
  };
}
