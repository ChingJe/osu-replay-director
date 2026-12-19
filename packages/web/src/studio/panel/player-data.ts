/**
 * The inspector's "Player" section of the element and card clips that show the player: the name,
 * the picture, the country and the figures of the player's profile the clip's style reads, each
 * with the value the replay and the osu! website give until one is typed. The values belong to
 * each clip (`PlayerOverrides`): editing one clip changes no other. With several clips selected a
 * row shows what they have in common (`Mixed` where they differ) and an edit is written to every
 * selected clip that shows the field, in one step of the history.
 */

import {
  PLAYER_FIELDS,
  PLAYER_LIMITS,
  NULLABLE_NUMBER_FIELDS,
  isChosenPicture,
  isPictureField,
  overriddenFields,
  playerFieldsOf,
  playerValues,
  sceneDataForCard,
  shownTopPlays,
} from '@ord/core';
import type { FramedPicture, PlayerField, PlayerOverrides } from '@ord/core';
import { clipsShowingPlayer, styledLookKey } from '@ord/core/edit';
import type { ElementClip, SceneClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { framedSites } from '../../render/pack/framed-sites.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { icon } from '../../ui/icons.ts';
import { countryControl, pictureControl } from '../../ui/player-controls.ts';
import { NUMBER_KINDS } from '../../ui/player-numbers.ts';
import type { StudioState } from '../../project/studio-state.ts';
import type { PanelContext } from './context.ts';
import { badgesControl, monthlyControl } from './player-lists.ts';
import { fieldsToReset, placeOffTip } from './place-use.ts';
import { withTip } from './parts.ts';

type StyledClip = ElementClip | SceneClip;

/** What each field is called in a row. */
const LABELS: Readonly<Record<PlayerField, string>> = {
  name: 'Name',
  avatar: 'Picture',
  country: 'Country',
  globalRank: 'Global rank',
  countryRank: 'Country rank',
  pp: 'Profile pp',
  accuracy: 'Accuracy',
  level: 'Level',
  playCount: 'Play count',
  playTime: 'Play time',
  cover: 'Cover',
  badges: 'Badges',
  monthly: 'Monthly plays',
  place: 'Place',
  ppGain: 'pp gain',
};

/** What a row says on hover beyond its label. */
const TIPS: Readonly<Partial<Record<PlayerField, string>>> = {
  avatar:
    'The profile picture. A picture of your own sits under the frame the look draws: move it with a drag or X and Y, zoom with the wheel or Scale.',
  pp: 'The player’s total pp before this play.',
  accuracy: 'The profile’s ranked accuracy, in percent.',
  playTime: 'Hours played.',
  cover: 'The picture across the top of the card, under its frame.',
  badges:
    'The badges the card shows: leave one of the website’s off, or add a picture of your own.',
  monthly: 'The plays of each of the newest twelve months. Empty follows the website.',
  ppGain:
    'Worked out from the top plays this clip shows and the pp of this play. Typed here, it is the pp gain this clip shows.',
  place:
    'Worked out from this clip’s Data and the website’s scores. Typed here, it is the place this clip shows.',
};

/** Where the data's value of a field comes from, for the tip of a row. */
const SOURCES: Partial<Record<PlayerField, string>> = {
  name: 'replay',
  place: 'data',
  ppGain: 'data',
};

/** What a tip says when the data has no value for the field. */
function noneFrom(field: PlayerField): string {
  if (field === 'place') return 'No place is worked out for this clip';
  if (field === 'ppGain') return 'No pp gain is worked out for this clip';
  return `The ${SOURCES[field] ?? 'website'} gives none`;
}

/** What the clip's value of `field` is when it has one of its own: undefined when it follows the data. */
function typedOf(clip: StyledClip, field: PlayerField): PlayerOverrides[PlayerField] {
  return clip.player !== undefined && Object.hasOwn(clip.player, field)
    ? clip.player[field]
    : undefined;
}

/** Whether the values of every clip are the same one. */
function allSame(values: readonly unknown[]): boolean {
  return values.every((value) => JSON.stringify(value) === JSON.stringify(values[0]));
}

/** The data's value of `field` as typed into a field, or '' when the data has none. */
function dataText(
  field: PlayerField,
  data: ReturnType<typeof playerValues> | null,
  place: number | null,
  gain: number | null,
): string {
  if (field === 'place') return place === null ? '' : String(place);
  if (field === 'ppGain') return gain === null ? '' : NUMBER_KINDS.ppGain!.format(gain);
  if (data === null) return '';
  const kind = NUMBER_KINDS[field];
  switch (field) {
    case 'name':
      return data.name;
    case 'globalRank':
      return data.globalRank === null ? '' : String(data.globalRank);
    case 'countryRank':
      return data.countryRank === null ? '' : String(data.countryRank);
    case 'pp':
      return data.pp === null ? '' : kind!.format(data.pp);
    case 'accuracy':
      return data.accuracy === null ? '' : kind!.format(data.accuracy);
    case 'level':
      // As the card writes it: the whole level.
      return data.level === null ? '' : String(Math.floor(data.level));
    case 'playCount':
      return data.playCount === null ? '' : String(data.playCount);
    case 'playTime':
      // As the card writes it: the whole hours.
      return data.playTimeSeconds === null ? '' : String(Math.floor(data.playTimeSeconds / 3600));
    default:
      return '';
  }
}

/** The typed value of `field` as text: a rank typed as none reads `none`. */
function typedText(field: PlayerField, value: unknown): string {
  if (value === null) return 'none';
  if (typeof value === 'string') return value;
  return typeof value === 'number' ? NUMBER_KINDS[field]!.format(value) : '';
}

/** The frame the style puts the clip's picture `sha256` in now (its size in any unit); undefined when it draws none. */
export function drawnFrameOf(
  clip: StyledClip,
  sha256: string,
): { w: number; h: number } | undefined {
  const key = styledLookKey(clip);
  const site = framedSites(key).find((entry) => entry.sha256 === sha256);
  return site === undefined ? undefined : { w: site.width, h: site.height };
}

/** The "Player" section of the clips `clips`: nothing when no clip's style shows the player. */
export function clipPlayerRows(ctx: PanelContext, clips: readonly StyledClip[]): HTMLElement[] {
  const { state } = ctx;
  const styles = currentStyles();
  const shown = clips.flatMap((clip) => {
    const fields = playerFieldsOf(styles, {
      type: clip.kind === 'scene' ? clip.scene : clip.type,
      styleId: clip.styleId,
      options: clip.options,
    });
    return fields.length === 0 ? [] : [{ clip, fields }];
  });
  if (shown.length === 0) return [];
  const data =
    ctx.sceneData === null
      ? null
      : playerValues(undefined, {
          name: ctx.sceneData.player.name,
          online: ctx.sceneData.player.online,
        });
  // The place the data works out for the play (the board of the card on show), as a hint.
  const place =
    ctx.sceneData?.online?.leaderboardFilter == null
      ? (ctx.sceneData?.online?.leaderboardRank ?? null)
      : null;
  const ids = (list: readonly { clip: StyledClip }[]): string[] =>
    list.map((entry) => entry.clip.id);
  // The reset leaves a place that is greyed alone: it cannot be changed.
  const resets = fieldsToReset(
    shown.filter((entry) => entry.fields.includes('place')).map((entry) => entry.clip),
    ctx.sceneData,
  );
  const anyTyped = shown.some((entry) =>
    overriddenFields(entry.clip.player).some((field) => resets.includes(field)),
  );
  const multi = clips.length > 1;
  const tip = multi
    ? 'One edit sets the value in every selected clip that shows it. The clips stay independent: change one later and the others keep theirs.'
    : 'This clip’s own values: no other clip follows them.';
  const rows: HTMLElement[] = [heading(state, ctx, ids(shown), resets, anyTyped, tip)];
  for (const field of PLAYER_FIELDS) {
    const those = shown.filter((entry) => entry.fields.includes(field));
    if (those.length === 0) continue;
    // Where the look draws no place, what was typed for it stays but cannot be changed.
    const off =
      field === 'place'
        ? placeOffTip(
            those.map((entry) => entry.clip),
            ctx.sceneData,
          )
        : null;
    rows.push(fieldRow(ctx, field, those, data, place, clips.length, off));
  }
  return rows;
}

/** The section's heading: its name, "select the clips that show the player" and "reset all". */
function heading(
  state: StudioState,
  ctx: PanelContext,
  ids: readonly string[],
  resets: readonly PlayerField[],
  anyTyped: boolean,
  tip: string,
): HTMLElement {
  const select = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'aria-label': 'Select clips that show the player',
      'data-tip': 'Select every clip that shows the player',
      'data-studio': 'player-select',
    },
  });
  select.append(icon('mouse-pointer', 'sm'));
  select.addEventListener('click', () => {
    const found = clipsShowingPlayer(state.timeline, currentStyles());
    state.select({ clips: found.map((clip) => clip.id) });
  });
  const reset = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'aria-label': 'Reset the player values',
      'data-tip': anyTyped
        ? 'Back to the replay’s and the website’s values'
        : 'Every value is the replay’s and the website’s',
      'data-studio': 'player-reset',
    },
  });
  reset.append(icon('rotate-ccw', 'sm'));
  reset.disabled = !anyTyped;
  reset.addEventListener('click', () => {
    void ctx.state.edit({ op: 'resetPlayer', clips: [...ids], fields: [...resets] });
  });
  return withTip(
    el('div', { class: 'studio-sec studio-sec--tools', attrs: { 'data-studio': 'player' } }, [
      el('span', { text: 'Player' }),
      el('span', { class: 'studio-sec__tools' }, [select, reset]),
    ]),
    tip,
  );
}

/**
 * The pp gain the card `clip` works out for itself (from the best scores it lists and the pp of
 * this play), whatever pp gain was typed; null when it is not known.
 */
function gainOf(ctx: PanelContext, clip: StyledClip): number | null {
  if (ctx.sceneData === null) return null;
  const topPlays = clip.kind === 'scene' ? clip.topPlays : undefined;
  return shownTopPlays(sceneDataForCard(ctx.sceneData, { topPlays })).gain;
}

/** One field's row: its label, its control and the reset that gives the data's value back. */
function fieldRow(
  ctx: PanelContext,
  field: PlayerField,
  those: readonly { clip: StyledClip }[],
  data: ReturnType<typeof playerValues> | null,
  place: number | null,
  selected: number,
  off: string | null,
): HTMLElement {
  const { state } = ctx;
  const ids = those.map((entry) => entry.clip.id);
  const typed = those.map((entry) => typedOf(entry.clip, field));
  const anyTyped = typed.some((value) => value !== undefined);
  const mixed = !allSame(typed);
  const write = (value: PlayerOverrides[PlayerField]): void => {
    void state.edit({ op: 'setPlayer', clips: [...ids], field, value });
  };
  const reset = (): void => {
    void state.edit({ op: 'resetPlayer', clips: [...ids], fields: [field] });
  };
  const list = field === 'badges' || field === 'monthly';
  const dataValue = dataText(
    field,
    data,
    place,
    field === 'ppGain' ? gainOf(ctx, those[0]!.clip) : null,
  );
  const from = SOURCES[field] ?? 'website';
  let tip = TIPS[field] === undefined ? '' : `${TIPS[field]} `;
  if (selected > 1) {
    tip += `Shown by ${those.length} of the ${selected} selected clips.`;
  } else if (anyTyped) {
    tip += `Typed in. The ${from}: ${dataValue === '' ? 'none' : dataValue}.`;
  } else {
    tip +=
      dataValue === '' && !isPictureField(field) && field !== 'country' && !list
        ? `${noneFrom(field)}: the look leaves it out until one is typed.`
        : `From the ${from}.`;
  }

  let control: HTMLElement;
  let below: HTMLElement | null = null;
  if (isPictureField(field)) {
    const pictures = typed as (FramedPicture | undefined)[];
    const built = pictureControl({
      field,
      targets: those.map((entry, at) => {
        const own = pictures[at];
        return {
          picture: own,
          frameSize: isChosenPicture(own) ? drawnFrameOf(entry.clip, own.asset.sha256) : undefined,
        };
      }),
      noun: 'selected clips that show it',
      files: ctx.files,
      framing: true,
      dataLabel:
        field === 'avatar' && data !== null ? 'Website' : field === 'cover' ? 'Website' : 'None',
      toast: (message) => state.say(message),
      choose: (asset) => write({ asset, frame: { x: 0, y: 0, scale: 1 } } as FramedPicture),
      none: () => write({ asset: null, frame: { x: 0, y: 0, scale: 1 } } as FramedPicture),
      frames: (writes) => {
        void state.edit({
          op: 'setPlayerPictures',
          field,
          pictures: writes.map(({ target, picture }) => ({ clip: ids[target]!, value: picture })),
        });
      },
    });
    control = built.control;
    below = built.framing;
  } else if (field === 'country') {
    control = countryControl({
      value: mixed ? 'mixed' : (typed[0] as string | null | undefined),
      data: data?.country ?? null,
      choose: (code) => write(code),
    });
  } else if (field === 'badges') {
    const built = badgesControl(
      ctx,
      those.map((entry) => entry.clip),
      { write: (value) => write(value), reset },
    );
    control = built.control;
    below = built.below;
  } else if (field === 'monthly') {
    const built = monthlyControl(
      ctx,
      those.map((entry) => entry.clip),
      { write: (value) => write(value), reset },
    );
    control = built.control;
    below = built.below;
  } else {
    control = textControl(field, typed, mixed, dataValue, write, reset);
  }

  if (off !== null) tip = off;
  const label = el('span', { class: 'studio-row__label', text: LABELS[field] });
  const resetButton = el('button', {
    class: 'icon-btn icon-btn--sm player-reset',
    attrs: {
      type: 'button',
      'aria-label': `Reset ${LABELS[field]}`,
      'data-tip': `Back to the ${from}’s`,
      'data-studio': `player-reset-${field}`,
    },
  });
  resetButton.append(icon('rotate-ccw', 'sm'));
  resetButton.style.visibility = anyTyped ? 'visible' : 'hidden';
  resetButton.addEventListener('click', reset);
  if (off !== null) {
    for (const part of [...control.querySelectorAll<HTMLInputElement>('input'), resetButton]) {
      part.disabled = true;
      part.dataset.tip = off;
    }
  }
  const main = el('div', { class: 'studio-row studio-row--player' }, [label, control, resetButton]);
  return withTip(
    el(
      'div',
      {
        class: `studio-player-field${anyTyped ? ' studio-player-field--edited' : ''}${off === null ? '' : ' studio-data--off'}`,
        attrs: { 'data-prop': `player:${field}`, 'data-focus-key': `player:${field}` },
      },
      [main, below],
    ),
    tip,
  );
}

/**
 * The text field of a name or a number: empty follows the data, `none` is no value for a rank. A
 * text that is not a value of the field is put back as it was; what was last kept is remembered, so
 * that leaving the field again (Enter, then the blur) changes nothing a second time.
 */
function textControl(
  field: PlayerField,
  typed: readonly unknown[],
  mixed: boolean,
  dataValue: string,
  write: (value: PlayerOverrides[PlayerField]) => void,
  reset: () => void,
): HTMLElement {
  const kind = NUMBER_KINDS[field];
  let kept = mixed || typed[0] === undefined ? '' : typedText(field, typed[0]);
  const input = el('input', {
    class: mixed ? 'is-mixed' : '',
    attrs: {
      type: 'text',
      value: kept,
      placeholder: mixed ? 'Mixed' : dataValue === '' ? '—' : dataValue,
      maxlength: field === 'name' ? String(PLAYER_LIMITS.name) : '16',
      'aria-label': LABELS[field],
      'data-field': `player-${field}`,
    },
  });
  const done = (): void => {
    // A field drawn over (its text given to the one that replaced it) commits nothing.
    if (!input.isConnected || 'replaced' in input.dataset) return;
    const raw = input.value.trim();
    if (raw === kept) {
      input.value = kept;
      return;
    }
    if (raw === '') {
      kept = '';
      reset();
      return;
    }
    if (kind === undefined) {
      kept = raw;
      write(raw);
      return;
    }
    const value = kind.parse(raw);
    if (value === undefined || (value === null && !NULLABLE_NUMBER_FIELDS.includes(field))) {
      // Not a value of the field: the field goes back to what the clip has.
      input.value = kept;
      input.setAttribute('aria-invalid', 'true');
      return;
    }
    input.removeAttribute('aria-invalid');
    kept = raw;
    write(value);
  };
  input.addEventListener('change', done);
  input.addEventListener('blur', done);
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key !== 'Enter') return;
    done();
    input.blur();
  });
  return el('label', { class: `input input--sm${field === 'name' ? '' : ' studio-num'}` }, [input]);
}
