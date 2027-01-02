import { LEFT_PLAY_KEY } from '@ord/core';
import type { OptionSpec } from '@ord/core';
import {
  canNameAPlay,
  clipHasSkin,
  clipPlaces,
  isOfOnePlay,
  leftPlayOf,
  playOf,
  playsOf,
  primaryPlayfieldLook,
  shapeOf,
} from '@ord/core/edit';
import type { AudioClip, EditTimeline, PlayNumber, VideoClip } from '@ord/core/edit';
import { sharedValue } from '../../project/skin-gameplay.ts';
import { panelTargetsOf, selectionSkinOf } from '../../project/skin-selection.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { formRow } from '../../ui/options-form.ts';
import { tipWhenClipped } from '../../ui/clipped-tip.ts';
import { Select } from '../../ui/select.ts';
import type { PanelContext } from './context.ts';
import { actions, button, infoRow, section, withTip } from './parts.ts';
import { markMixed, skinPicker } from './skin-rows.ts';

type AnyClip = Readonly<VideoClip | AudioClip>;

const PLAYER_TIP = 'Whose play this clip shows or sounds. Its style, place and volume stay.';
const SKIN_TIP =
  'Written to every clip of this player: gameplay, game sound, failure effects and skin elements.';
const SWAP_TIP =
  'Swaps the places of the two players. Tracks, skins and sounds stay with their player.';

/** The sides of a video of two plays as the interface calls them, the first the left or the top one. */
function sideNames(timeline: Readonly<EditTimeline>): readonly [string, string] {
  return shapeOf(timeline) === 'vertical' ? ['Top', 'Bottom'] : ['Left', 'Right'];
}

/** The `Player` row of those of `clips` that show or sound one play; none in a video of one. */
export function playerRow(ctx: PanelContext, clips: readonly AnyClip[]): HTMLElement[] {
  const { state, playNames } = ctx;
  const { timeline } = state;
  const own = clips.filter(isOfOnePlay).map((clip) => clip.id);
  if (timeline.others === undefined || own.length === 0) return [];
  const targets = panelTargetsOf(timeline, state.selected.clips, own, isOfOnePlay);
  const places = clipPlaces(timeline);
  const play = sharedValue(targets.map((id) => playOf(places.get(id)!.clip)));
  const select = new Select<string>({
    label: 'Player',
    name: 'clip-player',
    small: true,
    options: playNames.map((one) => ({ value: String(one.play), label: one.name })),
    value: play === null ? null : String(play),
    emptyLabel: 'Mixed',
    onChange: (to) => {
      void state.edit({ op: 'setPlay', clips: targets, play: Number(to) as PlayNumber });
    },
  });
  const row = formRow('Player', select.element, 'play');
  return [play === null ? markMixed(row) : withTip(row, PLAYER_TIP)];
}

function skinRowOf(ctx: PanelContext, play: PlayNumber): HTMLElement[] {
  const { state } = ctx;
  const { timeline } = state;
  const styles = currentStyles();
  const shape = shapeOf(timeline);
  const ofPlay = [...clipPlaces(timeline).values()].filter(
    ({ clip }) =>
      canNameAPlay(clip.kind) && playOf(clip) === play && clipHasSkin(clip, shape, styles),
  );
  const unlocked = ofPlay.filter(({ track }) => !track.locked);
  const shown = selectionSkinOf(
    (unlocked.length === 0 ? ofPlay : unlocked).map(({ clip }) => clip),
    shape,
    styles,
    primaryPlayfieldLook(timeline, play),
  );
  if (shown === null) return [];
  const clips = shown.clips.map((clip) => clip.id);
  return [
    skinPicker(shown.skinId, `replays:skin-${play}`, SKIN_TIP, (skinId) => {
      void state.edit({ op: 'setClipSkin', clips, skinId });
    }),
  ];
}

/** `spec` of a style of `ctx`'s video: which play stands left is told by the side and the players. */
export function namedSide(
  { state, playNames }: Pick<PanelContext, 'state' | 'playNames'>,
  spec: OptionSpec,
): OptionSpec {
  if (spec.key !== LEFT_PLAY_KEY || spec.kind !== 'enum') return spec;
  const choices = spec.choices.map((choice, index) => ({
    ...choice,
    label: playNames[index]?.name ?? choice.label,
  }));
  return { ...spec, label: sideNames(state.timeline)[0], choices };
}

/** The two plays of the project by their side, what is written to all of one, and their swap. */
export function replaysRows(ctx: PanelContext): HTMLElement[] {
  const { state, playNames } = ctx;
  const { timeline } = state;
  if (timeline.others === undefined) return [];
  const left = leftPlayOf(timeline);
  const sides = [left, ...playsOf(timeline).filter((play) => play !== left)];
  const rows = sides.flatMap((play, side) => {
    const name = playNames.find((one) => one.play === play)?.name ?? '';
    const row = infoRow(sideNames(timeline)[side]!, name);
    tipWhenClipped(row.querySelector<HTMLElement>('.studio-row__value')!);
    return [row, ...skinRowOf(ctx, play)];
  });
  const swap = button('Swap sides', 'swap-sides', () => {
    void state.edit({ op: 'swapSides' });
  });
  withTip(swap, SWAP_TIP);
  const { opponent } = ctx;
  const change =
    opponent === null
      ? []
      : [button(`Change ${opponent.name}…`, 'change-opponent', () => opponent.change())];
  return [section('Replays'), ...rows, actions(swap, ...change)];
}
