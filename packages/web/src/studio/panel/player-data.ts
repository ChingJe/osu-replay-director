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
  isPictureField,
  overrides,
  playerFieldsOf,
  playerValues,
} from '@ord/core';
import type { FramedPicture, PlayerField, PlayerOverrides } from '@ord/core';
import { clipsShowingPlayer } from '@ord/core/edit';
import type { ElementClip, SceneClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { icon } from '../../ui/icons.ts';
import { whenDone } from '../../ui/options-form.ts';
import { countryControl, pictureControl } from '../../ui/player-controls.ts';
import type { StudioState } from '../../project/studio-state.ts';
import type { PanelContext } from './context.ts';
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
  place: 'Place',
};

/** What a row says on hover beyond its label. */
const TIPS: Readonly<Partial<Record<PlayerField, string>>> = {
  avatar:
    'The profile picture. A picture of your own sits under the frame the look draws: drag it inside the frame, zoom with the wheel or the Scale slider.',
  pp: 'The player’s total pp before this play.',
  accuracy: 'The profile’s ranked accuracy, in percent.',
  playTime: 'Hours played.',
  cover: 'The picture across the top of the card, under its frame.',
  place:
    'Worked out from this clip’s Data and the website’s scores. Typed here, it is the place this clip shows.',
};

/** Where the data's value of a field comes from, for the tip of a row. */
const SOURCES: Partial<Record<PlayerField, string>> = { name: 'replay', place: 'worked out' };

/** How a number field is typed and shown. */
interface NumberKind {
  /** Typed text as the stored number; null: none (when the field takes none); undefined: not a value of the field. */
  parse(raw: string): number | null | undefined;
  /** The stored number as typed. */
  format(value: number): string;
}

/** `value` to at most two decimals, without trailing zeros. */
const rounded = (value: number): string => String(Math.round(value * 100) / 100);

/** A whole number within `limits`. */
function wholeNumber(limits: { min: number; max: number }, none: boolean): NumberKind {
  return {
    parse(raw) {
      if (none && /^(none|-|—)$/i.test(raw)) return null;
      const text = raw.replace(/[#,\s]/g, '');
      if (!/^\d+$/.test(text)) return undefined;
      const value = Number(text);
      return value >= limits.min && value <= limits.max ? value : undefined;
    },
    format: String,
  };
}

/** A number within `limits`, typed with `scale` times its stored size (accuracy is typed in percent). */
function decimalNumber(limits: { min: number; max: number }, scale = 1): NumberKind {
  return {
    parse(raw) {
      const text = raw.replace(/[%\s,]/g, '');
      if (!/^\d+(\.\d+)?$/.test(text)) return undefined;
      const value = Number(text) / scale;
      return value >= limits.min && value <= limits.max ? value : undefined;
    },
    format: (value) => rounded(value * scale),
  };
}

const NUMBER_KINDS: Partial<Record<PlayerField, NumberKind>> = {
  globalRank: wholeNumber(PLAYER_LIMITS.rank, true),
  countryRank: wholeNumber(PLAYER_LIMITS.rank, true),
  place: wholeNumber(PLAYER_LIMITS.place, true),
  pp: decimalNumber(PLAYER_LIMITS.pp),
  accuracy: decimalNumber(PLAYER_LIMITS.accuracy, 100),
  level: decimalNumber(PLAYER_LIMITS.level),
  playCount: wholeNumber(PLAYER_LIMITS.playCount, false),
  playTime: wholeNumber(PLAYER_LIMITS.playTime, false),
};

/** What the clip's value of `field` is when it has one of its own: undefined when it follows the data. */
function typedOf(clip: StyledClip, field: PlayerField): PlayerOverrides[PlayerField] {
  return overrides(clip.player, field) ? clip.player![field] : undefined;
}

/** Whether the values of every clip are the same one. */
function allSame(values: readonly unknown[]): boolean {
  return values.every((value) => JSON.stringify(value) === JSON.stringify(values[0]));
}

/** The data's value of `field` as typed into a field, or '' when the data has none. */
function dataText(field: PlayerField, data: ReturnType<typeof playerValues> | null): string {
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
      return data.level === null ? '' : kind!.format(data.level);
    case 'playCount':
      return data.playCount === null ? '' : String(data.playCount);
    case 'playTime':
      return data.playTimeSeconds === null ? '' : String(Math.round(data.playTimeSeconds / 3600));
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
  const ids = (list: readonly { clip: StyledClip }[]): string[] =>
    list.map((entry) => entry.clip.id);
  const anyTyped = shown.some((entry) => entry.clip.player !== undefined);
  const multi = clips.length > 1;
  const tip = multi
    ? 'One edit sets the value in every selected clip that shows it. The clips stay independent: change one later and the others keep theirs.'
    : 'This clip’s own values: no other clip follows them.';
  const rows: HTMLElement[] = [heading(state, ctx, ids(shown), anyTyped, tip)];
  for (const field of PLAYER_FIELDS) {
    const those = shown.filter((entry) => entry.fields.includes(field));
    if (those.length === 0) continue;
    rows.push(fieldRow(ctx, field, those, data, clips.length));
  }
  return rows;
}

/** The section's heading: its name, "select the clips that show the player" and "reset all". */
function heading(
  state: StudioState,
  ctx: PanelContext,
  ids: readonly string[],
  anyTyped: boolean,
  tip: string,
): HTMLElement {
  const select = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'aria-label': 'Select clips that show the player',
      'data-tip': 'Select the clips that show the player',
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
    void ctx.state.edit({ op: 'resetPlayer', clips: [...ids] });
  });
  return withTip(
    el('div', { class: 'studio-sec studio-sec--tools', attrs: { 'data-studio': 'player' } }, [
      el('span', { text: 'Player' }),
      el('span', { class: 'studio-sec__tools' }, [select, reset]),
    ]),
    tip,
  );
}

/** One field's row: its label, its control and the reset that gives the data's value back. */
function fieldRow(
  ctx: PanelContext,
  field: PlayerField,
  those: readonly { clip: StyledClip }[],
  data: ReturnType<typeof playerValues> | null,
  selected: number,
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
  const dataValue = dataText(field, data);
  const from = SOURCES[field] ?? 'website';
  let tip = TIPS[field] === undefined ? '' : `${TIPS[field]} `;
  if (selected > 1) {
    tip += `In ${those.length} of the ${selected} selected clips.`;
  } else if (anyTyped) {
    tip += `Typed in. The ${from}: ${dataValue === '' ? 'none' : dataValue}.`;
  } else {
    tip +=
      dataValue === '' && !isPictureField(field) && field !== 'country'
        ? `The ${from} gives none: the look leaves it out until one is typed.`
        : `From the ${from}.`;
  }

  let control: HTMLElement;
  let below: HTMLElement | null = null;
  if (isPictureField(field)) {
    const value = mixed ? 'mixed' : (typed[0] as FramedPicture | undefined);
    const built = pictureControl({
      field,
      value,
      files: ctx.files,
      framing: those.length === 1,
      dataLabel:
        field === 'avatar' && data !== null ? 'Website' : field === 'cover' ? 'Website' : 'None',
      toast: (message) => state.say(message),
      choose: (asset) => write({ asset, frame: { x: 0, y: 0, scale: 1 } } as FramedPicture),
      none: () => write({ asset: null, frame: { x: 0, y: 0, scale: 1 } } as FramedPicture),
      frame: (frame) => {
        const own = typed[0] as FramedPicture | undefined;
        if (own?.asset != null) write({ asset: own.asset, frame });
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
  } else {
    control = textControl(field, typed, mixed, dataValue, write, reset);
  }

  const label = el('span', { class: 'studio-row__label' }, [
    LABELS[field],
    ...(mixed ? [el('span', { class: 'studio-row__mixed', text: 'Mixed' })] : []),
  ]);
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
  const main = el('div', { class: 'studio-row studio-row--player' }, [label, control, resetButton]);
  return withTip(
    el(
      'div',
      {
        class: `studio-player-field${anyTyped ? ' studio-player-field--edited' : ''}`,
        attrs: { 'data-prop': `player:${field}` },
      },
      [main, below],
    ),
    tip,
  );
}

/** The text field of a name or a number: empty follows the data, `none` is no value for a rank. */
function textControl(
  field: PlayerField,
  typed: readonly unknown[],
  mixed: boolean,
  dataValue: string,
  write: (value: PlayerOverrides[PlayerField]) => void,
  reset: () => void,
): HTMLElement {
  const kind = NUMBER_KINDS[field];
  const text = mixed || typed[0] === undefined ? '' : typedText(field, typed[0]);
  const input = el('input', {
    attrs: {
      type: 'text',
      value: text,
      placeholder: mixed ? 'Mixed' : dataValue === '' ? '—' : dataValue,
      maxlength: field === 'name' ? String(PLAYER_LIMITS.name) : '16',
      'aria-label': LABELS[field],
      'data-field': `player-${field}`,
    },
  });
  const done = whenDone(input, () => {
    const raw = input.value.trim();
    if (raw === '') {
      reset();
      return;
    }
    if (kind === undefined) {
      write(raw);
      return;
    }
    const value = kind.parse(raw);
    if (value === undefined || (value === null && !NULLABLE_NUMBER_FIELDS.includes(field))) {
      // Not a value of the field: the field goes back to what the clip has.
      input.value = text;
      input.setAttribute('aria-invalid', 'true');
      return;
    }
    write(value);
  });
  input.addEventListener('keydown', (event) => {
    event.stopPropagation();
    if (event.key !== 'Enter') return;
    done();
    input.blur();
  });
  return el('label', { class: `input input--sm${field === 'name' ? '' : ' studio-num'}` }, [input]);
}
