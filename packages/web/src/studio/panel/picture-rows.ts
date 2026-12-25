/**
 * The rows of background and storyboard clips: how dark their picture is, and for backgrounds the
 * blur and the following of the cursor; one clip's own, or one value written to each selected.
 */

import { BACKGROUND_LIMITS } from '@ord/core/edit';
import type { BackgroundClip, StoryboardClip, TimelineEdit } from '@ord/core/edit';
import { MIXED_TIP, sharedValue } from '../../project/skin-gameplay.ts';
import { formRow, numberField } from '../../ui/options-form.ts';
import type { PanelContext } from './context.ts';
import { withTip } from './parts.ts';

type PictureClip = BackgroundClip | StoryboardClip;

interface Row {
  readonly field: 'dim' | 'blur' | 'follow';
  readonly label: string;
  readonly name: string;
  readonly unit: string;
  /** How many times the stored value the field shows. */
  readonly scale: number;
  readonly perPixel: number;
  /** The history's name for a drag of the field. */
  readonly history: string;
  readonly tip?: string;
}

/** `shared` is what the field shows, in stored units; null: the clips differ. */
function pictureRow(
  ctx: PanelContext,
  clips: readonly PictureClip[],
  row: Row,
  shared: number | null,
): HTMLElement {
  const { state } = ctx;
  const edit = (shown: number): TimelineEdit => {
    const patch: Partial<Record<Row['field'], number>> = { [row.field]: shown / row.scale };
    return clips.length === 1
      ? { op: 'setClip', clip: clips[0]!.id, patch, alone: false }
      : { op: 'setClips', clips: clips.map((clip) => clip.id), patch };
  };
  const limits = BACKGROUND_LIMITS[row.field];
  const field = numberField({
    value: shared === null ? null : shared * row.scale,
    name: row.name,
    unit: row.unit,
    step: 1,
    scrub: {
      perPixel: row.perPixel,
      min: limits.min * row.scale,
      max: limits.max * row.scale,
      decimals: 0,
      live: (shown) => state.previewEdit(edit(shown)),
      end: () => {
        state.finish(row.history);
      },
      cancel: () => state.cancel(),
    },
    onCommit: (shown) => state.edit(edit(shown)),
  });
  const line = formRow(row.label, field, row.field);
  if (shared === null) {
    field.querySelector('input')!.placeholder = 'Mixed';
    line.dataset.mixed = 'true';
    return withTip(line, MIXED_TIP);
  }
  return row.tip === undefined ? line : withTip(line, row.tip);
}

/** `Dim` of `clips`; `Blur` and `Follow cursor` too when every one of them is a background. */
export function pictureRows(ctx: PanelContext, clips: readonly PictureClip[]): HTMLElement[] {
  const storyboard = clips.every((clip) => clip.kind === 'storyboard');
  const dim = pictureRow(
    ctx,
    clips,
    {
      field: 'dim',
      label: 'Dim',
      name: storyboard ? 'storyboard-dim' : 'background-dim',
      unit: '%',
      scale: 100,
      perPixel: 0.5,
      history: storyboard ? 'Dim the storyboard' : 'Dim the background',
    },
    sharedValue(clips.map((clip) => clip.dim)),
  );
  const backgrounds = clips.filter((clip): clip is BackgroundClip => clip.kind === 'background');
  if (backgrounds.length !== clips.length) return [dim];
  return [
    dim,
    pictureRow(
      ctx,
      backgrounds,
      {
        field: 'blur',
        label: 'Blur',
        name: 'background-blur',
        unit: 'px',
        scale: 1,
        perPixel: 0.25,
        history: 'Blur the background',
      },
      sharedValue(backgrounds.map((clip) => clip.blur)),
    ),
    pictureRow(
      ctx,
      backgrounds,
      {
        field: 'follow',
        label: 'Follow cursor',
        name: 'background-follow',
        unit: '%',
        scale: 100,
        perPixel: 0.1,
        history: 'Make the background follow the cursor',
        tip: 'The picture is enlarged a little and drifts to the side the cursor is on.',
      },
      sharedValue(backgrounds.map((clip) => clip.follow ?? 0)),
    ),
  ];
}
