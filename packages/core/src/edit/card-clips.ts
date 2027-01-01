/** The clips a card of a new time line comes with: the card, the background under it and its song. */

import type { SceneKind } from '../scene-kinds.ts';
import type { SceneChoice } from '../style-packs/scene-styles.ts';
import type { FrameShape } from '../styles/reference-frame.ts';
import type { BackgroundLook } from './build-timeline.ts';
import { layBehind } from './card-backgrounds.ts';
import { fitFades } from './clips.ts';
import type { BackgroundClip, SceneClip, SongClip } from './edit-timeline.ts';
import { backgroundClip, sceneClip, songClip } from './media-clips.ts';
import { cardSongFades } from './rule-transitions.ts';
import type { TimelineRules } from './rules.ts';

export const cardMusicId = (cardId: string): string => `${cardId}-music`;

export const cardBackgroundId = (cardId: string): string => `background-${cardId}`;

export function newCard(
  id: string,
  scene: SceneKind,
  choice: Readonly<SceneChoice>,
  at: { readonly start: number; readonly duration: number; readonly shape: FrameShape },
): SceneClip {
  const card: SceneClip = { id, ...sceneClip(scene, choice, at.start, at.duration) };
  if (at.shape === 'vertical' && scene === 'results') card.finalTag = true;
  return card;
}

/** The background under `card`, which takes over what the card does to the picture under it. */
export function backgroundOfCard(
  card: SceneClip,
  look: Readonly<BackgroundLook>,
  shape: FrameShape,
): BackgroundClip {
  const own: BackgroundClip = {
    id: cardBackgroundId(card.id),
    ...backgroundClip(card.start, card.duration, look),
  };
  layBehind(card, { own, darkens: true, shape }, card.behind, () => look);
  return own;
}

/** The song under `card` from the beatmap time `from`: on from the play under the results, else a preview. */
export function songOfCard(
  card: Readonly<SceneClip>,
  from: number,
  rules: Readonly<TimelineRules>,
  where = { first: false, last: false },
): SongClip {
  const speed = card.scene === 'results' ? 'play' : 'normal';
  const song: SongClip = {
    id: cardMusicId(card.id),
    ...songClip(card.start, from, card.duration, speed),
    ...cardSongFades(card.scene, where, rules.transitions, rules.outro.music),
  };
  fitFades(song, card.duration);
  return song;
}
