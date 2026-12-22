/**
 * What the thumbnail editor's property sections share: how they change the selected element (one
 * step of the history per change; sliders show theirs live) and the rows several kinds have (a
 * slider of a number, a fill, a colour).
 */

import type {
  AssetRef,
  Fill,
  FillDirection,
  ThumbnailColour,
  ThumbnailData,
  ThumbnailElement,
} from '@ord/core';
import { formRow } from '../ui/options-form.ts';
import { choice, colour, slider } from './property-controls.ts';
import type { UndrawnState } from './render.ts';

/** The actions of an element (the buttons over its properties, and its menu on the canvas). */
export type ElementAction = 'reset' | 'duplicate' | 'hide' | 'front' | 'back' | 'delete';

export interface PropertiesConfig {
  /** The element selected, as shown now; undefined for none. */
  element(): ThumbnailElement | undefined;
  /**
   * The element `id` as the project keeps it now (the panel may have been drawn before a change
   * made while one of its fields was being typed in); undefined when it is gone.
   */
  current(id: string): ThumbnailElement | undefined;
  data(): ThumbnailData;
  /** Why the badge `id` is left out of the picture; null when it is drawn (or not a badge). */
  undrawn(id: string): UndrawnState | null;
  accent(): string;
  preview(id: string, change: Partial<ThumbnailElement>): void;
  cancel(): void;
  finish(label: string): void;
  commit(id: string, change: Partial<ThumbnailElement>, label: string): void;
  act(action: ElementAction): void;
  /** The pictures of the project a thumbnail can show. */
  pictures(): readonly AssetRef[];
  /** Shows the open dialog for a picture of the asset folder; null when cancelled or refused. */
  pickPicture(): Promise<AssetRef | null>;
}

export const FONTS = [
  ['sans', 'Sans'],
  ['condensed', 'Condensed'],
  ['rounded', 'Rounded'],
] as const;

/** Changes and keeps one field of an element; sliders show it live. */
export type Editor<E extends ThumbnailElement> = {
  readonly element: E;
  /** The element as the project keeps it now: what a change of one of its parts merges into. */
  current(): E;
  set(change: Partial<E>, label: string): void;
  live(change: Partial<E>): void;
  cancel(): void;
  done(label: string): void;
};

export function editor<E extends ThumbnailElement>(
  config: PropertiesConfig,
  element: E,
): Editor<E> {
  return {
    element,
    current: () => {
      const now = config.current(element.id);
      return now?.type === element.type ? (now as E) : element;
    },
    set: (change, label) => config.commit(element.id, change, `${label} of ${element.name}`),
    live: (change) => config.preview(element.id, change),
    cancel: () => config.cancel(),
    done: (label) => config.finish(`${label} of ${element.name}`),
  };
}

/** A slider of one number of an element. */
export function numberSlider<E extends ThumbnailElement>(
  edit: Editor<E>,
  label: string,
  value: number,
  range: { min: number; max: number; step: number; unit?: string; percent?: boolean },
  change: (value: number) => Partial<E>,
): HTMLElement {
  return formRow(
    label,
    slider({
      name: label,
      value,
      ...range,
      live: (next) => edit.live(change(next)),
      cancel: () => edit.cancel(),
      commit: (next) => {
        edit.live(change(next));
        edit.done(label);
      },
    }),
  );
}

/**
 * The rows of a fill: solid or gradient, its colours and (for shapes) its direction. `current`
 * reads the fill as kept now, which each change is made to.
 */
export function fillRows<E extends ThumbnailElement>(
  edit: Editor<E>,
  current: () => Fill,
  accent: string,
  directions: boolean,
  change: (fill: Fill) => Partial<E>,
): HTMLElement[] {
  const fill = current();
  const firstOf = (of: Fill): ThumbnailColour => (of.kind === 'solid' ? of.colour : of.from);
  const first = firstOf(fill);
  const rows = [
    formRow(
      'Type',
      choice({
        name: 'Fill type',
        value: fill.kind,
        options: [
          ['solid', 'Solid'],
          ['gradient', 'Gradient'],
        ],
        commit: (kind) => {
          const now = current();
          if (now.kind === kind) return;
          const colour = firstOf(now);
          edit.set(
            change(
              kind === 'solid'
                ? { kind, colour }
                : { kind, from: colour, to: 'accent', direction: 'v' },
            ),
            'Fill',
          );
        },
      }),
    ),
    formRow(
      fill.kind === 'solid' ? 'Colour' : directions ? 'From' : 'Top',
      colour({
        name: 'Fill colour',
        value: first,
        accent,
        commit: (value) => {
          const now = current();
          edit.set(
            change(now.kind === 'solid' ? { ...now, colour: value } : { ...now, from: value }),
            'Fill',
          );
        },
      }),
    ),
  ];
  if (fill.kind === 'gradient') {
    rows.push(
      formRow(
        directions ? 'To' : 'Bottom',
        colour({
          name: 'Gradient colour',
          value: fill.to,
          accent,
          commit: (value) => {
            const now = current();
            if (now.kind === 'gradient') edit.set(change({ ...now, to: value }), 'Fill');
          },
        }),
      ),
    );
    if (directions) {
      rows.push(
        formRow(
          'Direction',
          choice<FillDirection>({
            name: 'Gradient direction',
            value: fill.direction,
            options: [
              ['v', '↓'],
              ['h', '→'],
              ['d', '↘'],
            ],
            commit: (direction) => {
              const now = current();
              if (now.kind === 'gradient') edit.set(change({ ...now, direction }), 'Fill');
            },
          }),
        ),
      );
    }
  }
  return rows;
}

export function colourRow<E extends ThumbnailElement>(
  edit: Editor<E>,
  label: string,
  value: ThumbnailColour,
  accent: string,
  change: (value: ThumbnailColour) => Partial<E>,
  allowAccent = true,
): HTMLElement {
  return formRow(
    label,
    colour({
      name: label,
      value,
      accent,
      allowAccent,
      commit: (next) => edit.set(change(next), label),
    }),
  );
}
