/**
 * The "Skin & gameplay" rows of playfield clips (the skin, the cursor size and the switches) and
 * the hit sound row of game sound clips: each clip's own, or, with several clips selected, one
 * value written to each of them (a row where they differ says `Mixed`). Every change is one step
 * of the history (`setPlayfieldLook`, `setHitsounds`); the cursor size slider makes its step when
 * it is let go.
 */

import type { SkinInfo } from '@ord/core';
import type { GameplayAudioClip, PlayfieldClip, PlayfieldLook } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { call } from '../../ipc.ts';
import {
  HITSOUNDS_TIP,
  allHaveLook,
  MIXED_TIP,
  SWITCH_ROWS,
  resetTip,
  sharedValue,
  switchPatch,
  switchShown,
} from '../../project/skin-gameplay.ts';
import type { SwitchRow } from '../../project/skin-gameplay.ts';
import { skinOptionLabel, skinOptions } from '../../skin/skin-options.ts';
import { icon } from '../../ui/icons.ts';
import { formRow } from '../../ui/options-form.ts';
import { Select } from '../../ui/select.ts';
import { slider } from '../../ui/slider.ts';
import { createSwitch } from '../../ui/switch.ts';
import { withTip } from './parts.ts';
import type { PanelContext } from './context.ts';

const SECTION_TIP =
  'Each playfield clip keeps its own skin and gameplay look. Settings › Playback holds what new projects start with.';

/**
 * The heading, with the reset at its right end: the clips selected take the look a new project
 * starts with (the skin, the cursor size and the switches: the layout preset's skin part when new
 * projects start from one that has it, else the settings') in one step. It is the clips' own values
 * that are written, so it changes no other clip.
 */
function heading(ctx: PanelContext, clips: readonly PlayfieldClip[]): HTMLElement {
  const { state, seed } = ctx;
  const same = allHaveLook(clips, seed.look);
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
function markMixed(row: HTMLElement): HTMLElement {
  row.dataset.mixed = 'true';
  row.dataset.tip = MIXED_TIP;
  return row;
}

/** The Skin row: the skin of the clips, `Mixed` when they differ. */
function skinRow(ctx: PanelContext, clips: readonly PlayfieldClip[]): HTMLElement {
  const { state } = ctx;
  const ids = clips.map((clip) => clip.id);
  const shared = sharedValue(clips.map((clip) => clip.look.skinId));
  const select = new Select<string>({
    label: 'Skin',
    name: 'clip-skin',
    small: true,
    options: shared === null ? [] : skinOptions([], shared),
    value: shared,
    emptyLabel: 'Mixed',
    onChange: (skinId) => {
      void state.edit({ op: 'setPlayfieldLook', clips: ids, patch: { skinId } });
    },
  });
  // The list of skins comes from the library; the row names the skin meanwhile.
  void call('library.listSkins', {}).then(
    (skins: SkinInfo[]) => {
      if (!select.element.isConnected) return;
      select.setOptions(
        shared === null
          ? skins.map((skin) => ({ value: skin.id, label: skinOptionLabel(skin) }))
          : skinOptions(skins, shared),
      );
      select.setValue(shared);
    },
    () => undefined,
  );
  const row = formRow('Skin', select.element, 'playfield:skinId');
  return shared === null
    ? markMixed(row)
    : withTip(row, 'Built-in skins and those of your osu! folders and library.');
}

/** The Cursor size row: the step is made when the slider is let go. */
function cursorRow(ctx: PanelContext, clips: readonly PlayfieldClip[]): HTMLElement {
  const { state } = ctx;
  const ids = clips.map((clip) => clip.id);
  const shared = sharedValue(clips.map((clip) => clip.look.cursorSize));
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

function switchRow(
  ctx: PanelContext,
  clips: readonly PlayfieldClip[],
  row: SwitchRow,
): HTMLElement {
  const { state } = ctx;
  const ids = clips.map((clip) => clip.id);
  const shown = switchShown(clips, row);
  const control = createSwitch({
    label: row.label,
    stateText: { on: '', off: '' },
    name: `clip-${row.key}`,
    checked: shown === true,
    mixed: shown === null,
    onChange: (on) => {
      const patch: Partial<PlayfieldLook> = switchPatch(row, on);
      void state.edit({ op: 'setPlayfieldLook', clips: ids, patch });
    },
  });
  const line = formRow(row.label, control, `playfield:${row.key}`);
  line.classList.add('studio-row--switch');
  return shown === null ? markMixed(line) : withTip(line, row.tip);
}

/** The Skin & gameplay section of the playfield clips `clips`, heading first. */
export function skinRows(ctx: PanelContext, clips: readonly PlayfieldClip[]): HTMLElement[] {
  if (clips.length === 0) return [];
  return [
    heading(ctx, clips),
    skinRow(ctx, clips),
    cursorRow(ctx, clips),
    ...SWITCH_ROWS.map((row) => switchRow(ctx, clips, row)),
  ];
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
