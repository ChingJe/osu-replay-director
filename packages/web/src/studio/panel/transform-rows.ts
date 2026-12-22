/**
 * The Transform section of the property panel. For an element clip its rows are, in order:
 * Position (the top-left corner of its box plus its offset), Size (the box's width and height; a
 * style that keeps its proportions takes the other side along), Scale, Rotation, Opacity, Crop and
 * Anchor. A playfield, card, background or failure clip has the animated rows only. The heading's
 * button puts the transform back to its default place. Position, Scale, Rotation, Opacity and
 * Crop have keyframes; Size and Anchor are static.
 */

import { ANCHORS, ELEMENT_TYPE_INFO, LAYOUT_RECT_LIMITS, MIN_BOX_SIDE } from '@ord/core';
import type { Anchor, FrameShape, LayoutRect } from '@ord/core';
import { lookKey, shapeOf } from '@ord/core/edit';
import type { ElementClip, VideoClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { sizeKeepsAspect, styleDefaultBox } from '../../render/hud/hud-styles.ts';
import { icon } from '../../ui/icons.ts';
import { numberField } from '../../ui/options-form.ts';
import { Select } from '../../ui/select.ts';
import type { PanelContext } from './context.ts';
import { propertyRow } from './property-row.ts';
import { withTip } from './parts.ts';

const ANCHOR_LABELS: Readonly<Record<Anchor, string>> = {
  auto: 'Auto',
  left: 'Left',
  center: 'Centre',
  right: 'Right',
};

/** The box an element clip is drawn in now (its own rectangle, or the one its style draws); null when it is not drawn. */
function boxOfElement(ctx: PanelContext, clip: Readonly<ElementClip>): LayoutRect | null {
  return clip.transform.rect ?? ctx.boxes.get(lookKey(clip)) ?? null;
}

/** The text of the Reset button's tip for a single clip: where it goes. */
function resetTip(clip: Readonly<VideoClip>, shape: FrameShape): string {
  const rest = '100 %, 0°, opaque, not cropped, no keyframes';
  if (clip.kind === 'playfield') return `Reset to the playfield's default place: ${rest}`;
  if (clip.kind !== 'element') return `Reset to the whole picture: ${rest}`;
  const name = ELEMENT_TYPE_INFO[clip.type].name;
  const box = styleDefaultBox(clip, shape);
  const place =
    box === null
      ? "the skin's own place"
      : `X ${box.x}, Y ${box.y}, W ${box.width}, H ${box.height}`;
  return `Reset to the default place of ${name}: ${place}, ${rest}, anchor Auto`;
}

/** The section heading with the Reset button, for the clips `clips` (the tip says where they go). */
export function transformHeading(
  ctx: PanelContext,
  clips: readonly string[],
  tip: string,
): HTMLElement {
  const reset = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: {
      type: 'button',
      'data-studio': 'transform-reset',
      'aria-label': 'Reset transform',
    },
  });
  reset.append(icon('rotate-ccw', 'sm'));
  reset.dataset.tip = tip;
  reset.addEventListener('click', () => {
    void ctx.state.edit({ op: 'resetTransform', clips: [...clips] });
  });
  return el(
    'div',
    { class: 'studio-sec studio-sec--tools', attrs: { 'data-studio': 'transform' } },
    [el('span', { text: 'Transform' }), reset],
  );
}

/** A row without keyframes: the label, an empty place where the keyframe buttons are, and the control. */
function plainRow(label: string, property: string, control: HTMLElement): HTMLElement {
  return el(
    'div',
    {
      class: 'studio-row studio-row--prop',
      attrs: { 'data-prop': property, 'data-focus-key': property },
    },
    [el('span', { class: 'studio-row__label', text: label }), el('span'), control],
  );
}

/** The Size row: the box's width and height. */
function sizeRow(ctx: PanelContext, clip: Readonly<ElementClip>, name: string): HTMLElement {
  const { state } = ctx;
  const box = boxOfElement(ctx, clip);
  const keeps = sizeKeepsAspect(clip.type, clip.styleId);
  const field = (side: 'width' | 'height', prefix: string): HTMLElement =>
    numberField({
      value: box === null ? null : box[side],
      name: `prop-size-${side === 'width' ? 'w' : 'h'}`,
      prefix,
      scrub: {
        perPixel: 1,
        min: MIN_BOX_SIDE,
        max: LAYOUT_RECT_LIMITS.size.max,
        decimals: 0,
        live: (value) =>
          state.previewEdit({ op: 'setSize', clip: clip.id, [side]: Math.round(value) }),
        end: () => {
          state.finish(`Size of ${name}`);
        },
        cancel: () => state.cancel(),
      },
      onCommit: (value) => {
        void state.edit({
          op: 'setSize',
          clip: clip.id,
          [side]: Math.min(
            LAYOUT_RECT_LIMITS.size.max,
            Math.max(MIN_BOX_SIDE, Math.round(value * 100) / 100),
          ),
        });
      },
    });
  const row = plainRow(
    'Size',
    'size',
    el('div', { class: 'studio-fields studio-fields--2' }, [
      field('width', 'W'),
      field('height', 'H'),
    ]),
  );
  if (box === null) {
    row.inert = true;
    row.classList.add('studio-row--off');
    row.dataset.tip = 'It is not drawn at the playhead';
  } else if (keeps) {
    row.dataset.tip = 'Keeps its proportions: the other side follows';
  }
  return row;
}

/** The Anchor row: how the box keeps its place in an output that is not 16:9. */
function anchorRow(ctx: PanelContext, clip: Readonly<ElementClip>): HTMLElement {
  const select = new Select<Anchor>({
    label: 'Anchor',
    name: 'clip-anchor',
    small: true,
    options: ANCHORS.map((anchor) => ({ value: anchor, label: ANCHOR_LABELS[anchor] })),
    value: clip.anchor,
    onChange: (anchor) => void ctx.state.edit({ op: 'setAnchor', clips: [clip.id], anchor }),
  });
  return withTip(
    plainRow('Anchor', 'anchor', select.element),
    'Which edge or the centre of the picture the box keeps its distance from in an output that is not 16:9',
  );
}

/** The Transform section of the video clip `clip`: its heading and rows. */
export function transformRows(
  ctx: PanelContext,
  clip: Readonly<VideoClip>,
  name: string,
): HTMLElement[] {
  const owner = { id: clip.id };
  const element = clip.kind === 'element' ? clip : null;
  const box = element === null ? null : boxOfElement(ctx, element);
  // The offset is shown from the box's corner (a clip that is not drawn is shown from 0).
  const origin: [number, number] = box === null ? [0, 0] : [box.x, box.y];
  const rows = [
    transformHeading(ctx, [clip.id], resetTip(clip, shapeOf(ctx.state.project.timeline))),
  ];
  const animated = (property: Parameters<typeof propertyRow>[2]) =>
    propertyRow(ctx, owner, property, name, property === 'position' ? origin : undefined);
  rows.push(animated('position'));
  if (element !== null) rows.push(sizeRow(ctx, element, name));
  rows.push(animated('scale'), animated('rotation'), animated('opacity'), animated('crop'));
  if (element !== null) rows.push(anchorRow(ctx, element));
  return rows;
}
