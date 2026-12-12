/**
 * The grades' colours, shared by the scene cards and the HUD's overlays: gold SS and S, silver
 * with HD or FL, then A to D, and F in the failure colour (the theme's miss colour).
 */

import { CLASSIC_THEME } from './theme/theme.ts';
import type { ReplayGrade } from './api-library.ts';

/** The failure colour: the classic theme's miss colour (the video's theme does not change grades). */
const FAILURE = Number.parseInt(CLASSIC_THEME.colours.judgement.miss.slice(1), 16);

const GRADE_COLOURS: Readonly<Record<ReplayGrade, number>> = {
  XH: 0xd5dbe6,
  X: 0xffe08a,
  SH: 0xd5dbe6,
  S: 0xf2c94c,
  A: 0x5fd38a,
  B: 0x5aa9f2,
  C: 0xb783f5,
  D: 0xef5f6f,
  F: FAILURE,
};

export function gradeColour(grade: ReplayGrade): number {
  return GRADE_COLOURS[grade];
}
