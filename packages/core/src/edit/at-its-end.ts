import { copyData } from '../field-checks.ts';
import type { Animated, ClipTransform } from './edit-timeline.ts';

const settled = <T>({ value, keys }: Readonly<Animated<T>>): Animated<T> => ({
  value: copyData(keys.at(-1)?.value ?? value) as T,
  keys: [],
});

/** `transform` as its keyframes leave it: where the failure effect after a playfield stands. */
export const atItsEnd = (transform: Readonly<ClipTransform>): ClipTransform => ({
  rect: copyData(transform.rect),
  position: settled(transform.position),
  scale: settled(transform.scale),
  rotation: settled(transform.rotation),
  opacity: settled(transform.opacity),
  crop: settled(transform.crop),
});
