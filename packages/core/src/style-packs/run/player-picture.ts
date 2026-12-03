/** A picture of the player as the value a style pack reads. */

import type { PlayerPicture } from '../../scenes/player-values.ts';
import type { Value } from './values.ts';

/**
 * `picture` as a value: the user's own in its frame, none for a picture switched off, else `data`
 * (what the website has, made when asked for; null when it has none).
 */
export function playerPictureValue(picture: PlayerPicture, data: () => Value): Value {
  if (picture === null) return null;
  if (picture.source === 'data') return data();
  return { kind: 'image', source: 'library', id: picture.asset.sha256, frame: picture.frame };
}
