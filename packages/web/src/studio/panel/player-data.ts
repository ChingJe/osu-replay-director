/**
 * The inspector's "Player" section of the element and card clips that show the player: the name,
 * the picture, the country and the figures of the player's profile the clip's style reads, each
 * with the value the replay and the osu! website give until one is typed. The values belong to
 * each clip (`PlayerOverrides`): editing one clip changes no other. With several clips selected a
 * row shows what they have in common (`Mixed` where they differ) and an edit is written to every
 * selected clip that shows the field, in one step of the history.
 */

import {
  FILLED_PLAYER_FIELDS,
  PLAYER_FIELDS,
  PLAYER_LIMITS,
  NULLABLE_NUMBER_FIELDS,
  boardQueryOf,
  hasPlayerValue,
  isChosenPicture,
  isPictureField,
  overriddenFields,
  playerFieldsOf,
  playerValues,
  resolveOptions,
  sceneDataForCard,
  shownTopPlays,
} from '@ord/core';
import type {
  FrameShape,
  FramedPicture,
  OptionSpec,
  OptionValues,
  PlayerField,
  PlayerOverrides,
} from '@ord/core';
import {
  clipOfPlay,
  clipsShowingPlayer,
  comparesPlays,
  playField,
  playOf,
  shapeOf,
  sidesOf,
  styledLookKey,
  styledOwnerOf,
} from '@ord/core/edit';
import type { ElementClip, OtherPlay, SceneClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { framedSites } from '../../render/pack/framed-sites.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { icon } from '../../ui/icons.ts';
import { countryControl, countryOptionRow, pictureControl } from '../../ui/player-controls.ts';
import { rowEnabled } from '../../ui/options-form.ts';
import { playerFill } from '../../ui/player-fill-list.ts';
import type { PlayerFillParts } from '../../ui/player-fill-list.ts';
import { NUMBER_KINDS } from '../../ui/player-numbers.ts';
import { showToast } from '../../ui/toast.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { fillPlayerIn } from '../../project/player-fill.ts';
import { keptPlayerOf } from '../../playback/kept-website.ts';
import type { PanelContext } from './context.ts';
import { allSame, ownValueRow, valueTextControl } from './own-value-rows.ts';
import { badgesControl, monthlyControl } from './player-lists.ts';
import { fieldsToReset, placeOffTip } from './place-use.ts';
import { ownValuesTip, withTip } from './parts.ts';

type StyledClip = ElementClip | SceneClip;

/** The clips of a Player section, and whose values of them it changes. */
interface PlayerSection {
  /** Set for the second player of cards of two plays. */
  readonly play?: OtherPlay;
  readonly name: string;
  readonly clips: readonly StyledClip[];
}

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
  monthly: 'The curve is drawn from two months on.',
  ppGain:
    'Worked out from the top plays this clip shows and the pp of this play. Typed here, it is the pp gain this clip shows.',
  place:
    'Worked out from this clip’s Data and the website’s scores. Typed here, it is the place this clip shows.',
};

/** Added to the months' tip while an emptied cell goes back to the website's count. */
const MONTHS_FOLLOW = 'Empty follows the website.';

const NOT_LOADED = 'The play is still loading: its values are not known yet.';
const LOAD_FAILED = 'The play’s values could not be loaded.';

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

/** One clip's value of an option its style puts under `Country`. */
interface CountryChoice {
  readonly clip: StyledClip;
  readonly spec: OptionSpec;
  readonly schema: readonly OptionSpec[];
  readonly values: OptionValues;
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

const playIn = ({ play }: PlayerSection): { play?: OtherPlay } => playField(play ?? 1);

const isOfTwo = (clip: StyledClip): clip is SceneClip =>
  clip.kind === 'scene' && comparesPlays(clip);

/**
 * The "Player" section of the clips `clips`, and another for the second player of the cards of two
 * plays, in the order of their sides: nothing when no clip's style shows the player.
 */
export function clipPlayerRows(ctx: PanelContext, clips: readonly StyledClip[]): HTMLElement[] {
  const ofTwo = clips.filter(isOfTwo);
  if (ofTwo.length === 0) return sectionRows(ctx, { name: 'Player', clips });
  return sidesOf(ofTwo[0]!).flatMap((play) => {
    const names = ctx.playNames.find((one) => one.play === play)?.name;
    const name = names === undefined ? 'Player' : `Player: ${names}`;
    return play === 1
      ? sectionRows(ctx, { name: ofTwo.length === clips.length ? name : 'Player', clips })
      : sectionRows({ ...ctx, sceneData: ctx.secondSceneData }, { play, name, clips: ofTwo });
  });
}

function sectionRows(ctx: PanelContext, section: PlayerSection): HTMLElement[] {
  const { state } = ctx;
  const { clips } = section;
  const styles = currentStyles();
  const shape = shapeOf(state.timeline);
  const shown = clips.flatMap((clip) => {
    const fields = playerFieldsOf(styles, styledOwnerOf(clip, shape));
    if (fields.length === 0) return [];
    const own = section.play === undefined ? clip : (clipOfPlay(clip, section.play) as StyledClip);
    return [{ clip: own, drawn: clip, fields }];
  });
  if (shown.length === 0) return [];
  if (ctx.sceneData === null) ctx.wantScenes();
  const data =
    ctx.sceneData === null
      ? null
      : playerValues(undefined, {
          name: ctx.sceneData.player.name,
          online: ctx.sceneData.player.online,
        });
  const ids = (list: readonly { clip: StyledClip }[]): string[] =>
    list.map((entry) => entry.clip.id);
  // The reset leaves a place that is greyed alone: it cannot be changed.
  const resets = fieldsToReset(
    shown.filter((entry) => entry.fields.includes('place')).map((entry) => entry.clip),
    ctx.sceneData,
    shape,
  );
  const anyTyped = shown.some((entry) =>
    overriddenFields(entry.clip.player).some((field) => resets.includes(field)),
  );
  const tip = ownValuesTip(clips.length > 1);
  const fill = fillFor(state, section, shown);
  const head = heading(state, section, ids(shown), resets, anyTyped, tip, fill?.button ?? null);
  const rows: HTMLElement[] = [head, ...(fill?.under(head) ?? [])];
  for (const field of PLAYER_FIELDS) {
    const those = shown.filter((entry) => entry.fields.includes(field));
    if (those.length === 0) continue;
    // Where the look draws no place, what was typed for it stays but cannot be changed.
    const off =
      field === 'place'
        ? placeOffTip(
            those.map((entry) => entry.clip),
            ctx.sceneData,
            shapeOf(state.timeline),
          )
        : null;
    rows.push(fieldRow(ctx, section, field, those, data, off));
    // Those options are of the whole card.
    if (field === 'country' && section.play === undefined) {
      rows.push(...underCountryRows(ctx, those, data));
    }
  }
  return rows;
}

/** Whether the Player section draws the option `spec` of the clip's style, under `Country`. */
export function shownUnderCountry(spec: OptionSpec, clip: StyledClip, shape: FrameShape): boolean {
  return (
    spec.under === 'country' &&
    playerFieldsOf(currentStyles(), styledOwnerOf(clip, shape)).includes('country')
  );
}

/** Whether the clip draws no country: none typed for it, and none in the data. */
function drawsNoCountry(clip: StyledClip, data: ReturnType<typeof playerValues> | null): boolean {
  const typed = typedOf(clip, 'country');
  if (typed === undefined) return data !== null && data.country === null;
  return typed === null;
}

/** The rows of the options the styles of `those` put under `Country`, one for each key. */
function underCountryRows(
  ctx: PanelContext,
  those: readonly { clip: StyledClip }[],
  data: ReturnType<typeof playerValues> | null,
): HTMLElement[] {
  const byKey = new Map<string, CountryChoice[]>();
  for (const { clip } of those) {
    const schema = currentStyles().get(clip.styleId)?.options ?? [];
    const { values } = resolveOptions(schema, clip.options);
    for (const spec of schema) {
      if (spec.under !== 'country') continue;
      byKey.set(spec.key, [...(byKey.get(spec.key) ?? []), { clip, spec, schema, values }]);
    }
  }
  return [...byKey].map(([key, choices]) => {
    const { spec, schema, values } = choices[0]!;
    const clips = choices.map((choice) => choice.clip.id);
    return countryOptionRow({
      spec,
      schema,
      values,
      mixed: !allSame(choices.map((choice) => choice.values[key])),
      off: choices.every(
        (choice) =>
          !rowEnabled(choice.spec, choice.schema, choice.values) ||
          drawsNoCountry(choice.clip, data),
      ),
      choose: (value) => void ctx.state.edit({ op: 'setLook', clips, option: { key, value } }),
    });
  });
}

/** Filling in from a player looked up before; null when the clips offer none of what it writes. */
function fillFor(
  state: StudioState,
  section: PlayerSection,
  shown: readonly { clip: StyledClip; fields: readonly PlayerField[] }[],
): PlayerFillParts | null {
  const fields = [...new Set(shown.flatMap((entry) => entry.fields))];
  if (!FILLED_PLAYER_FIELDS.some((field) => fields.includes(field))) return null;
  const clips = shown.map((entry) => entry.clip.id);
  const play = section.play ?? playOf(shown[0]!.clip);
  return playerFill({
    // The selection, not `clips`: an edit can change which of the selected show the player.
    key: `clips:${play}:${state.selected.clips.join(',')}`,
    marker: ['data-studio', 'player-fill'],
    toast: showToast,
    kept: () => keptPlayerOf(state.committed.website, play),
    choose: (player) =>
      void fillPlayerIn({
        state,
        play,
        userId: player.userId,
        target: { kind: 'clips', clips, ...playIn(section), fields },
        toast: showToast,
      }),
  });
}

/** The section's heading: its name, and the buttons that select, fill in and reset. */
function heading(
  state: StudioState,
  section: PlayerSection,
  ids: readonly string[],
  resets: readonly PlayerField[],
  anyTyped: boolean,
  tip: string,
  fill: HTMLButtonElement | null,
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
    void state.edit({
      op: 'resetPlayer',
      clips: [...ids],
      ...playIn(section),
      fields: [...resets],
    });
  });
  return withTip(
    el('div', { class: 'studio-sec studio-sec--tools', attrs: { 'data-studio': 'player' } }, [
      el('span', { text: section.name }),
      el('span', { class: 'studio-sec__tools' }, [select, fill, reset]),
    ]),
    tip,
  );
}

export type PlaceSources = Pick<PanelContext, 'sceneDataFor' | 'playEndPlace'>;

/**
 * The place the clip's own board gives the play, whatever place was typed; null when it is not
 * known. An element also draws one for a failed play or a player the website does not know; a card
 * does not.
 */
function placeOf(sources: PlaceSources, clip: StyledClip, shape: FrameShape): number | null {
  const query = boardQueryOf(currentStyles(), {
    ...styledOwnerOf(clip, shape),
    rows: clip.kind === 'element' ? clip.rows : undefined,
  });
  return clip.kind === 'element'
    ? sources.playEndPlace(query, playOf(clip))
    : (sources.sceneDataFor(query)?.online?.leaderboardRank ?? null);
}

export function clipsShowingPlace(clips: readonly StyledClip[], shape: FrameShape): StyledClip[] {
  const styles = currentStyles();
  return clips.filter((clip) =>
    playerFieldsOf(styles, styledOwnerOf(clip, shape)).includes('place'),
  );
}

export function placeHints(
  clips: readonly StyledClip[],
  shape: FrameShape,
  sources: PlaceSources,
): (number | null)[] {
  return clips.map((clip) => placeOf(sources, clip, shape));
}

/** What `hintOf` gives for every clip of `those`; null when they differ. */
function sharedHint(
  those: readonly { clip: StyledClip }[],
  hintOf: (clip: StyledClip) => number | null,
): number | null {
  const values = those.map((entry) => hintOf(entry.clip));
  return allSame(values) ? (values[0] ?? null) : null;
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
  section: PlayerSection,
  field: PlayerField,
  those: readonly { clip: StyledClip; drawn: StyledClip }[],
  data: ReturnType<typeof playerValues> | null,
  off: string | null,
): HTMLElement {
  const { state } = ctx;
  const selected = section.clips.length;
  const row = `player${section.play ?? ''}`;
  const ids = those.map((entry) => entry.clip.id);
  const typed = those.map((entry) => typedOf(entry.clip, field));
  const anyTyped = those.some((entry) => hasPlayerValue(entry.clip.player, field));
  const mixed = !allSame(typed);
  const write = (value: PlayerOverrides[PlayerField]): void => {
    void state.edit({ op: 'setPlayer', clips: [...ids], ...playIn(section), field, value });
  };
  const reset = (): void => {
    void state.edit({ op: 'resetPlayer', clips: [...ids], ...playIn(section), fields: [field] });
  };
  const follows =
    field === 'monthly' && !those.some((entry) => entry.clip.player?.ownMonthlyOnly === true);
  const list = field === 'badges' || field === 'monthly';
  const dataValue = dataText(
    field,
    data,
    field === 'place'
      ? sharedHint(those, (clip) => placeOf(ctx, clip, shapeOf(ctx.state.timeline)))
      : null,
    field === 'ppGain' ? sharedHint(those, (clip) => gainOf(ctx, clip)) : null,
  );
  const from = SOURCES[field] ?? 'website';
  const missing =
    ctx.sceneData !== null ? null : ctx.scenesLoad() === 'failed' ? 'failed' : 'loading';
  let tip = TIPS[field] === undefined ? '' : `${TIPS[field]} `;
  if (follows) tip += `${MONTHS_FOLLOW} `;
  if (selected > 1) {
    tip += `Shown by ${those.length} of the ${selected} selected clips.`;
  } else if (anyTyped) {
    const given = { loading: 'not known yet', failed: 'not loaded', none: 'none' }[
      missing ?? 'none'
    ];
    tip += `Typed in. The ${from}: ${dataValue === '' ? given : dataValue}.`;
  } else if (dataValue === '' && !isPictureField(field) && field !== 'country' && !list) {
    tip +=
      missing === null
        ? `${noneFrom(field)}: the look leaves it out until one is typed.`
        : missing === 'failed'
          ? LOAD_FAILED
          : NOT_LOADED;
  } else {
    tip += `From the ${from}.`;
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
          frameSize: isChosenPicture(own) ? drawnFrameOf(entry.drawn, own.asset.sha256) : undefined,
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
          ...playIn(section),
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
  } else if (field === 'badges' || field === 'monthly') {
    const clips = those.map((entry) => entry.clip);
    const built =
      field === 'badges'
        ? badgesControl(ctx, clips, section.play)
        : monthlyControl(ctx, clips, section.play);
    control = built.control;
    below = built.below;
  } else {
    const kind = NUMBER_KINDS[field];
    control = valueTextControl({
      name: `${row}-${field}`,
      label: LABELS[field],
      typed: mixed || typed[0] === undefined ? '' : typedText(field, typed[0]),
      hint: dataValue,
      mixed,
      number: field !== 'name',
      maxLength: field === 'name' ? PLAYER_LIMITS.name : 16,
      parse: (raw) => {
        if (kind === undefined) return raw;
        const value = kind.parse(raw);
        return value === null && !NULLABLE_NUMBER_FIELDS.includes(field) ? undefined : value;
      },
      write: (value) => write(value as PlayerOverrides[PlayerField]),
      reset,
    });
  }

  return ownValueRow({
    prop: `${row}:${field}`,
    label: LABELS[field],
    control,
    below,
    typed: anyTyped,
    reset,
    resetName: `${row}-reset-${field}`,
    resetTip: `Back to the ${from}’s`,
    tip,
    off,
  });
}
