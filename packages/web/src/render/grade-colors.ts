/**
 * The grades' colours, shared by the scene cards and the HUD's overlays: gold SS and S, silver
 * with HD or FL, then A to D, and F in the failure colour (the theme's miss colour).
 */

import type { ReplayRank } from '@ord/core';
import { JUDGEMENT_COLOURS } from './hud/widget.ts';

const GRADE_COLOURS: Readonly<Record<ReplayRank, number>> = {
  XH: 0xd5dbe6,
  X: 0xffe08a,
  SH: 0xd5dbe6,
  S: 0xf2c94c,
  A: 0x5fd38a,
  B: 0x5aa9f2,
  C: 0xb783f5,
  D: 0xef5f6f,
  F: JUDGEMENT_COLOURS.miss,
};

export function gradeColour(grade: ReplayRank): number {
  return GRADE_COLOURS[grade];
}
