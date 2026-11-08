/**
 * The rows of the property panel for the animated properties of a clip (Position, Scale,
 * Rotation, Opacity, Crop) and of a group (its adjustments): the number fields for the value at
 * the playhead, and the keyframe controls (the diamond adds a keyframe at the playhead or deletes
 * the one there, the arrows jump to the previous and next one). Typing or dragging a field sets
 * the value at the playhead: the property's own value, or, when it has keyframes, the keyframe
 * there (a new one when there is none). A drag shows live and is one step of the history.
 */

import { cropAt, numberAt, TRANSFORM_LIMITS, vec2At } from '@ord/core/edit';
import type { Animated, Crop, TimelineEdit, Vec2 } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';
import { numberField } from '../../ui/options-form.ts';
import { addKey, deleteKeys, selectionAt } from '../timeline/key-actions.ts';
import {
  animatedOf,
  groupProperties,
  keyBase,
  neighbourKeyTime,
  CLIP_PROPERTIES,
} from '../timeline/key-model.ts';
import type { KeyOwner, KeyProperty } from '../timeline/key-model.ts';
import type { PanelContext } from './context.ts';

/** One number field of a property. */
interface FieldDef {
  /** The field's name for tests, after `prop-<property>-`; empty for the only field. */
  readonly name: string;
  readonly prefix?: string;
  readonly unit?: string;
  /** How much a pixel of a drag changes the shown number (before the modifier keys). */
  readonly perPixel: number;
  readonly min: number;
  readonly max: number;
  readonly decimals: number;
}

/** How a property's value is read as the numbers its fields show, and put back. */
interface PropertyDef {
  readonly fields: readonly FieldDef[];
  /** The shown numbers of the value at `rel` (the keys' time). */
  read(animated: Readonly<Animated<never>>, rel: number): number[];
  /** The value for shown numbers. */
  write(shown: readonly number[]): unknown;
}

const round = (value: number): number => Math.round(value * 1e6) / 1e6;

const PERCENT: FieldDef = {
  name: '',
  unit: '%',
  perPixel: 0.5,
  min: 0,
  max: 100,
  decimals: 1,
};

const DEFINITIONS: Readonly<Record<KeyProperty, PropertyDef>> = {
  position: {
    fields: [
      {
        name: 'x',
        prefix: 'X',
        perPixel: 1,
        min: -TRANSFORM_LIMITS.position.x,
        max: TRANSFORM_LIMITS.position.x,
        decimals: 2,
      },
      {
        name: 'y',
        prefix: 'Y',
        perPixel: 1,
        min: -TRANSFORM_LIMITS.position.y,
        max: TRANSFORM_LIMITS.position.y,
        decimals: 2,
      },
    ],
    read: (animated, rel) => [...vec2At(animated as Animated<Vec2>, rel)],
    write: (shown) => [shown[0], shown[1]],
  },
  scale: {
    fields: [{ ...PERCENT, min: 1, max: 2000 }],
    read: (animated, rel) => [round(numberAt(animated as Animated<number>, rel) * 100)],
    write: (shown) => round(shown[0]! / 100),
  },
  rotation: {
    fields: [{ name: '', unit: '°', perPixel: 0.5, min: -3600, max: 3600, decimals: 1 }],
    read: (animated, rel) => [numberAt(animated as Animated<number>, rel)],
    write: (shown) => shown[0],
  },
  opacity: {
    fields: [PERCENT],
    read: (animated, rel) => [round(numberAt(animated as Animated<number>, rel) * 100)],
    write: (shown) => round(shown[0]! / 100),
  },
  crop: {
    fields: ['l', 't', 'r', 'b'].map((side) => ({
      ...PERCENT,
      name: side,
      prefix: side.toUpperCase(),
      max: 99,
    })),
    read: (animated, rel) =>
      cropAt(animated as Animated<Crop>, rel).map((side) => round(side * 100)),
    write: (shown) => shown.map((side) => round(side / 100)),
  },
  volumeDb: {
    fields: [{ name: '', unit: 'dB', perPixel: 0.1, min: -60, max: 12, decimals: 1 }],
    read: (animated, rel) => [numberAt(animated as Animated<number>, rel)],
    write: (shown) => shown[0],
  },
};

const LABELS: Readonly<Record<KeyProperty, string>> = {
  position: 'Position',
  scale: 'Scale',
  rotation: 'Rotation',
  opacity: 'Opacity',
  crop: 'Crop',
  volumeDb: 'Volume',
};

/** The edit that sets `property` of `owner` to `value` at the playhead. */
function setEdit(owner: KeyOwner, property: KeyProperty, at: number, value: unknown): TimelineEdit {
  return owner.kind === 'clip'
    ? { op: 'setProperty', clip: owner.id, property: property as never, at, value }
    : { op: 'setGroupProperty', group: owner.id, property: property as never, at, value };
}

/** The small buttons before the fields: previous keyframe, the diamond, next keyframe. */
function keyControls(
  ctx: PanelContext,
  owner: KeyOwner,
  property: KeyProperty,
  label: string,
): HTMLElement {
  const { state, frameMs, playhead } = ctx;
  const has = selectionAt(state, owner, property, playhead, frameMs) !== null;
  const make = (act: string, tip: string, content: Node, pressed?: boolean): HTMLButtonElement => {
    const node = el(
      'button',
      {
        class: 'tl-btn',
        attrs: {
          type: 'button',
          'data-act': act,
          'data-tip': tip,
          'aria-label': tip,
          ...(pressed === undefined ? {} : { 'aria-pressed': String(pressed) }),
        },
      },
      [content],
    );
    return node;
  };
  const toggle = make(
    'prop-key-toggle',
    has
      ? `Delete the ${label} keyframe at the playhead`
      : `Add a ${label} keyframe at the playhead`,
    el('i', { class: 'tl-keytoggle' }),
    has,
  );
  toggle.addEventListener('click', () => {
    const now = ctx.playheadNow();
    const there = selectionAt(state, owner, property, now, frameMs);
    if (there !== null) {
      deleteKeys(state, there);
      ctx.keys.clear();
      return;
    }
    const added = addKey(state, owner, property, now, frameMs);
    if (added !== null) ctx.keys.select(added);
  });
  const jump = (direction: -1 | 1): void => {
    const at = neighbourKeyTime(
      state.timeline,
      owner,
      property,
      ctx.playheadNow(),
      direction,
      frameMs / 2,
    );
    if (at === null) state.say(`No ${direction < 0 ? 'earlier' : 'later'} keyframe`);
    else ctx.seek(at);
  };
  const previous = make('prop-key-prev', 'Previous keyframe', icon('chevron-left', 'sm'));
  const next = make('prop-key-next', 'Next keyframe', icon('chevron-right', 'sm'));
  previous.addEventListener('click', () => jump(-1));
  next.addEventListener('click', () => jump(1));
  return el('span', { class: 'studio-keys', attrs: { 'data-prop-keys': property } }, [
    previous,
    toggle,
    next,
  ]);
}

/**
 * The row of `property` of `owner`: its name, the keyframe controls and one field for each
 * number of its value at the playhead. `name` is what the history calls the owner.
 */
function propertyRow(
  ctx: PanelContext,
  owner: KeyOwner,
  property: KeyProperty,
  name: string,
): HTMLElement {
  const { state } = ctx;
  const definition = DEFINITIONS[property];
  const animated = animatedOf(state.timeline, owner, property);
  const label = LABELS[property];
  const rel = ctx.playhead - keyBase(state.timeline, owner);
  const shown = animated === null ? [] : definition.read(animated as never, rel);
  const history = `${label} of ${name}`;
  const edit = (values: readonly number[]): TimelineEdit =>
    setEdit(owner, property, ctx.playheadNow(), definition.write(values));
  /**
   * The value's numbers as the project has them now, at the playhead now: a field edited right
   * after another (X, then Y within one frame) builds on the one before, not on what the panel
   * was drawn with.
   */
  const valuesNow = (): number[] => {
    const current = animatedOf(state.timeline, owner, property);
    return current === null
      ? [...shown]
      : definition.read(current as never, ctx.playheadNow() - keyBase(state.timeline, owner));
  };
  const fields = definition.fields.map((field, index) => {
    return numberField({
      value: shown[index] ?? 0,
      name: `prop-${property}${field.name === '' ? '' : `-${field.name}`}`,
      ...(field.prefix === undefined ? {} : { prefix: field.prefix }),
      ...(field.unit === undefined ? {} : { unit: field.unit }),
      scrub: {
        perPixel: field.perPixel,
        min: field.min,
        max: field.max,
        decimals: field.decimals,
        live: (value) => {
          const next = valuesNow();
          next[index] = value;
          state.previewEdit(edit(next));
        },
        end: () => {
          state.finish(history);
        },
        cancel: () => state.cancel(),
      },
      onCommit: (value) => {
        const next = valuesNow();
        next[index] = Math.min(field.max, Math.max(field.min, value));
        state.edit(edit(next));
      },
    });
  });
  const keyed = (animated?.keys.length ?? 0) > 0;
  const row = el(
    'div',
    { class: 'studio-row studio-row--prop', attrs: { 'data-prop': property } },
    [
      el('span', {
        class: 'studio-row__label',
        text: label,
        attrs: { 'data-keyed': String(keyed) },
      }),
      keyControls(ctx, owner, property, label),
      el('div', { class: `studio-fields studio-fields--${fields.length}` }, fields),
    ],
  );
  return row;
}

/** The rows of a video clip's animated properties. */
export function clipPropertyRows(ctx: PanelContext, clip: string, name: string): HTMLElement[] {
  return CLIP_PROPERTIES.map(({ id }) => propertyRow(ctx, { kind: 'clip', id: clip }, id, name));
}

/** The rows of a group's adjustments. */
export function groupPropertyRows(ctx: PanelContext, group: string, name: string): HTMLElement[] {
  const found = ctx.state.timeline.groups.find((entry) => entry.id === group);
  if (found === undefined) return [];
  return groupProperties(found).map(({ id }) =>
    propertyRow(ctx, { kind: 'group', id: group }, id, name),
  );
}
