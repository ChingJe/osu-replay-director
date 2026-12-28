/**
 * The "Skin & gameplay" rows of playfield clips and failure effects (the skin, the cursor size and
 * the switches), the hit sound row of game sound clips, and the `Skin` row of the clips that have
 * a skin of their own (a game sound clip, a skin element; with several kinds of clip selected, the
 * one row for all of them): each clip's own, or, with several clips selected, one value written to
 * each of them (a row where they differ says `Mixed`). Every change is one step of the history
 * (`setPlayfieldLook`, `setClipSkin`, `setHitsounds`); the cursor size slider makes its step when
 * it is let go.
 */

import type { SkinInfo } from '@ord/core';
import { primaryPlayfieldLook } from '@ord/core/edit';
import type {
  ElementClip,
  GameplayAudioClip,
  PlayfieldLook,
  StoryboardAudioClip,
  StoryboardClip,
} from '@ord/core/edit';
import { panelSkinOf } from '../../project/skin-selection.ts';
import type { PanelSkin, SelectionSkin } from '../../project/skin-selection.ts';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import { el } from '../../dom.ts';
import {
  HITSOUNDS_TIP,
  allHaveLook,
  lookOf,
  MIXED_TIP,
  SWITCH_ROWS,
  resetTip,
  sharedValue,
  switchPatch,
  switchShown,
} from '../../project/skin-gameplay.ts';
import type { LookClip, SwitchRow } from '../../project/skin-gameplay.ts';
import { skinOptionLabel, skinOptions } from '../../skin/skin-options.ts';
import { icon } from '../../ui/icons.ts';
import { formRow } from '../../ui/options-form.ts';
import { Select } from '../../ui/select.ts';
import { slider } from '../../ui/slider.ts';
import { createSwitch } from '../../ui/switch.ts';
import { withTip } from './parts.ts';
import { knownSkins, listSkins } from './skin-list.ts';
import type { PanelContext } from './context.ts';
import type { StudioState } from '../../project/studio-state.ts';

const SECTION_TIP =
  'Each playfield clip and failure effect keeps its own skin and gameplay look. Settings › Playback holds what new projects start with.';

/** What the `Skin` row of a clip that draws or plays with a skin of its own says on hover. */
const CLIP_SKIN_TIP =
  'The skin this clip draws with. It is this clip’s own; to change other clips too, select them together.';
const GAME_SOUND_SKIN_TIP =
  'The skin whose hit sounds and effects this clip plays. It is this clip’s own; it changes with the clip it is linked to (Alt-click selects one clip).';
const STORYBOARD_SKIN_TIP =
  'This beatmap’s storyboard asks for skin pictures: they are looked up in this skin first, then in the beatmap’s own files. It changes with the clips it is linked to (Alt-click selects one clip).';
const STORYBOARD_SOUND_SKIN_TIP =
  'The skin a sample the beatmap’s folder lacks is taken from. It is this clip’s own.';
const SELECTION_SKIN_TIP =
  'The skin every selected clip that has one draws or plays with. Mod icons are chosen on their own row.';

/**
 * The heading, with the reset at its right end: the clips selected take the look a new project
 * starts with (the skin, the cursor size and the switches: the layout preset's skin part when new
 * projects start from one that has it, else the settings') in one step. It is the clips' own values
 * that are written, so it changes no other clip.
 */
function heading(ctx: PanelContext, clips: readonly LookClip[]): HTMLElement {
  const { state, seed } = ctx;
  const same = allHaveLook(clips, seed.look, primaryPlayfieldLook(state.timeline));
  const reset = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'data-studio': 'skin-reset',
      'aria-label': 'Reset skin and gameplay to what new projects start with',
    },
  });
  reset.append(icon('rotate-ccw', 'sm'));
  reset.disabled = same;
  reset.dataset.tip = resetTip(same);
  reset.addEventListener('click', () => {
    void state.edit({
      op: 'setPlayfieldLook',
      clips: clips.map((clip) => clip.id),
      patch: { ...seed.look },
    });
  });
  return withTip(
    el('div', { class: 'studio-sec studio-sec--tools', attrs: { 'data-studio': 'skin-section' } }, [
      el('span', { text: 'Skin & gameplay' }),
      reset,
    ]),
    SECTION_TIP,
  );
}

/** Marks `row` as showing a value that differs between the clips selected. */
export function markMixed(row: HTMLElement): HTMLElement {
  row.dataset.mixed = 'true';
  row.dataset.tip = MIXED_TIP;
  return row;
}

/** The options of a `Skin` row that shows `shared` (null: `Mixed`, which lists the skins only). */
function optionsOf(skins: readonly SkinInfo[], shared: string | null) {
  return shared === null
    ? skins.map((skin) => ({ value: skin.id, label: skinOptionLabel(skin) }))
    : skinOptions(skins, shared);
}

/**
 * A `Skin` row that shows `shared` (null: `Mixed`) and calls `onChange` with the skin chosen; the
 * list of skins is the library's, the same for every clip that has a skin.
 */
export function skinPicker(
  shared: string | null,
  prop: string,
  tip: string,
  onChange: (skinId: string) => void,
): HTMLElement {
  const select = new Select<string>({
    label: 'Skin',
    name: 'clip-skin',
    small: true,
    options: optionsOf(knownSkins(), shared),
    value: shared,
    emptyLabel: 'Mixed',
    onChange,
  });
  // The list of skins comes from the library; the row names the skin meanwhile.
  void listSkins().then(
    (skins) => {
      if (!select.element.isConnected) return;
      select.setOptions(optionsOf(skins, shared));
      select.setValue(shared);
    },
    () => undefined,
  );
  const row = formRow('Skin', select.element, prop);
  return shared === null ? markMixed(row) : withTip(row, tip);
}

/** What the Skin rows in the panel of the clips `ids` show and write (see `panelSkinOf`). */
function panelSkin(state: StudioState, ids: readonly string[]): PanelSkin {
  return panelSkinOf(
    state.timeline,
    state.selected.clips,
    ids,
    currentStyles(),
    primaryPlayfieldLook(state.timeline),
  );
}

/**
 * The Skin row of playfield clips and failure effects: the skin of the clips (and of the clips of
 * their link, see `panelSkinOf`), `Mixed` when they differ.
 */
function skinRow(ctx: PanelContext, clips: readonly LookClip[]): HTMLElement {
  const { state } = ctx;
  const panel = panelSkin(
    state,
    clips.map((clip) => clip.id),
  );
  return skinPicker(
    panel.skinId,
    'playfield:skinId',
    'Built-in skins and those of your osu! folders and library.',
    (skinId) => {
      void state.edit({ op: 'setClipSkin', clips: [...panel.targets], skinId });
    },
  );
}

/** The Cursor size row: the step is made when the slider is let go. */
function cursorRow(ctx: PanelContext, clips: readonly LookClip[]): HTMLElement {
  const { state } = ctx;
  const ids = clips.map((clip) => clip.id);
  const base = primaryPlayfieldLook(state.timeline);
  const shared = sharedValue(clips.map((clip) => lookOf(clip, base).cursorSize));
  const row = formRow(
    'Cursor size',
    slider({
      name: 'clip-cursor-size',
      label: 'Cursor size',
      min: 0.5,
      max: 2,
      step: 0.05,
      value: shared ?? 1,
      ...(shared === null ? { blank: 'Mixed' } : {}),
      format: (value) => `${value.toFixed(2)}×`,
      onInput: () => undefined,
      onCommit: (cursorSize) => {
        if (cursorSize === shared) return;
        void state.edit({ op: 'setPlayfieldLook', clips: ids, patch: { cursorSize } });
      },
    }),
    'playfield:cursorSize',
  );
  return shared === null ? markMixed(row) : withTip(row, 'Relative to the skin’s cursor.');
}

function switchRow(ctx: PanelContext, clips: readonly LookClip[], row: SwitchRow): HTMLElement {
  const { state } = ctx;
  const ids = clips.map((clip) => clip.id);
  // `Ignore beatmap skin` goes with the skin: it follows the link as the Skin row does.
  const linked = row.key === 'ignoreBeatmapSkin' ? panelSkin(state, ids).ignoreBeatmapSkin : null;
  const shown =
    linked === null ? switchShown(clips, row, primaryPlayfieldLook(state.timeline)) : linked.value;
  const control = createSwitch({
    label: row.label,
    stateText: { on: '', off: '' },
    name: `clip-${row.key}`,
    checked: shown === true,
    mixed: shown === null,
    onChange: (on) => {
      if (linked !== null) {
        void state.edit({ op: 'setClipSkin', clips: [...linked.clips], ignoreBeatmapSkin: on });
        return;
      }
      const patch: Partial<PlayfieldLook> = switchPatch(row, on);
      void state.edit({ op: 'setPlayfieldLook', clips: ids, patch });
    },
  });
  const line = formRow(row.label, control, `playfield:${row.key}`);
  line.classList.add('studio-row--switch');
  return shown === null ? markMixed(line) : withTip(line, row.tip);
}

/**
 * The Skin & gameplay section of the playfield clips and failure effects `clips`, heading first.
 * `without` leaves out the rows another row covers for the same clips (the `Skin` and the
 * `Ignore beatmap skin` row of a selection of several kinds of clip).
 */
export function skinRows(
  ctx: PanelContext,
  clips: readonly LookClip[],
  without: { skin?: boolean; ignoreBeatmapSkin?: boolean } = {},
): HTMLElement[] {
  if (clips.length === 0) return [];
  return [
    heading(ctx, clips),
    ...(without.skin === true ? [] : [skinRow(ctx, clips)]),
    cursorRow(ctx, clips),
    ...SWITCH_ROWS.filter(
      (row) => !(without.ignoreBeatmapSkin === true && row.key === 'ignoreBeatmapSkin'),
    ).map((row) => switchRow(ctx, clips, row)),
  ];
}

/** The `Ignore beatmap skin` row of the clips `ids` that have it: `shown` is their value (null: they differ). */
function ignoreRow(state: StudioState, ids: string[], shown: boolean | null): HTMLElement {
  const control = createSwitch({
    label: 'Ignore beatmap skin',
    stateText: { on: '', off: '' },
    name: 'clip-ignoreBeatmapSkin',
    checked: shown === true,
    mixed: shown === null,
    onChange: (ignoreBeatmapSkin) => {
      void state.edit({ op: 'setClipSkin', clips: ids, ignoreBeatmapSkin });
    },
  });
  const line = formRow('Ignore beatmap skin', control, 'skin:ignoreBeatmapSkin');
  line.classList.add('studio-row--switch');
  const tip = SWITCH_ROWS.find((row) => row.key === 'ignoreBeatmapSkin')?.tip ?? '';
  return shown === null ? markMixed(line) : withTip(line, tip);
}

/**
 * The `Skin` row of the game sound clips `clips`: the skin whose sounds they play (and that of the
 * clips of their link); or of a storyboard's sounds: the skin a sample is taken from when the
 * beatmap's folder lacks it.
 */
export function gameSoundSkinRow(
  ctx: PanelContext,
  clips: readonly (GameplayAudioClip | StoryboardAudioClip)[],
): HTMLElement {
  const { state } = ctx;
  const panel = panelSkin(
    state,
    clips.map((clip) => clip.id),
  );
  const tip = clips.every((clip) => clip.kind === 'storyboardAudio')
    ? STORYBOARD_SOUND_SKIN_TIP
    : GAME_SOUND_SKIN_TIP;
  return skinPicker(panel.skinId, 'skin', tip, (skinId) => {
    void state.edit({ op: 'setClipSkin', clips: [...panel.targets], skinId });
  });
}

/**
 * The `Skin` and `Ignore beatmap skin` rows of the skin elements `clips` (the Style section's,
 * after the options), or of the storyboard clips of a storyboard that asks for the skin's pictures.
 */
export function elementSkinRows(
  state: StudioState,
  clips: readonly (ElementClip | StoryboardClip)[],
): HTMLElement[] {
  if (clips.length === 0) return [];
  const panel = panelSkin(
    state,
    clips.map((clip) => clip.id),
  );
  const tip = clips.every((clip) => clip.kind === 'storyboard')
    ? STORYBOARD_SKIN_TIP
    : CLIP_SKIN_TIP;
  return [
    skinPicker(panel.skinId, 'skin', tip, (skinId) => {
      void state.edit({ op: 'setClipSkin', clips: [...panel.targets], skinId });
    }),
    ignoreRow(
      state,
      [...(panel.ignoreBeatmapSkin?.clips ?? panel.targets)],
      panel.ignoreBeatmapSkin === null ? false : panel.ignoreBeatmapSkin.value,
    ),
  ];
}

/**
 * The `Skin` row of a selection of clips, whatever they are (`selectionSkinOf` says which have a
 * skin), and the `Ignore beatmap skin` row when some of them have the switch: one value written to
 * each clip that has it (`setClipSkin`), `Mixed` where they differ. The skin of mod icons is not
 * part of it.
 */
export function selectionSkinRows(ctx: PanelContext, selection: SelectionSkin): HTMLElement[] {
  const { state } = ctx;
  const ids = selection.clips.map((clip) => clip.id);
  const rows = [
    skinPicker(selection.skinId, 'skin', SELECTION_SKIN_TIP, (skinId) => {
      void state.edit({ op: 'setClipSkin', clips: ids, skinId });
    }),
  ];
  if (selection.ignoreBeatmapSkin !== null) {
    const { clips, value } = selection.ignoreBeatmapSkin;
    rows.push(ignoreRow(state, [...clips], value));
  }
  return rows;
}

/** The Ignore beatmap hitsounds row of the game sound clips `clips`. */
export function hitsoundsRow(ctx: PanelContext, clips: readonly GameplayAudioClip[]): HTMLElement {
  const { state } = ctx;
  const ids = clips.map((clip) => clip.id);
  const shown = sharedValue(clips.map((clip) => clip.ignoreBeatmapHitsounds));
  const control = createSwitch({
    label: 'Ignore beatmap hitsounds',
    stateText: { on: '', off: '' },
    name: 'clip-ignoreBeatmapHitsounds',
    checked: shown === true,
    mixed: shown === null,
    onChange: (ignore) => {
      void state.edit({ op: 'setHitsounds', clips: ids, ignore });
    },
  });
  const line = formRow('Ignore beatmap hitsounds', control, 'hitsounds:ignoreBeatmapHitsounds');
  line.classList.add('studio-row--switch');
  return shown === null ? markMixed(line) : withTip(line, HITSOUNDS_TIP);
}
