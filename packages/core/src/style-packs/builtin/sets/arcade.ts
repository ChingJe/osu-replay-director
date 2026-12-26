import { ARCADE_THEME } from '../../../theme/theme.ts';
import type { BreakBurst } from './counter-token-types.ts';
import type { PlayerRing } from './player-token-types.ts';
import type { PlateInk, SetTokens } from './token-types.ts';

/**
 * The writing on a plate whose colour a user can change (the accent, the text colour): black on a
 * light plate, white on a dark one; 0.18 is the luminance at which the two read equally well.
 */
const PLATE_INK: PlateInk = {
  threshold: 0.18,
  dark: { ink: '#000000', muted: '#222222' },
  light: { ink: '#ffffff', muted: '#dddddd' },
};

const BURST: BreakBurst = {
  kind: 'burst',
  growth: 1.15,
  line: 4,
  shake: [-12, 9, -5],
  shakeMs: 360,
  burstMs: 450,
};

const RING: PlayerRing = {
  kind: 'ring',
  ring: 6,
  pulse: 0.06,
  kiaiRing: 3,
  kiaiGrowth: 0.15,
  kiaiGap: 3,
  rank: { width: 104, height: 30, y: 56, edge: 6, lean: 7, size: 20 },
};

const ON_COLOUR: PlateInk = {
  threshold: 0.18,
  dark: { ink: '#000000', muted: '#000000' },
  light: { ink: '#ffffff', muted: '#ffffff' },
};

/**
 * Arcade: slanted black plates, a lime accent, rings and chips, a hard shadow under the text, and
 * motion that follows the beat: the picture pulses, a kiai section has an outer ring, the combo
 * bounces and a break shakes it with a red frame.
 */
export const ARCADE_TOKENS: SetTokens = {
  id: 'arcade',
  name: 'Arcade',
  description:
    'Slanted plates, rings and chips along the top and bottom and in the side columns, clear of the playfield, moving with the beat.',
  theme: ARCADE_THEME,
  fitSpacing: 0.04,
  shadow: { x: 3, y: 3 },
  outline: null,
  edges: { accuracy: { colour: '#000000', scale: 2, shape: 3 } },
  slant: 16,
  ramp: { label: 13, secondary: 20, primary: 28 },
  backing: { kind: 'plate', noun: 'a leaning plate', rule: 4 },
  ink: null,
  numberWeight: 900,
  primaryWeight: 900,
  labelWeight: 900,
  topRow: {
    size: 22,
    middle: 18,
    shape: {
      kind: 'plain',
      star: { x: 10, radius: 10, numberX: 28 },
      gradeGap: 6,
      gradeColour: 'theme.accent',
    },
  },
  hitError: {
    padding: 12,
    headerY: 15,
    countY: 46,
    panelBar: { y: 29, height: 6 },
    freeBar: { y: 24, height: 8, unstableRateY: 10 },
    countInk: 'judgement',
    labelInk: 0,
    bar: {
      kind: 'ticks',
      width: 4,
      base: { height: 3, colour: '#000000' },
      great: 'theme.text',
      ok: 'theme.judgement.ok',
      meh: 'theme.judgement.meh',
    },
  },
  keys: {
    row: { height: 48, gap: 8 },
    trail: { width: 108, inset: 11, minimum: 14, radius: 0, fade: 0.88 },
    speedSize: 15,
    speedWeight: 900,
    speedRight: 182,
    speedUnit: null,
    bar: null,
    count: { x: 238, width: 42, size: 14, lift: 0, labelDrop: null, inset: 0 },
    shape: {
      kind: 'chips',
      lean: 7,
      speed: { x: 110, y: 9, width: 72, height: 30, lean: 8 },
      button: { x: 188, side: 46, ring: 4, size: 15, heldScale: 0.9, heldInk: PLATE_INK },
    },
  },
  playerInfo: {
    avatar: { x: 158, y: 20, side: 64, radius: 32 },
    initialSize: 34,
    initialWeight: 900,
    nameY: 106,
    nameSize: 20,
    nameWeight: 900,
    shape: RING,
  },
  leaderboard: {
    row: { height: 46, width: 300, left: 4 },
    footer: 24,
    otherRows: 65,
    upper: 14,
    lower: 32,
    shape: {
      kind: 'slabs',
      height: 42,
      lean: 0,
      rank: { x: 29, side: 34, ring: 3, size: 15, maxWidth: 26, tightWidth: 22, fill: '#2a2a2a' },
      nameX: 72,
      nameSize: 16,
      ppSize: 17,
      lineSize: 13,
      grade: { x: 59, size: 14, maxWidth: 20 },
      fromRight: { miss: 104, combo: 132, pp: 8, mods: 98 },
      mods: { width: 42, height: 18, lean: 5, size: 10 },
      missColour: '#ff3d3d',
      footer: { size: 13, spacing: 0.1 },
      ink: PLATE_INK,
    },
  },
  health: {
    fill: 'accent',
    danger: '#ff3d3d',
    dangerAt: 30,
    trackAlpha: 0.6,
    shape: { kind: 'chips', count: 20, y: 18, height: 24, lean: 7, overlap: 1, edge: 25, gap: 108 },
  },
  strainGraph: {
    shape: {
      kind: 'bars',
      count: 60,
      inset: { x: 2, y: 6 },
      gap: 2,
      title: { height: 22, x: 4, size: 13, skillsSize: 13, swatch: 7, capitalSkills: true },
      playhead: { width: 3, inset: 0 },
      fill: 'theme.accent',
      unplayed: 'alpha(#000000, 0.6)',
      reading: '#ff3d3d',
      playheadFill: '#ffffff',
      plates: false,
    },
  },
  counters: {
    breakColour: '#ff3d3d',
    comboMark: 'x',
    markPlace: 'apart-number',
    pop: { scale: 1.25, duration: 220, easing: 'out-back' },
    breakFlash: BURST,
  },
  units: { bpm: 'bpm', pp: 'pp' },
  mods: {
    size: 22,
    weight: 900,
    gap: 4,
    padding: 8,
    shape: { kind: 'plate', fill: 'theme.surface', radius: 0, lean: 8 },
    speed: { kind: 'accent', weight: 900, lead: 12, padding: 0 },
    icons: { height: 40, badge: { fill: '#2a2a2a', ink: '#c9ced4', weight: 900 } },
  },
  scoreSeparator: 'space',
  capitals: false,
  displayFace: false,
  palette: {
    standIn: '#2a2a2a',
    standInInk: '#ffffff',
    neutral: '#c9ced4',
    divider: '#ffffff2e',
    mark: '#ffffff',
    mean: '#ffffff',
    track: '#000000',
    spent: 'theme.accent',
    rest: '#00000000',
    plates: { raised: '#2a2a2a', smallInk: '#ffffff', onLight: '#000000' },
  },
  variants: {
    pair: {
      shape: { kind: 'slants', ink: PLATE_INK, off: '#3a3a3a' },
      edge: { colour: '#000000', scale: 1, shape: 1.5, platedRects: true, bareChips: true },
    },
    comboTrack: {
      shape: {
        kind: 'slabs',
        number: { x: 22, y: 20, markSize: 20 },
        chips: {
          x: 10,
          y: 36,
          count: 20,
          pitch: 10.4,
          gap: 2,
          height: 13,
          lean: 3.7,
          rest: '#333333',
          best: '#a8a8a8',
        },
        fc: { x: 184, y: 9, width: 44, height: 21, lean: 6, text: { x: 22, y: 10.8, size: 16 } },
        ink: ON_COLOUR,
      },
    },
    badge: {
      shape: {
        kind: 'slabs',
        plate: { x: 16, y: 4, width: 121, height: 28, lean: 8, drop: 3 },
        coin: { side: 34, ring: 3, drop: 2 },
        star: { x: 17, y: 17.5, radius: 11, inner: 5 },
        number: { x: 45, y: 18, size: 22, room: 84 },
        ink: ON_COLOUR,
      },
    },
    chase: {
      shape: {
        kind: 'slabs',
        height: 11.7,
        lift: -1.25,
        size: 13,
        weight: 900,
        nearWeight: 900,
        minSize: 11,
        minHeight: 9.2,
        clearance: 1.1,
        inkSpan: 31.3,
        ppUnit: 'pp',
        fade: 0.02,
        lean: 5,
        farFill: '#333333',
        farInk: '#ffffff',
        padding: 14,
        right: 8,
        arrow: { half: 4.2 },
        gap: 4,
        drop: -1.5,
        ink: PLATE_INK,
      },
    },
    vertical: {
      shape: {
        kind: 'slabs',
        drop: 8,
        textShadow: { x: 4, y: 4 },
        ink: PLATE_INK,
        ring: { ...RING, ring: 8 },
        burst: BURST,
      },
    },
    histogram: {
      shape: {
        kind: 'slabs',
        title: {
          size: 12,
          numberSize: 17,
          numberRoom: 44,
          edgeY: 12,
          urY: 11.8,
          urLabelY: 12.6,
          gap: 5,
          early: 23,
          late: 265,
          arrow: { half: 4, y: 12.4, early: 15, late: 273 },
          fitsSpacing: true,
        },
        bars: { x: 12, width: 264, base: 35, height: 14, minHeight: 3 },
        gap: 2,
        lit: 3,
        cuts: { count: 3, every: 4, height: 1 },
        axis: { y: 36, height: 3, fill: '#4a4a4a' },
        ticks: { y: 35, width: 4, height: 5 },
        mean: { width: 4, y: 21, height: 20 },
        counts: {
          labelSize: 12,
          valueSize: 16,
          labelY: 47.7,
          valueY: 47,
          gap: 4,
          rule: { y: 42, height: 11 },
          cells: { x: 12, widths: [66, 58, 78, 62], rooms: [24, 18, 32, 19], spare: 2 },
          fitsSpacing: true,
        },
      },
    },
  },
};
