/**
 * How the timeline names and marks what it shows: the clips (a short kind tag and a name), the
 * transitions (name, mark, colour, label as they play) and the times.
 */

import type { AudioClip, EffectiveTransition, Transition, VideoClip } from '@ord/core/edit';
import type { PlacedElement, SceneKind, VideoLayout } from '@ord/core';
import { ELEMENT_TYPE_INFO } from '@ord/core';

const SCENE_NAMES: Readonly<Record<SceneKind, string>> = {
  playerCard: 'Player card',
  beatmapCard: 'Beatmap card',
  results: 'Results',
  failCard: 'Failure card',
};

/** The name of a card. */
export function sceneName(scene: SceneKind): string {
  return SCENE_NAMES[scene];
}

/** What the timeline needs to name a clip: the layout's elements by id. */
export type ElementNames = ReadonlyMap<string, Readonly<PlacedElement>>;

/** The layout's elements by id. */
export function elementNames(layout: Readonly<VideoLayout>): ElementNames {
  return new Map(layout.elements.map((element) => [element.id, element]));
}

/** The short tag of a clip's kind on the timeline (GAME, CARD, VID…). */
export function clipTag(clip: Readonly<VideoClip | AudioClip>, elements: ElementNames): string {
  switch (clip.kind) {
    case 'gameplay':
      return 'GAME';
    case 'scene':
      return 'CARD';
    case 'fail':
      return 'FAIL';
    case 'element': {
      const type = elements.get(clip.elementId)?.type;
      if (type === 'text') return 'TXT';
      if (type === 'image') return 'IMG';
      if (type === 'video') return 'VID';
      if (type === 'logo') return 'LOGO';
      return 'HUD';
    }
    case 'gameplayAudio':
      return 'GAME';
    case 'song':
      return 'SONG';
    case 'media':
      return 'SND';
  }
}

/** The name of an element: the user's, or its type's. */
export function elementLabel(element: Readonly<PlacedElement> | undefined): string {
  if (element === undefined) return 'Element';
  return element.name ?? ELEMENT_TYPE_INFO[element.type].name;
}

/** The name a clip shows: its own, or what it is. */
export function clipName(clip: Readonly<VideoClip | AudioClip>, elements: ElementNames): string {
  if (clip.name !== null) return clip.name;
  switch (clip.kind) {
    case 'gameplay':
      return 'Gameplay';
    case 'scene':
      return sceneName(clip.scene);
    case 'fail':
      return 'Failure';
    case 'element':
      return elementLabel(elements.get(clip.elementId));
    case 'gameplayAudio':
      return clip.part === 'play' ? 'Gameplay audio' : 'Failure sound';
    case 'song':
      return 'Song';
    case 'media':
      return clip.source.kind === 'element'
        ? elementLabel(elements.get(clip.source.elementId))
        : 'Sound file';
  }
}

export interface TransitionInfo {
  readonly name: string;
  /** A short mark for the labels and lists. */
  readonly mark: string;
  /** The CSS colour of the kind. */
  readonly colour: string;
  readonly description: string;
}

export const TRANSITION_INFO: Readonly<Record<Transition['kind'], TransitionInfo>> = {
  cut: {
    name: 'Cut',
    mark: '✂',
    colour: 'var(--color-text-3)',
    description: 'Jump straight to the next part.',
  },
  fade: {
    name: 'Fade through black',
    mark: '■',
    colour: 'var(--color-transition-fade)',
    description: 'Fade out to black, then fade in; it uses the time on both sides of the cut.',
  },
  crossfade: {
    name: 'Crossfade',
    mark: '⇄',
    colour: 'var(--color-success)',
    description: 'Blend the end of one part into the next, across the cut.',
  },
  fastForward: {
    name: 'Fast-forward',
    mark: '»',
    colour: 'var(--color-transition-ff)',
    description: 'Plays the skipped part sped up with a motion-blur look.',
  },
  timeJump: {
    name: 'Time skip card',
    mark: '⏭',
    colour: 'var(--color-transition-card)',
    description: 'A short card over a dimmed frame.',
  },
};

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

/** The short label of a join on the timeline, as it plays. */
export function joinLabel(join: Readonly<EffectiveTransition>, transition: Transition): string {
  let label: string;
  switch (join.kind) {
    case 'cut':
      label = transition.kind === 'cut' ? 'Cut' : 'Cut (too short)';
      break;
    case 'fade':
      label = `Fade ${seconds(join.duration)}`;
      break;
    case 'crossfade':
      label = `Crossfade ${seconds(join.duration)}`;
      break;
    case 'fastForward':
      label = `${transition.kind === 'fastForward' ? transition.speed : ''}× ${seconds(join.duration)}`;
      break;
    case 'timeJump':
      label = `Card ${seconds(join.duration)}`;
      break;
  }
  if (join.shortened && join.kind !== 'cut') label += ' (shortened)';
  return label;
}

/**
 * What a transition at a join does, as the note under the Inspector's rows and the chip's tip say
 * it: the kind's own description, and at a join with a card what the card and the held frame do.
 */
export function joinDescription(
  join: Readonly<EffectiveTransition>,
  transition: Transition,
): string {
  if (join.join.kind !== 'card') return TRANSITION_INFO[transition.kind].description;
  if (transition.kind === 'cut') return 'Cuts straight between the card and the next part.';
  const side = join.join.kind === 'card' ? join.join.card : 'both';
  const fade =
    transition.kind === 'crossfade'
      ? 'Crossfade: the blurred card background sharpens into the gameplay background, the card text fades out and the HUD fades in. It never goes through black.'
      : 'Fade through black: the first part fades to black, the other fades in from it.';
  if (side === 'both') return `${fade} Between two cards the window is centred on the cut.`;
  const held = side === 'left' ? 'first' : 'last';
  return `${fade} The gameplay side holds its ${held} frame${
    join.align === 'card'
      ? ' for the whole window, so no gameplay time is lost'
      : ' where it has no more'
  }.`;
}

/** The video time, to the tenth of a second: `1:05.3` (negative times with a minus). */
export function formatTenths(ms: number): string {
  const sign = ms < 0 ? '-' : '';
  const tenths = Math.round(Math.abs(ms) / 100);
  const minutes = Math.floor(tenths / 600);
  const rest = tenths % 600;
  return `${sign}${minutes}:${String(Math.floor(rest / 10)).padStart(2, '0')}.${rest % 10}`;
}

/** A time to the second: `1:05`. */
export function formatSeconds(ms: number): string {
  const seconds = Math.round(Math.abs(ms) / 1000);
  const sign = ms < 0 && seconds > 0 ? '-' : '';
  return `${sign}${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** A ruler label: whole seconds as `1:05`, finer ones (`label` under a second) as `1.25 s`. */
export function formatTick(ms: number, label: number): string {
  if (label >= 1000) return formatSeconds(ms);
  return `${(ms / 1000).toFixed(label < 100 ? 2 : 1)} s`;
}

/** A length: `12.5 s` under a minute, `1:05` from one. */
export function formatLength(ms: number): string {
  return Math.abs(ms) < 60_000 ? `${(ms / 1000).toFixed(1)} s` : formatSeconds(ms);
}

/** A signed offset, `+0.35 s`. */
export function formatOffset(ms: number): string {
  return `${ms >= 0 ? '+' : '−'}${(Math.abs(ms) / 1000).toFixed(2)} s`;
}
