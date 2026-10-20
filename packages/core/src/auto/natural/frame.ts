/**
 * Real ms between the frames of a replay (60 a second): the natural
 * cursor's samples lie on this grid, and a spinner's samples are kept at
 * least this far apart (closer ones would count as slower spinning).
 */
export const FRAME = 1000 / 60;
