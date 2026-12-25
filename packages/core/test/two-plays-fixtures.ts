import type {
  ElementClip,
  FailClip,
  GameplayAudioClip,
  OtherPlayEntry,
  PlayfieldClip,
} from '../src/edit/edit-timeline.ts';

export const SECOND_REPLAY = { kind: 'replay', hash: 'b'.repeat(32) } as const;

export function second(start: number, end: number): OtherPlayEntry[] {
  return [{ play: 2, replay: SECOND_REPLAY, playExtent: { start, end } }];
}

/** `clip` reading the second play. */
export function ofSecond<C extends PlayfieldClip | FailClip | ElementClip | GameplayAudioClip>(
  clip: C,
): C {
  return { ...clip, play: 2 };
}
