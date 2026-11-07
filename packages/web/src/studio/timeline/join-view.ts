/**
 * The marks of a transition on a track's lane: its window (the stretch of video time it plays
 * over), a chip with its name, and the frames a side holds while it plays.
 *
 * At a cut between plays the chip sits on the cut and the window is centred on it. At a join with
 * a card the window can lie wholly on the card's side, so the chip spans the window, with a handle
 * on each edge that can be dragged to change the length (`join-drag.ts`): only the edge away from
 * the cut when the window is on the card's side, both when it is centred. The side of the join
 * that plays a held frame (a play's first or last frame, a card's end) is framed with a dashed
 * line and says so.
 */

import { effectiveTransition } from '@ord/core/edit';
import type {
  EditTimeline,
  EffectiveTransition,
  GameplayClip,
  SceneClip,
  VideoClip,
} from '@ord/core/edit';
import { el } from '../../dom.ts';
import { TRANSITION_INFO, joinDescription, joinLabel } from './labels.ts';
import type { ViewModel } from './view-model.ts';
import { place } from './view-parts.ts';

/** The edges of a card join's window that can be dragged, by what `data-join-edge` says. */
export function draggableEdges(join: Readonly<EffectiveTransition>): ('start' | 'end')[] {
  if (join.join.kind !== 'card' || join.kind === 'cut') return [];
  if (join.align === 'center') return ['start', 'end'];
  return [join.join.card === 'left' ? 'start' : 'end'];
}

/** What a side holds, for the dashed frame: a play or a failure effect holds a frame, a card its end. */
function heldLabel(clip: Readonly<VideoClip>, side: 'left' | 'right'): string {
  const first = side === 'right';
  const frame = clip.kind === 'scene' ? ' card' : '';
  return `held ${first ? 'first' : 'last'}${frame} frame`;
}

/** The chip and window of a join between plays; the old marks, a chip on the cut. */
function playJoinNodes(
  model: ViewModel,
  clip: Readonly<GameplayClip>,
  join: Readonly<EffectiveTransition>,
): HTMLElement[] {
  const { axis } = model;
  const info = TRANSITION_INFO[join.kind];
  const nodes: HTMLElement[] = [];
  if (join.kind !== 'cut') {
    const window = place(
      el('div', { class: 'tl-window', attrs: { 'data-join': clip.id } }),
      axis.x(join.start),
      axis.x(join.duration),
    );
    window.style.setProperty('--chip', info.colour);
    nodes.push(window);
    if (join.hold.left > 0 || join.hold.right > 0) {
      const frames = Math.round((join.hold.left + join.hold.right) / model.frameMs);
      nodes.push(
        place(
          el('div', { class: 'tl-hold', attrs: { 'data-tip': `Holds ${frames} frames` } }),
          axis.x(clip.start - join.hold.right),
          axis.x(join.hold.left + join.hold.right),
        ),
      );
    }
  }
  return nodes;
}

/** The dashed frames of the sides of a join with a card that hold a frame while it plays. */
function heldNodes(
  model: ViewModel,
  left: Readonly<VideoClip>,
  right: Readonly<VideoClip>,
  join: Readonly<EffectiveTransition>,
): HTMLElement[] {
  // Two cards hold nothing worth marking: each plays as it is at its end.
  if (join.join.kind === 'card' && join.join.card === 'both') return [];
  const { axis } = model;
  const sides = [
    { clip: left, side: 'left' as const, from: join.cut, length: join.hold.left },
    {
      clip: right,
      side: 'right' as const,
      from: join.cut - join.hold.right,
      length: join.hold.right,
    },
  ];
  const nodes: HTMLElement[] = [];
  for (const { clip, side, from, length } of sides) {
    if (!(length > 0)) continue;
    const label = heldLabel(clip, side);
    nodes.push(
      place(
        el(
          'div',
          {
            class: 'tl-hold tl-hold--framed',
            attrs: {
              'data-held': side === 'left' ? 'last' : 'first',
              'data-held-of': clip.kind === 'scene' ? 'card' : 'play',
              'data-tip': `${label[0]!.toUpperCase()}${label.slice(1)} (${Math.round(length / model.frameMs)} frames)`,
            },
          },
          [el('span', { text: label })],
        ),
        axis.x(from),
        axis.x(length),
      ),
    );
  }
  return nodes;
}

/** The marks of the join into a clip next to a card: the window, the held frames, the chip. */
function cardJoinNodes(
  model: ViewModel,
  clip: Readonly<GameplayClip | SceneClip>,
  before: Readonly<VideoClip>,
  join: Readonly<EffectiveTransition>,
): HTMLElement[] {
  const { axis } = model;
  const info = TRANSITION_INFO[join.kind];
  const nodes: HTMLElement[] = [];
  if (join.kind === 'cut') return nodes;
  const window = place(
    el('div', { class: 'tl-window', attrs: { 'data-join': clip.id } }),
    axis.x(join.start),
    axis.x(join.duration),
  );
  window.style.setProperty('--chip', info.colour);
  nodes.push(window, ...heldNodes(model, before, clip, join));
  return nodes;
}

/** The chip of a join: on the cut, or for a join with a card spanning its window with handles. */
function chipNode(
  model: ViewModel,
  clip: Readonly<GameplayClip | SceneClip>,
  join: Readonly<EffectiveTransition>,
): HTMLElement {
  const { axis } = model;
  const info = TRANSITION_INFO[join.kind];
  const transition = clip.transitionIn!;
  const card = join.join.kind === 'card';
  const spans = card && join.kind !== 'cut';
  const selected = model.selection.clips.includes(clip.id);
  const holds = join.hold.left + join.hold.right;
  const chip = el(
    'button',
    {
      class: ['tl-chip', join.kind === 'cut' ? 'tl-chip--cut' : '', spans ? 'tl-chip--span' : '']
        .filter((name) => name !== '')
        .join(' '),
      attrs: {
        type: 'button',
        'data-join-chip': clip.id,
        'data-join-kind': card ? 'card' : 'play',
        'aria-pressed': String(selected),
        'data-tip': `${joinLabel(join, transition)}: ${joinDescription(join, transition)}${
          holds > 0 && !card ? ` Holds ${Math.round(holds / model.frameMs)} frames.` : ''
        }`,
      },
    },
    [
      el('span', { text: info.mark }),
      el('span', { class: 'tl-chip__label', text: joinLabel(join, transition) }),
    ],
  );
  chip.style.setProperty('--chip', info.colour);
  if (spans) {
    chip.style.left = `${axis.x(join.start)}px`;
    chip.style.width = `${Math.max(14, axis.x(join.duration))}px`;
    for (const edge of draggableEdges(join)) {
      chip.append(
        el('i', {
          class: `tl-chip__edge tl-chip__edge--${edge}`,
          attrs: { 'data-join-edge': edge, 'data-tip': 'Drag to change the length' },
        }),
      );
    }
  } else {
    chip.style.left = `${axis.x(clip.start)}px`;
  }
  return chip;
}

/** The button that makes the length just dragged the default of new projects, beside the window. */
function makeDefaultNode(
  model: ViewModel,
  clip: Readonly<GameplayClip | SceneClip>,
  join: Readonly<EffectiveTransition>,
): HTMLElement {
  const node = el('button', {
    class: 'tl-make-default',
    text: 'Make default',
    attrs: {
      type: 'button',
      'data-act': 'make-default',
      'data-join-default': clip.id,
      'data-tip': 'New projects start with this transition at the cards',
    },
  });
  // Over the card, not over the name of the play: before a window that ends at the play, after the others.
  if (join.join.kind === 'card' && join.join.card === 'left') {
    node.style.left = `${model.axis.x(join.start) - 6}px`;
    node.style.transform = 'translateX(-100%)';
  } else node.style.left = `${model.axis.x(join.end) + 6}px`;
  return node;
}

/** The marks of the join into `clip`, or nothing. */
export function joinNodes(
  model: ViewModel,
  clip: Readonly<GameplayClip | SceneClip>,
): HTMLElement[] {
  if (clip.transitionIn === null) return [];
  const timeline = model.timeline as EditTimeline;
  const join = effectiveTransition(timeline, clip.id, model);
  if (join === null) return [];
  const before = timeline.video
    .flatMap((track) => track.clips)
    .find((candidate) => candidate.id === join.left)!;
  const nodes =
    join.join.kind === 'play' && clip.kind === 'gameplay'
      ? playJoinNodes(model, clip, join)
      : cardJoinNodes(model, clip, before, join);
  nodes.push(chipNode(model, clip, join));
  if (model.makeDefault === clip.id && join.join.kind === 'card' && join.kind !== 'cut') {
    nodes.push(makeDefaultNode(model, clip, join));
  }
  return nodes;
}
