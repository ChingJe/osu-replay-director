/**
 * How the timeline names and marks what it shows: the clips (a short kind tag and a name).
 */

import type { AudioClip, VideoClip } from '@ord/core/edit';
import type { PlacedElement, SceneKind, VideoLayout } from '@ord/core';
import { ELEMENT_TYPE_INFO } from '@ord/core';

const SCENE_NAMES: Readonly<Record<SceneKind, string>> = {
  playerCard: 'Player card',
  beatmapCard: 'Beatmap card',
  results: 'Results',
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

/** The short tag of a clip's kind on the timeline (BG, PLAY, CARD, VID…). */
export function clipTag(clip: Readonly<VideoClip | AudioClip>, elements: ElementNames): string {
  switch (clip.kind) {
    case 'background':
      return 'BG';
    case 'playfield':
      return 'PLAY';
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
    case 'background':
      return 'Background';
    case 'playfield':
      return 'Playfield';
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
