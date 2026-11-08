/**
 * The pivot of a video group in the property panel: Auto (the centre of the members, which moves
 * as they do) or Fixed (a point of the picture, with its X and Y). Every change is the
 * `groupPivot` edit at the playhead, which moves the group's position along so that the picture
 * at the playhead stays as it is.
 */

import { groupPivot, TRANSFORM_LIMITS } from '@ord/core/edit';
import type { TimelineEdit, Vec2, VideoGroup } from '@ord/core/edit';
import { REFERENCE_FRAME } from '@ord/core';
import { el } from '../../dom.ts';
import { Segmented } from '../../ui/segmented.ts';
import { formRow, numberField } from '../../ui/options-form.ts';
import type { PanelContext } from './context.ts';
import { onFrame } from '../timeline/axis.ts';
import { note } from './parts.ts';

type PivotMode = 'auto' | 'fixed';

const FIELDS = [
  { name: 'x', prefix: 'X', max: TRANSFORM_LIMITS.position.x },
  { name: 'y', prefix: 'Y', max: TRANSFORM_LIMITS.position.y },
] as const;

/** The pivot a group has at video time `at` (its auto value included); the frame's centre when it cannot be worked out. */
function pivotNow(ctx: PanelContext, group: Readonly<VideoGroup>, at: number): Vec2 {
  try {
    return groupPivot(
      ctx.state.timeline,
      group.id,
      at,
      ctx.state.editContext().resolvedRects,
      ctx.frameMs,
    );
  } catch {
    return [REFERENCE_FRAME.width / 2, REFERENCE_FRAME.height / 2];
  }
}

/** The rows of a video group's pivot: the choice, the fields when fixed, and what each means. */
export function pivotRows(ctx: PanelContext, group: Readonly<VideoGroup>): HTMLElement[] {
  const { state } = ctx;
  const fixed = group.adjust.pivot !== null;
  /** The playhead on the frame grid, as the edit takes it. */
  const frameNow = (): number => onFrame(ctx.playheadNow(), ctx.frameMs);
  const edit = (pivot: Vec2 | null, at = frameNow()): TimelineEdit => ({
    op: 'groupPivot',
    group: group.id,
    at,
    pivot,
  });
  const mode: Segmented<PivotMode> = new Segmented<PivotMode>({
    label: 'Pivot',
    name: 'group-pivot-mode',
    value: fixed ? 'fixed' : 'auto',
    options: [
      { value: 'auto', label: 'Auto' },
      { value: 'fixed', label: 'Fixed' },
    ],
    onChange: (value) => {
      const at = frameNow();
      const next = value === 'auto' ? null : pivotNow(ctx, group, at);
      // A refusal (a locked group) leaves the choice where it was.
      if (!state.edit(edit(next, at)).ok) mode.setValue(fixed ? 'fixed' : 'auto');
    },
  });
  const rows: HTMLElement[] = [formRow('Pivot', mode.element)];
  if (!fixed) {
    rows.push(
      note(
        'The pivot follows the members. When the group scales or turns, members can drift as others come and go; set it to Fixed to avoid that.',
      ),
    );
  } else {
    /** The pivot now: a field edited right after the other builds on the one before. */
    const current = (): Vec2 => {
      const found = state.timeline.groups.find((entry) => entry.id === group.id);
      const pivot = found?.kind === 'video' ? found.adjust.pivot : null;
      return pivot === null ? [...group.adjust.pivot!] : [pivot[0], pivot[1]];
    };
    const fields = FIELDS.map((field, index) =>
      numberField({
        value: group.adjust.pivot![index]!,
        name: `group-pivot-${field.name}`,
        prefix: field.prefix,
        scrub: {
          perPixel: 1,
          min: -field.max,
          max: field.max,
          decimals: 2,
          live: (value) => {
            const next = current();
            next[index] = value;
            state.previewEdit(edit(next));
          },
          end: () => state.finish(`Move the pivot of ${group.name}`),
          cancel: () => state.cancel(),
        },
        onCommit: (value) => {
          const next = current();
          next[index] = Math.min(field.max, Math.max(-field.max, value));
          state.edit(edit(next));
        },
      }),
    );
    rows.push(
      el('div', { class: 'studio-row studio-row--prop', attrs: { 'data-prop': 'pivot' } }, [
        el('span', { class: 'studio-row__label', text: 'Point' }),
        el('div', { class: 'studio-fields studio-fields--2' }, fields),
      ]),
      note(
        'Drag the cross on the monitor or type a point. The group’s position moves along, so the picture at the playhead stays as it is.',
      ),
    );
  }
  const { scale, rotation } = group.adjust;
  if (scale.keys.length > 0 || rotation.keys.length > 0) {
    rows.push(
      note(
        'The scale or rotation has keyframes: changing the pivot keeps only the frame at the playhead as it is; other frames can shift.',
      ),
    );
  }
  return rows;
}
