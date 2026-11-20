import type { SetTokens } from './tokens.ts';

/** Arc: near-black plates leaning to the centre, a thin accent rule and a short hard shadow. */
export const ARC_TOKENS: SetTokens = {
  id: 'arc',
  name: 'Arc',
  description:
    'Information along the top and bottom and in the side columns, clear of the playfield.',
  shadow: { x: 1, y: 2 },
  slant: 14,
  rule: 3,
  ramp: { label: 13, secondary: 20, primary: 28 },
  numberWeight: 700,
  topRow: { size: 24, middle: 18, star: { x: 12, radius: 11 }, starNumberX: 30, gradeGap: 8 },
  palette: {
    raised: '#2a2d31',
    standIn: '#3c4148',
    standInInk: '#d0d4d8',
    smallInk: '#dddddd',
    neutral: '#c9ced4',
    divider: 'alpha(#ffffff, 0.18)',
    mark: '#ffffffcc',
    mean: '#ffffff',
    track: '#23272c',
    spent: '#3a4048',
    rest: '#2c3036',
    playhead: '#eeeeee',
  },
};
