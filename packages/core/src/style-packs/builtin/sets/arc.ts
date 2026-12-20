import { ARC_THEME } from '../../../theme/theme.ts';
import type { PlateInk, SetTokens } from './token-types.ts';

/**
 * The writing on a plate whose colour is not known in advance (the accent, the text colour, a
 * difficulty's): near-black on a light plate, white on a dark one, the two reading equally well at
 * a luminance of 0.18.
 */
const ON_PLATE: PlateInk = {
  threshold: 0.18,
  dark: { ink: '#0b0b0c', muted: '#0b0b0c' },
  light: { ink: '#ffffff', muted: '#ffffff' },
};

/** Arc: near-black plates leaning to the centre, a thin accent rule and a short hard shadow. */
export const ARC_TOKENS: SetTokens = {
  id: 'arc',
  name: 'Arc',
  description:
    'Information along the top and bottom and in the side columns, clear of the playfield.',
  theme: ARC_THEME,
  fitSpacing: 0.06,
  shadow: { x: 1, y: 2 },
  outline: null,
  slant: 14,
  ramp: { label: 13, secondary: 20, primary: 28 },
  backing: { kind: 'plate', noun: 'a leaning plate', rule: 3 },
  ink: null,
  numberWeight: 700,
  primaryWeight: 700,
  labelWeight: 800,
  topRow: {
    size: 24,
    middle: 18,
    shape: {
      kind: 'plain',
      star: { x: 12, radius: 11, numberX: 30 },
      gradeGap: 8,
      gradeColour: 'grade.colour',
    },
  },
  hitError: {
    padding: 12,
    headerY: 14,
    countY: 46,
    panelBar: { y: 28, height: 6 },
    freeBar: { y: 24, height: 8, unstableRateY: 10 },
    countInk: 'judgement',
    labelInk: 0,
    bar: { kind: 'bands' },
  },
  keys: {
    row: { height: 48, gap: 8 },
    trail: { width: 148, inset: 9, minimum: 10, radius: 2, fade: 0.6 },
    speedSize: 17,
    speedWeight: 600,
    speedRight: 226,
    speedUnit: null,
    bar: { x: 232, y: 0, width: 5, height: 48 },
    count: { x: 242, width: 38, size: 14, lift: 8, labelDrop: 10, inset: 0 },
    shape: { kind: 'plain' },
  },
  playerInfo: {
    avatar: { x: 158, y: 6, side: 64, radius: 4 },
    initialSize: 34,
    initialWeight: 900,
    nameY: 90,
    nameSize: 22,
    nameWeight: 700,
    shape: {
      kind: 'plain',
      rankGap: 12,
      rankY: 14,
      tag: { width: 26, height: 16, radius: 2, codeSize: 11 },
    },
  },
  leaderboard: {
    row: { height: 47, width: 304, left: 0 },
    footer: 24,
    otherRows: 55,
    upper: 13,
    lower: 32.5,
    shape: {
      kind: 'plain',
      mark: 4,
      markHeight: 34,
      // The space between the pp and the mods that rows have without the option (`Mods gap`).
      modsGap: 4,
      avatar: { x: 30, side: 36, radius: 3, initialLift: 2.5 },
      nameX: { withAvatar: 74, without: 36 },
      fromRight: { pp: 36, miss: 94, combo: 116, mods: 32 },
      mods: { width: 32, height: 18 },
      rank: { x: 17, size: 16, withAvatarY: 23.5, withoutY: 15, maxWidth: 23, tightWidth: 18 },
      grade: { withAvatar: { x: 66, y: 34 }, without: { x: 17, y: 33, maxWidth: 23 } },
      footerItalic: true,
    },
  },
  health: {
    fill: 'accent',
    danger: '#ff6b78',
    dangerAt: 30,
    trackAlpha: 1,
    shape: {
      kind: 'curve',
      thickness: 8,
      line: {
        outer: [10, 26],
        step: [
          [340, 26],
          [385, 26],
          [388, 54],
          [432, 54],
        ],
        segments: 24,
        inner: [456, 54],
      },
    },
  },
  strainGraph: {
    shape: {
      kind: 'areas',
      aim: '#7fdc8a',
      speed: '#c97a6c',
      reading: '#ff6b6b',
      dim: 'alpha(#000000, 0.55)',
      playhead: '#eeeeee',
      legendHeight: 30,
    },
  },
  counters: {
    breakColour: 'theme.judgement.miss',
    comboMark: 'x',
    markPlace: 'text',
    pop: { scale: 1.12, duration: 150, easing: 'ease-out' },
    breakFlash: 'text',
  },
  units: { bpm: 'bpm', pp: 'pp' },
  mods: {
    size: 22,
    weight: 800,
    gap: 4,
    padding: 10,
    shape: { kind: 'plate', fill: '#2a2d31', radius: 4, lean: 0 },
    speed: { kind: 'ink', weight: 700, lead: 6, padding: 0 },
    icons: { height: 40, badge: { fill: '#2a2d31', ink: '#c9ced4', weight: 800 } },
  },
  scoreSeparator: 'space',
  capitals: false,
  displayFace: false,
  palette: {
    standIn: '#3c4148',
    standInInk: '#d0d4d8',
    neutral: '#c9ced4',
    divider: 'alpha(#ffffff, 0.18)',
    mark: '#ffffffcc',
    mean: '#ffffff',
    track: '#23272c',
    spent: '#3a4048',
    rest: '#2c3036',
    plates: { raised: '#2a2d31', smallInk: '#dddddd', onLight: '#000000' },
  },
  variants: {
    comboTrack: {
      shape: {
        kind: 'plain',
        number: { x: 18, y: 21, markSize: 19 },
        track: { x: 18, y: 38, width: 204, height: 8 },
        cap: { x: 220, y: 35, width: 3, height: 14 },
        notch: { half: 4.6, y: 50 },
        fc: { y: 22, size: 13 },
        glide: 70,
      },
    },
    chase: {
      shape: {
        kind: 'plain',
        height: 12,
        radius: 3,
        lift: 0.7,
        size: 12,
        weight: 800,
        nearWeight: 900,
        padding: 12,
        right: 7,
        arrow: { half: 3.6, x: 8.5 },
        ppUnit: ' pp',
        ink: ON_PLATE,
        fade: 0.05,
      },
    },
    badge: {
      shape: {
        kind: 'plain',
        lean: 8,
        star: { x: 24, radius: 10.5, inner: 4.8 },
        numberX: 44,
        ink: { ...ON_PLATE, light: { ink: '#fff3cf', muted: '#fff3cf' } },
      },
    },
  },
};
