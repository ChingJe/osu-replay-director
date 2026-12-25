import { onChip } from '../shared.ts';
import type { StyleNode } from '../../types.ts';
import { hexagon } from './hexagon.ts';
import { labelColour } from './hit-error.ts';
import {
  HAS_HITS,
  IS_LIT,
  JUDGED,
  MEAN_SHOWN,
  barColour,
  barIn,
  barRepeat,
  countColours,
  countRow,
  filledBars,
  meanX,
  windowBands,
  windowEdges,
  windowRect,
} from './hit-histogram-parts.ts';
import { LIT, inAllWindows, edgedMean, markVars } from './hit-histogram-marks.ts';
import type { CountColours, DrawnHistogram } from './hit-histogram-parts.ts';
import type {
  HistogramBlocks,
  HistogramBracket,
  HistogramCut,
  HistogramLines,
  HistogramPaper,
  HistogramSlabs,
} from './histogram-token-types.ts';
import { inkText, plateInk, readableOn, readableOnSurface } from './tokens.ts';
import type { SetTokens } from './token-types.ts';

const ACCENT = 'theme.accent';

const TINT = 0.5;

function surfaceVars(
  tokens: SetTokens,
  mean: string,
  lit: string = mean,
): Readonly<Record<string, string>> {
  const own = Object.entries({ ...JUDGED, ...countColours(tokens) });
  return {
    ...Object.fromEntries(
      own.map(([name, colour]) => [name, readableOnSurface(colour, { keep: TINT })]),
    ),
    ...markVars({
      mean: { fill: mean, bars: ON_SURFACE },
      lit: { fill: lit, bars: ON_SURFACE, other: inAllWindows(ACCENT) },
    }),
  };
}

const ON_SURFACE = {
  great: 'var(--great)',
  ok: 'var(--ok)',
  meh: 'var(--meh)',
  miss: 'var(--miss)',
  break: 'var(--break)',
} as const;

export function blocksHistogram(tokens: SetTokens, shape: HistogramBlocks): DrawnHistogram {
  const { bars, blocks } = shape;
  const { seam, rest, ...band } = blocks;
  const own = countColours(tokens);
  const counted = (value: string): string => `(${value} ?? 0) > 0`;
  const onBlock = (value: string, fill: string, otherwise: string): string =>
    `${counted(value)} ? ${plateInk(fill, shape.ink)} : ${readableOn(rest, otherwise, { keep: TINT })}`;
  const inks = (otherwise: (id: keyof CountColours) => string): CountColours => ({
    ok: onBlock('count.ok', ON_SURFACE.ok, otherwise('ok')),
    meh: onBlock('count.meh', ON_SURFACE.meh, otherwise('meh')),
    miss: onBlock('count.miss', ON_SURFACE.miss, otherwise('miss')),
    break: onBlock('count.sliderBreak', ON_SURFACE.break, otherwise('break')),
  });
  return {
    vars: surfaceVars(tokens, readableOnSurface(tokens.palette.mean)),
    nodes: [
      filledBars(shape, { fill: barColour(ON_SURFACE), light: barColour(LIT) }),
      ...windowBands(bars, ON_SURFACE, windowRect(shape.windows)),
      ...edgedMean(bars, shape.mean),
      // Each count stands on a block of its own colour.
      onChip(
        countRow(
          tokens,
          shape,
          { names: inks((id) => own[id]), numbers: inks(() => 'theme.text') },
          {
            behind: ({ id, index, x, width, value }) => {
              const inset = index === 0 ? 0 : seam;
              return {
                type: 'rect',
                id: `${id}-block`,
                ...band,
                x: x + inset,
                width: width - inset,
                fill: `${counted(value)} ? ${ON_SURFACE[id]} : ${rest}`,
              };
            },
          },
        ),
      ),
    ],
  };
}

export function linesHistogram(tokens: SetTokens, shape: HistogramLines): DrawnHistogram {
  const { bars, barWidth, axis, ticks } = shape;
  const ink = inkText(tokens);
  const { alpha, ...line } = axis;
  const own = countColours(tokens);
  return {
    vars: markVars({
      mean: { fill: tokens.palette.mean, bars: inAllWindows(ink) },
      lit: { fill: ACCENT, bars: inAllWindows(ink), other: JUDGED },
    }),
    nodes: [
      barRepeat(bars, ({ cell, ...upright }) => {
        const place = { ...upright, x: `(${cell}) / 2 - ${barWidth / 2}`, width: barWidth };
        return [
          { type: 'rect', id: 'bar', visible: HAS_HITS, ...place, fill: ink },
          {
            type: 'rect',
            id: 'lit',
            visible: IS_LIT,
            ...place,
            fill: barColour(LIT),
            opacity: 'item.lit',
          },
        ];
      }),
      {
        type: 'rect',
        id: 'axis',
        ...line,
        x: bars.x,
        width: bars.width,
        fill: `alpha(${ink}, ${alpha})`,
      },
      ...windowEdges(bars).map(({ id, at, window }): StyleNode => ({
        type: 'rect',
        id,
        ...(window === 'great' ? ticks.great : ticks.others),
        x: `${at} - ${ticks.width / 2}`,
        width: ticks.width,
        fill: `alpha(${ink}, ${ticks.alpha})`,
      })),
      ...edgedMean(bars, shape.mean),
      countRow(tokens, shape, {
        names: {
          ok: labelColour(tokens, own.ok),
          meh: labelColour(tokens, own.meh),
          miss: labelColour(tokens, own.miss),
          break: own.break,
        },
      }),
    ],
  };
}

export function slabsHistogram(tokens: SetTokens, shape: HistogramSlabs): DrawnHistogram {
  const { bars, cuts, axis, ticks } = shape;
  const across = { x: bars.x, width: bars.width };
  return {
    vars: surfaceVars(tokens, readableOnSurface(tokens.palette.mean)),
    nodes: [
      filledBars(shape, { fill: barColour(ON_SURFACE), light: barColour(LIT) }),
      ...Array.from({ length: cuts.count }, (_, index): StyleNode => ({
        type: 'rect',
        id: `cut-${index + 1}`,
        ...across,
        y: bars.base - (index + 1) * cuts.every,
        height: cuts.height,
        fill: 'theme.surface',
      })),
      { type: 'rect', id: 'axis', ...across, ...axis },
      ...windowEdges(bars).map(({ id, at, window }): StyleNode => ({
        type: 'rect',
        id,
        ...ticks,
        x: `clamp(${at} - ${ticks.width / 2}, ${bars.x}, ${bars.x + bars.width - ticks.width})`,
        fill: window === 'great' ? 'theme.text' : ON_SURFACE[window],
      })),
      ...edgedMean(bars, shape.mean),
      countRow(tokens, shape, { names: ON_SURFACE, numbers: ON_SURFACE }),
    ],
  };
}

export function paperHistogram(tokens: SetTokens, shape: HistogramPaper): DrawnHistogram {
  const { bars, namePadding } = shape;
  const plates = countColours(tokens);
  const ink = (id: keyof CountColours): string => plateInk(plates[id], shape.ink);
  return {
    vars: markVars({
      mean: { fill: ACCENT, bars: inAllWindows('theme.text') },
      lit: { fill: ACCENT, bars: inAllWindows('theme.text'), other: JUDGED },
    }),
    nodes: [
      filledBars(shape, { fill: 'theme.text', light: barColour(LIT) }),
      ...windowBands(bars, JUDGED, windowRect(shape.windows)),
      ...edgedMean(bars, shape.mean, shape.tip),
      countRow(
        tokens,
        shape,
        { names: { ok: ink('ok'), meh: ink('meh'), miss: ink('miss'), break: ink('break') } },
        { name: ({ id }) => ({ plate: { fill: plates[id], padding: [...namePadding] } }) },
      ),
    ],
  };
}

export function bracketHistogram(tokens: SetTokens, shape: HistogramBracket): DrawnHistogram {
  const { bars, axis, body, ticks, tip } = shape;
  const { alpha, ...line } = axis;
  const light = 'var(--light)';
  const own = countColours(tokens);
  return {
    vars: {
      light: readableOn('theme.surfaceSolid', ACCENT, { least: 2, keep: TINT }),
      body: `mix(theme.surfaceSolid, ${light}, ${body.alpha})`,
      ...markVars({
        mean: { fill: 'theme.text', bars: inAllWindows('var(--body)') },
        lit: { fill: 'theme.text', bars: inAllWindows(light), other: JUDGED },
      }),
    },
    nodes: [
      {
        type: 'rect',
        id: 'axis',
        ...line,
        x: bars.x,
        width: bars.width,
        fill: `alpha(${light}, ${alpha})`,
      },
      barRepeat(bars, ({ cell, ...upright }) => {
        const place = { visible: HAS_HITS, ...barIn(cell, shape.gap), ...upright };
        const back = `alpha(theme.surfaceSolid, ${body.backAlpha})`;
        return [
          { type: 'rect', id: 'back', ...place, fill: back },
          { type: 'rect', id: 'bar', ...place, fill: `alpha(${light}, ${body.alpha})` },
          {
            type: 'rect',
            id: 'lit',
            ...place,
            height: shape.lit,
            fill: `mix(${light}, ${barColour(LIT)}, item.lit)`,
          },
        ];
      }),
      ...windowEdges(bars).map(({ id, at, window }): StyleNode => ({
        type: 'rect',
        id,
        ...ticks,
        x: `${at} - ${ticks.width / 2}`,
        fill: JUDGED[window],
      })),
      ...edgedMean(bars, shape.mean, tip),
      countRow(tokens, shape, {
        names: {
          ok: labelColour(tokens, own.ok),
          meh: labelColour(tokens, own.meh),
          miss: labelColour(tokens, own.miss),
          // The grey of the breaks is a fixed colour too.
          break: labelColour(tokens, own.break),
        },
      }),
    ],
  };
}

export function cutHistogram(tokens: SetTokens, shape: HistogramCut): DrawnHistogram {
  const { bars, gap, point, windows, diamond } = shape;
  const { half } = diamond;
  return {
    vars: surfaceVars(tokens, readableOnSurface(tokens.palette.mean), 'theme.text'),
    nodes: [
      barRepeat(bars, ({ cell, y, height }) => {
        const { x, width } = barIn(cell, gap);
        const shoulder = `min(${point}, ${height})`;
        const tip: (string | number)[][] = [
          [0, shoulder],
          [`(${width}) / 2`, 0],
          [width, shoulder],
        ];
        return [
          {
            type: 'polygon',
            id: 'bar',
            visible: HAS_HITS,
            x,
            y,
            points: [[0, height], ...tip, [width, height]],
            fill: barColour(ON_SURFACE),
          },
          {
            type: 'polygon',
            id: 'lit',
            visible: IS_LIT,
            x,
            y,
            points: tip,
            fill: barColour(LIT),
            opacity: 'item.lit',
          },
        ];
      }),
      ...windowBands(bars, ON_SURFACE, (x, width) => ({
        type: 'polygon',
        x,
        y: windows.y,
        points: hexagon(String(width), windows.height, windows.tip),
      })),
      ...edgedMean(bars, shape.mean),
      {
        type: 'polygon',
        id: 'mean-tip',
        visible: MEAN_SHOWN,
        x: meanX(bars),
        y: diamond.y,
        points: [
          [0, -half],
          [half, 0],
          [0, half],
          [-half, 0],
        ],
        fill: 'theme.text',
        stroke: { width: diamond.stroke, colour: 'theme.surface', join: 'miter' },
      },
      countRow(tokens, shape, { names: ON_SURFACE }),
    ],
  };
}
