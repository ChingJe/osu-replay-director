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
  hitError: {
    padding: 12,
    headerY: 14,
    countY: 46,
    panelBar: { y: 28, height: 6 },
    freeBar: { y: 24, height: 8, unstableRateY: 10 },
  },
  keys: {
    row: { height: 48, gap: 8 },
    trail: { width: 188, inset: 9, minimum: 10, radius: 2 },
    speedSize: 17,
    speedRight: 266,
    bar: { x: 272, width: 5 },
    count: { x: 282, width: 38, size: 14, lift: 8, drop: 10 },
  },
  playerInfo: {
    avatar: { x: 158, y: 6, side: 64, radius: 4 },
    initialSize: 34,
    rankGap: 12,
    rankY: 14,
    nameY: 90,
    nameSize: 22,
    tag: { width: 26, height: 16, radius: 2, codeSize: 11 },
  },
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
