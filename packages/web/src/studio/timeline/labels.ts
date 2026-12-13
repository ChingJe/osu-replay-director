/**
 * How the timeline names and marks what it shows: the clips (a short kind tag and a name).
 */

import type { AudioClip, VideoClip } from '@ord/core/edit';
import type { SceneKind } from '@ord/core';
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

/** The short tag of a clip's kind on the timeline (BG, PLAY, CARD, VID…). */
export function clipTag(clip: Readonly<VideoClip | AudioClip>): string {
  switch (clip.kind) {
    case 'background':
      return 'BG';
    case 'storyboard':
      return 'SB';
    case 'playfield':
      return 'PLAY';
    case 'scene':
      return 'CARD';
    case 'fail':
      return 'FAIL';
    case 'element':
      if (clip.type === 'text') return 'TXT';
      if (clip.type === 'image') return 'IMG';
      if (clip.type === 'video') return 'VID';
      return 'HUD';
    case 'gameplayAudio':
      return 'GAME';
    case 'song':
      return 'SONG';
    case 'media':
      return 'SND';
    case 'storyboardAudio':
      return 'SB';
  }
}

/** The name a clip shows: its own, or what it is. */
export function clipName(clip: Readonly<VideoClip | AudioClip>): string {
  if (clip.name !== null) return clip.name;
  switch (clip.kind) {
    case 'background':
      return 'Background';
    case 'storyboard':
      return clip.part === 'front' ? 'Storyboard (front)' : 'Storyboard';
    case 'playfield':
      return 'Playfield';
    case 'scene':
      return sceneName(clip.scene);
    case 'fail':
      return 'Failure';
    case 'element':
      return ELEMENT_TYPE_INFO[clip.type].name;
    case 'gameplayAudio':
      return clip.part === 'play' ? 'Gameplay audio' : 'Failure sound';
    case 'song':
      return 'Song';
    case 'media':
      return 'Sound file';
    case 'storyboardAudio':
      return 'Storyboard sounds';
  }
}
