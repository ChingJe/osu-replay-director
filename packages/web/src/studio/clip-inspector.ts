/**
 * The inspector's part for a clip of the time line: whether it plays, where it lies, what is its
 * own (a card's length and style, a play's range and the transition into it, the failure
 * effect's style, a sound's gain and fades), the clip it is linked to and how far out of sync
 * they are. Every change is an edit of the time line, one step of the history.
 */

import { clipEnd, clipPlaces, effectiveTransition, linkOffset } from '@ord/core/edit';
import type { ClipPlace, PlayFacts, Transition } from '@ord/core/edit';
import { el } from '../dom.ts';
import { Select } from '../ui/select.ts';
import { createSwitch } from '../ui/switch.ts';
import { formRow, numberField } from './options-form.ts';
import { sceneLookParts } from './scene-inspector.ts';
import type { StudioState } from './studio-state.ts';
import {
  TRANSITION_INFO,
  clipName,
  formatLength,
  formatOffset,
  formatTenths,
  joinLabel,
} from './timeline/labels.ts';
import type { ElementNames } from './timeline/labels.ts';

export interface ClipInspectorContext {
  readonly state: StudioState;
  readonly facts: Readonly<PlayFacts>;
  readonly frameMs: number;
}

const TRANSITION_KINDS: readonly Transition['kind'][] = [
  'cut',
  'fade',
  'crossfade',
  'fastForward',
  'timeJump',
];

function head(kind: string, name: string): HTMLElement {
  return el('div', { class: 'studio-insp__head' }, [
    el('div', { class: 'studio-insp__kind', text: kind }),
    el('div', { class: 'studio-insp__name', text: name }),
  ]);
}

function button(text: string, name: string, onClick: () => void): HTMLButtonElement {
  const node = el('button', {
    class: 'btn btn--sm',
    text,
    attrs: { type: 'button', 'data-studio': name },
  });
  node.addEventListener('click', onClick);
  return node;
}

/** The transition `kind` with the length of `from` when it has one (the defaults otherwise). */
function transitionOfKind(kind: Transition['kind'], from: Transition): Transition {
  const duration =
    'durationMs' in from
      ? from.durationMs
      : kind === 'timeJump'
        ? 1500
        : kind === 'fade'
          ? 600
          : 800;
  switch (kind) {
    case 'cut':
      return { kind };
    case 'fastForward':
      return { kind, speed: from.kind === 'fastForward' ? from.speed : 16 };
    default:
      return { kind, durationMs: duration };
  }
}

/** The clip's length, video ms. */
function lengthOf(place: ClipPlace, rate: number): number {
  return clipEnd(place.clip, rate) - place.clip.start;
}

function transitionRows(
  context: ClipInspectorContext,
  place: Extract<ClipPlace, { kind: 'video' }>,
): HTMLElement[] {
  const { state, facts, frameMs } = context;
  const clip = place.clip;
  if (clip.kind !== 'gameplay' || clip.transitionIn === null) return [];
  const transition = clip.transitionIn;
  const join = effectiveTransition(state.timeline, clip.id, { facts, frameMs });
  const set = (next: Transition): void => {
    state.edit({ op: 'setTransition', clip: clip.id, transition: next });
  };
  const rows: HTMLElement[] = [
    formRow(
      'Transition',
      new Select<Transition['kind']>({
        label: 'Transition',
        name: 'clip-transition',
        small: true,
        options: TRANSITION_KINDS.map((kind) => ({
          value: kind,
          label: TRANSITION_INFO[kind].name,
        })),
        value: transition.kind,
        onChange: (kind) => set(transitionOfKind(kind, transition)),
      }).element,
    ),
  ];
  if (transition.kind === 'fastForward') {
    rows.push(
      formRow(
        'Speed',
        new Select<string>({
          label: 'Fast-forward speed',
          name: 'clip-transition-speed',
          small: true,
          options: ['8', '16', '32'].map((value) => ({ value, label: `${value}×` })),
          value: String(transition.speed),
          onChange: (value) => set({ kind: 'fastForward', speed: Number(value) as 8 | 16 | 32 }),
        }).element,
      ),
    );
  } else if (transition.kind !== 'cut') {
    rows.push(
      formRow(
        'Length',
        numberField({
          value: transition.durationMs / 1000,
          name: 'clip-transition-length',
          unit: 's',
          step: 0.1,
          onCommit: (seconds) => set({ ...transition, durationMs: Math.round(seconds * 1000) }),
        }),
      ),
    );
  }
  if (join !== null) {
    rows.push(
      el('p', {
        class: 'studio-note',
        text: `${joinLabel(join, transition)}. ${TRANSITION_INFO[transition.kind].description}`,
      }),
    );
  }
  return rows;
}

/** The inspector's rows for the clip `clipId`; empty when the project has no such clip. */
export function clipParts(
  context: ClipInspectorContext,
  clipId: string,
  elements: ElementNames,
): HTMLElement[] {
  const { state } = context;
  const timeline = state.timeline;
  const place = clipPlaces(timeline).get(clipId);
  if (place === undefined) return [];
  const rate = timeline.clockRate;
  const { clip } = place;
  const name = clipName(clip, elements);
  const rows: HTMLElement[] = [head(place.kind === 'video' ? 'Video clip' : 'Audio clip', name)];
  rows.push(
    formRow(
      'Plays',
      createSwitch({
        label: 'Plays in the video',
        name: 'clip-enabled',
        checked: !clip.disabled,
        onChange: (enabled) =>
          state.edit({ op: 'setEnabled', clips: [clipId], enabled, alone: false }),
      }),
    ),
    el('p', {
      class: 'studio-note',
      text: `${formatTenths(clip.start)} – ${formatTenths(clip.start + lengthOf(place, rate))} · ${formatLength(lengthOf(place, rate))} · on ${place.track.name === '' ? (place.kind === 'video' ? `V${place.trackIndex + 1}` : `A${place.trackIndex + 1}`) : place.track.name}`,
    }),
  );
  if (clip.kind === 'scene' || clip.kind === 'fail') {
    rows.push(
      formRow(
        'Length',
        numberField({
          value: clip.duration / 1000,
          name: 'clip-length',
          unit: 's',
          step: 0.1,
          onCommit: (seconds) =>
            state.edit({
              op: 'trim',
              clips: [clipId],
              edge: 'end',
              to: clip.start + Math.round(seconds * 1000),
              push: true,
              alone: false,
            }),
        }),
      ),
    );
  }
  if (clip.kind === 'scene') rows.push(...sceneLookParts(state, clip.scene));
  if (clip.kind === 'fail') {
    rows.push(
      formRow(
        'Style',
        new Select<'classic' | 'freeze'>({
          label: 'Failure effect',
          name: 'clip-fail-style',
          small: true,
          options: [
            { value: 'classic', label: 'Classic' },
            { value: 'freeze', label: 'Freeze' },
          ],
          value: clip.style,
          onChange: (style) =>
            state.edit({ op: 'setClip', clip: clipId, patch: { style }, alone: false }),
        }).element,
      ),
    );
  }
  if (clip.kind === 'gameplay') {
    rows.push(
      el('p', {
        class: 'studio-note',
        text: `Plays ${formatTenths(clip.inPoint)} – ${formatTenths(clip.outPoint)} of the beatmap. Drag its edges to trim it; the razor or Ctrl+K splits it.`,
      }),
      ...transitionRows(context, place as Extract<ClipPlace, { kind: 'video' }>),
    );
  }
  if (clip.kind === 'element') {
    const element = elements.get(clip.elementId);
    rows.push(
      el('p', {
        class: 'studio-note',
        text: 'Its style, options and default place belong to the element: select it to change them.',
      }),
      button('Select the element', 'select-element', () => {
        if (element !== undefined) state.selectElement(element.id);
      }),
    );
  }
  if (place.kind === 'audio') {
    const audio = place.clip;
    rows.push(
      formRow(
        'Gain',
        numberField({
          value: audio.gainDb,
          name: 'clip-gain',
          unit: 'dB',
          step: 0.5,
          onCommit: (gainDb) =>
            state.edit({ op: 'setClip', clip: clipId, patch: { gainDb }, alone: true }),
        }),
      ),
      formRow(
        'Fade in',
        numberField({
          value: audio.fadeInMs / 1000,
          name: 'clip-fade-in',
          unit: 's',
          step: 0.1,
          onCommit: (seconds) =>
            state.edit({
              op: 'setClip',
              clip: clipId,
              patch: { fadeInMs: Math.round(seconds * 1000) },
              alone: true,
            }),
        }),
      ),
      formRow(
        'Fade out',
        numberField({
          value: audio.fadeOutMs / 1000,
          name: 'clip-fade-out',
          unit: 's',
          step: 0.1,
          onCommit: (seconds) =>
            state.edit({
              op: 'setClip',
              clip: clipId,
              patch: { fadeOutMs: Math.round(seconds * 1000) },
              alone: true,
            }),
        }),
      ),
    );
  }
  rows.push(...linkRows(context, clipId, elements));
  rows.push(
    el('div', { class: 'studio-actions' }, [
      button('Delete clip', 'delete-clip', () => {
        state.edit({ op: 'delete', clips: [clipId], alone: false });
        state.selectClip(null);
      }),
    ]),
  );
  return rows;
}

function linkRows(
  context: ClipInspectorContext,
  clipId: string,
  elements: ElementNames,
): HTMLElement[] {
  const { state } = context;
  const timeline = state.timeline;
  const link = timeline.links.find((entry) => entry.video === clipId || entry.audio === clipId);
  const places = clipPlaces(timeline);
  if (link === undefined) {
    const place = places.get(clipId)!;
    const silent =
      place.kind === 'video' &&
      place.clip.kind === 'element' &&
      elements.get(place.clip.elementId)?.type === 'video';
    return [
      el('p', {
        class: 'studio-note',
        text: silent ? 'Silent: no linked sound.' : 'Not linked to another clip.',
      }),
    ];
  }
  const partner = places.get(link.video === clipId ? link.audio : link.video);
  const offset = linkOffset(timeline, link.id) * (link.video === clipId ? 1 : -1);
  const rows: HTMLElement[] = [
    el('p', {
      class: 'studio-note',
      text: `Linked to ${partner === undefined ? 'a clip' : clipName(partner.clip, elements)}${
        Math.abs(offset) >= context.frameMs / 2
          ? `, out of sync by ${formatOffset(offset)}`
          : ', in sync'
      }.`,
    }),
  ];
  const buttons: HTMLElement[] = [
    button('Unlink', 'unlink', () => state.edit({ op: 'unlink', clip: link.video })),
  ];
  if (Math.abs(offset) >= context.frameMs / 2) {
    buttons.unshift(
      button('Move into sync', 'move-into-sync', () =>
        state.edit({ op: 'moveIntoSync', clips: [clipId] }),
      ),
    );
  }
  rows.push(el('div', { class: 'studio-actions' }, buttons));
  return rows;
}
