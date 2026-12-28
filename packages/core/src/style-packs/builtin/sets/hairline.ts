import { HAIRLINE_THEME } from '../../../theme/theme.ts';
import { edgeAgainst } from '../edge-draw.ts';
import type { SetTokens } from './token-types.ts';

const EDGE_COLOUR = edgeAgainst('var(--ink)');
const EDGE = { colour: EDGE_COLOUR, shape: 2, text: 3 } as const;
/** An element no vertical layout takes from this look: its edge is as wide as the lines' own. */
const THIN = { ...EDGE, shape: 1, scale: 1 } as const;

/**
 * Hairline: light type with no plates, a thin rule over each module, small labels over the
 * numbers, a serif italic for the name and the ranks, one vermilion accent. Everything that is
 * not the accent is written in the ink, the theme's text colour.
 */
export const HAIRLINE_TOKENS: SetTokens = {
  id: 'hairline',
  name: 'Hairline',
  description:
    'Light type with no plates: thin rules, small labels over the numbers, along the top and bottom and in the side columns, clear of the playfield.',
  theme: HAIRLINE_THEME,
  fitSpacing: 0.2,
  shadow: null,
  outline: null,
  edges: {
    health: { ...EDGE, scale: 1 },
    hitError: { ...EDGE, scale: 2.3 },
    accuracy: { ...EDGE, scale: 2 },
    // 3 px of its own, so that every edge of a bar stays on a whole pixel of it.
    strainGraph: { ...EDGE, shape: 2.4, scale: 0.8 },
    leaderboard: THIN,
    keys: THIN,
    combo: THIN,
    pp: THIN,
    mods: THIN,
  },
  slant: 0,
  ramp: { label: 12, secondary: 20, primary: 28 },
  backing: { kind: 'rule', noun: 'a thin rule', thickness: 1, colour: 'alpha(var(--ink), 0.45)' },
  ink: { muted: 0.62 },
  numberWeight: 300,
  primaryWeight: 200,
  labelWeight: 500,
  topRow: {
    size: 26,
    middle: 24,
    shape: { kind: 'stacked', labelY: 6, gradeWeight: 600 },
  },
  hitError: {
    padding: 12,
    headerY: 14,
    countY: 46,
    panelBar: { y: 26, height: 6 },
    freeBar: { y: 24, height: 8, unstableRateY: 10 },
    countInk: 'text',
    // With a dark ink this much of it is mixed into the labels, which pulls the green, the
    // yellow and the red to a contrast of at least 3 against a light background (0.35 gives only
    // 2.7 for the green and the yellow). The share falls to 0 as the ink gets lighter, so the
    // default light ink leaves the labels in the judgement colours.
    labelInk: 0.45,
    bar: {
      kind: 'line',
      thickness: 1,
      line: 'alpha(var(--ink), 0.25)',
      tick: 'alpha(var(--ink), 0.62)',
    },
  },
  keys: {
    row: { height: 48, gap: 8 },
    trail: { width: 110, inset: 23, minimum: 14, radius: 0, fade: 0.85 },
    speedSize: 22,
    speedWeight: 300,
    speedRight: 190,
    speedUnit: { x: 194 },
    bar: { x: 222, y: 38, width: 58, height: 3 },
    count: { x: 228, width: 52, size: 30, lift: 5, labelDrop: null, inset: 0 },
    shape: { kind: 'plain' },
  },
  playerInfo: {
    avatar: { x: 158, y: 6, side: 64, radius: 0 },
    initialSize: 34,
    initialWeight: 200,
    nameY: 87,
    nameSize: 21,
    nameWeight: 400,
    shape: { kind: 'stacked', offset: 115, labelY: 44, numberY: 62, numberSize: 26 },
  },
  leaderboard: {
    row: { height: 46, width: 290, left: 14 },
    footer: 24,
    otherRows: 60,
    upper: 14,
    lower: 33,
    shape: {
      kind: 'lines',
      rank: { x: 12, size: 22, maxWidth: 30, tightWidth: 24 },
      nameX: 30,
      nameSize: 18,
      nameWeight: 400,
      ppSize: 24,
      fromRight: { pp: 50, mods: 0 },
      detailsWidth: 140,
      dash: { x: -14, width: 10, height: 2 },
      footerX: 44,
      footerSize: 15,
    },
  },
  health: {
    fill: 'ink',
    danger: '#ff4f1f',
    dangerAt: 30,
    trackAlpha: 0.25,
    shape: { kind: 'frame', y: 23, height: 1, edge: 10, inset: { x: 0, y: -1 }, gap: 100 },
  },
  strainGraph: {
    shape: {
      kind: 'bars',
      count: 60,
      // One px in from the box edges so that the playhead, which is centred on the chart's ends, stays inside the box.
      inset: { x: 1, y: 0 },
      gap: 2,
      title: { height: 24, x: 12, size: 13, skillsSize: 13, swatch: null, capitalSkills: false },
      playhead: { width: 2, inset: 0 },
      fill: 'var(--ink)',
      unplayed: 'alpha(var(--ink), 0.18)',
      reading: 'accent',
      playheadFill: 'theme.accent',
      plates: false,
    },
  },
  counters: {
    breakColour: 'theme.accent',
    comboMark: '×',
    markPlace: 'text',
    pop: { scale: 1.12, duration: 150, easing: 'ease-out' },
    breakFlash: 'text',
  },
  units: { bpm: '', pp: 'pp' },
  mods: {
    size: 26,
    weight: 400,
    gap: 0,
    padding: 14,
    shape: { kind: 'line', rule: 'alpha(var(--ink), 0.35)' },
    speed: { kind: 'accent', weight: 400, lead: 14, padding: 0 },
    icons: {
      height: 40,
      badge: { fill: 'alpha(theme.text, 0.14)', ink: 'var(--ink)', weight: 500 },
    },
  },
  scoreSeparator: 'comma',
  capitals: false,
  displayFace: true,
  palette: {
    standIn: '#55555a',
    standInInk: '#eeeeee',
    neutral: 'var(--ink)',
    divider: 'alpha(var(--ink), 0.25)',
    mark: 'var(--ink)',
    mean: 'theme.accent',
    track: 'ink',
    spent: 'var(--ink)',
    rest: '#00000000',
    plates: null,
  },
  variants: {
    pair: {
      shape: { kind: 'lines', edgeColour: EDGE_COLOUR, muted: 0.75 },
      edge: {
        colour: EDGE_COLOUR,
        scale: 1,
        shape: 1.5,
        text: 3,
        platedRects: true,
        bareChips: true,
      },
    },
    comboTrack: {
      shape: {
        kind: 'lines',
        number: { x: 12, y: 31, markSize: 20 },
        track: { x: 0, y: 0, width: 240, height: 4 },
        ruleY: 1,
        now: { width: 2, height: 13 },
        best: { width: 1, height: 9, alpha: 0.85 },
        end: { width: 1, aliveWidth: 2, height: 9 },
        fc: { x: 228, y: 32, size: 14 },
      },
    },
    chase: {
      shape: {
        kind: 'lines',
        height: 12,
        lift: 2,
        size: 12.5,
        weight: 500,
        nearWeight: 700,
        minSize: 11,
        minHeight: 10,
        clearance: 1,
        inkSpan: 32,
        ppUnit: ' pp',
        fade: 0.05,
        right: 2,
        rule: { width: 176, height: 1, colour: 'alpha(var(--ink), 0.45)', gap: 6 },
        arrow: { half: 4, stroke: 1.5 },
        gap: 5,
      },
    },
    vertical: {
      shape: {
        kind: 'lines',
        edge: 3,
        edgeColour: EDGE_COLOUR,
      },
    },
    histogram: {
      shape: {
        kind: 'lines',
        title: {
          size: 12,
          numberSize: 18,
          numberRoom: 44,
          edgeY: 11.5,
          urY: 11,
          urLabelY: 11.8,
          gap: 5,
          early: 12,
          late: 276,
          arrow: null,
        },
        bars: { x: 12, width: 264, base: 35, height: 14, minHeight: 2 },
        barWidth: 3,
        axis: { y: 35, height: 1, alpha: 0.45 },
        ticks: {
          width: 1,
          alpha: 0.8,
          great: { y: 31, height: 9 },
          others: { y: 33, height: 5 },
        },
        mean: { width: 2, y: 20, height: 20 },
        counts: {
          labelSize: 12,
          valueSize: 17,
          labelY: 47.6,
          valueY: 47,
          gap: 5,
          rule: { y: 41, height: 12 },
          cells: { x: 12, widths: [66, 58, 82, 58], rooms: [28, 20, 37, 20], spare: 1 },
        },
      },
    },
  },
};
