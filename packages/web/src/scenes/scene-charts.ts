/**
 * The scene elements that draw more than a few texts: the difficulty bars, the plays per month,
 * the strain graph, the top plays with this play slid in, and the place on the beatmap's
 * leaderboard. Each draws in its own pixels, like the others in `scene-elements.ts`.
 */

import { Container, Graphics } from 'pixi.js';
import { formatAccuracyFloor, sceneText } from '@ord/core';
import type {
  OsuScore,
  ReplayRank,
  SceneData,
  SceneElement,
  SceneField,
  SceneRect,
} from '@ord/core';
import {
  barFill,
  drawModBadges,
  drawTile,
  fitWidth,
  labelOptions,
  sceneLabel,
} from './scene-style.ts';
import { gradeColour } from '../render/grade-colors.ts';
import type { ElementContext, ElementView } from './scene-style.ts';
import { clampUnit, easeOut } from './scene-timing.ts';

// ---------------------------------------------------------------------------
// Difficulty bars
// ---------------------------------------------------------------------------

/** The bars in the order the beatmap card shows them, with the most a bar shows. */
const DIFFICULTY_ROWS: readonly {
  name: string;
  value: SceneField;
  extra: SceneField | null;
  key: 'ar' | 'od' | 'cs' | 'hp';
  max: number;
}[] = [
  { name: 'AR', value: 'beatmap.ar', extra: 'beatmap.arMs', key: 'ar', max: 11 },
  { name: 'OD', value: 'beatmap.od', extra: 'beatmap.odMs', key: 'od', max: 11 },
  { name: 'CS', value: 'beatmap.cs', extra: 'beatmap.csPx', key: 'cs', max: 10 },
  { name: 'HP', value: 'beatmap.hp', extra: null, key: 'hp', max: 10 },
];

function difficultyView(
  element: SceneElement,
  size: SceneRect,
  context: ElementContext,
): ElementView {
  const display = new Container();
  const { data, palette } = context;
  const rowHeight = size.height / DIFFICULTY_ROWS.length;
  const colour = labelOptions(element.style, context).fill;
  const bars: { graphics: Graphics; fraction: number; y: number }[] = [];
  DIFFICULTY_ROWS.forEach((row, index) => {
    const top = index * rowHeight + (rowHeight - element.style.size * 1.2 - 22) / 2;
    const name = sceneLabel(
      row.name,
      { size: 24, weight: 600, fill: palette.muted, letterSpacing: 0.04, caption: true },
      palette,
    );
    name.anchor.set(0, 1);
    name.position.set(0, top + element.style.size * 1.1);
    const value = sceneLabel(
      sceneText(data, row.value) ?? '',
      {
        size: element.style.size,
        weight: element.style.weight,
        fill: palette.text,
        font: element.style.font,
      },
      palette,
    );
    const extraText = row.extra ? (sceneText(data, row.extra) ?? '') : '';
    const extra = sceneLabel(extraText, { size: 21, fill: palette.muted }, palette);
    extra.anchor.set(1, 1);
    extra.position.set(size.width, top + element.style.size * 1.1);
    value.anchor.set(1, 1);
    value.position.set(
      size.width - (extraText ? extra.width + 10 : 0),
      top + element.style.size * 1.1,
    );
    const barY = top + element.style.size * 1.1 + 10;
    const track = new Graphics()
      .roundRect(0, barY, size.width, 12, Math.min(6, palette.radius))
      .fill({ color: 0xffffff, alpha: 0.1 });
    const graphics = new Graphics();
    bars.push({ graphics, fraction: clampUnit(data.beatmap[row.key] / row.max), y: barY });
    display.addChild(name, value, extra, track, graphics);
  });
  return {
    display,
    update(_progress, elapsed) {
      bars.forEach((bar, index) => {
        const width = size.width * bar.fraction * barFill(elapsed - index * 70);
        bar.graphics.clear();
        if (width > 0.5)
          bar.graphics
            .roundRect(0, bar.y, width, 12, Math.min(6, width / 2, palette.radius))
            .fill(colour);
      });
    },
  };
}

// ---------------------------------------------------------------------------
// Line charts
// ---------------------------------------------------------------------------

/**
 * Draws the part of a line through `points` (and the area under it down to `baseline`) from
 * `from` to `reveal` (0–1 of its width), interpolating the two ends, into `graphics`.
 */
function drawRevealedLine(
  graphics: Graphics,
  points: readonly { x: number; y: number }[],
  baseline: number,
  reveal: number,
  colour: number,
  areaAlpha: number,
  from = 0,
): void {
  graphics.clear();
  if (points.length < 2 || reveal <= from) return;
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const width = last.x - first.x;
  const startX = first.x + width * clampUnit(from);
  const endX = first.x + width * clampUnit(reveal);
  const at = (x: number): { x: number; y: number } => {
    for (let i = 1; i < points.length; i++) {
      const point = points[i]!;
      const previous = points[i - 1]!;
      if (x <= point.x) {
        const t = point.x === previous.x ? 1 : (x - previous.x) / (point.x - previous.x);
        return { x, y: previous.y + (point.y - previous.y) * t };
      }
    }
    return last;
  };
  const begin = at(startX);
  const shown: { x: number; y: number }[] = [begin];
  for (const point of points) if (point.x > startX && point.x < endX) shown.push(point);
  shown.push(at(endX));
  graphics.moveTo(begin.x, baseline);
  for (const point of shown) graphics.lineTo(point.x, point.y);
  graphics
    .lineTo(shown[shown.length - 1]!.x, baseline)
    .closePath()
    .fill({ color: colour, alpha: areaAlpha });
  graphics.moveTo(begin.x, begin.y);
  for (const point of shown.slice(1)) graphics.lineTo(point.x, point.y);
  graphics.stroke({ width: 3, color: colour, join: 'round', cap: 'round' });
}

/** A round step for an axis with `max` at the top: 1, 2 or 5 times a power of ten. */
export function niceStep(max: number, ticks = 2.5): number {
  if (!(max > 0)) return 1;
  const raw = max / ticks;
  const power = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / power;
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * power;
}

function shortNumber(value: number): string {
  return value >= 1000 ? `${value / 1000}k` : String(value);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function playCountView(
  element: SceneElement,
  size: SceneRect,
  context: ElementContext,
): ElementView {
  const display = new Container();
  const { palette } = context;
  const months = context.data.player.online?.monthlyPlayCounts ?? [];
  display.addChild(drawTile(size.width, size.height, palette, 20));
  const font = element.style.size;
  const header = sceneLabel(
    'Play count per month',
    { size: font, fill: palette.muted, caption: true },
    palette,
  );
  header.position.set(20, 16);
  const year = (month: string): string => month.slice(0, 4);
  const span = sceneLabel(
    `${year(months[0]?.month ?? '')} – ${year(months[months.length - 1]?.month ?? '')}`,
    { size: font, fill: palette.muted },
    palette,
  );
  span.anchor.set(1, 0);
  span.position.set(size.width - 20, 16);
  display.addChild(header, span);

  const area = {
    left: 72,
    right: size.width - 24,
    top: 16 + font * 1.6 + 14,
    bottom: size.height - font * 1.6 - 8,
  };
  const peak = Math.max(...months.map((m) => m.count), 1);
  const step = niceStep(peak);
  const top = Math.ceil((peak * 1.08) / step) * step;
  const xOf = (index: number): number =>
    area.left + (index / Math.max(1, months.length - 1)) * (area.right - area.left);
  const yOf = (count: number): number => area.bottom - (count / top) * (area.bottom - area.top);
  const grid = new Graphics();
  for (let value = 0; value <= top; value += step) {
    grid.moveTo(area.left, yOf(value)).lineTo(area.right, yOf(value));
    const tick = sceneLabel(
      shortNumber(value),
      { size: font * 0.8, fill: palette.faint, glow: null },
      palette,
    );
    tick.anchor.set(1, 0.5);
    tick.position.set(area.left - 10, yOf(value));
    display.addChild(tick);
  }
  grid.stroke({ width: 1, color: 0xffffff, alpha: 0.08 });
  display.addChildAt(grid, 1);
  const years = [...new Set(months.map((m) => year(m.month)))];
  const every = Math.max(1, Math.ceil(years.length / 9));
  months.forEach((month, index) => {
    if (!month.month.endsWith('-01')) return;
    const position = years.indexOf(year(month.month));
    if (position % every !== 0) return;
    const label = sceneLabel(
      year(month.month),
      { size: font * 0.8, fill: palette.faint, glow: null },
      palette,
    );
    label.anchor.set(0.5, 0);
    label.position.set(xOf(index), area.bottom + 8);
    display.addChild(label);
  });

  const points = months.map((month, index) => ({ x: xOf(index), y: yOf(month.count) }));
  const line = new Graphics();
  display.addChild(line);
  const peakIndex = months.findIndex((m) => m.count === peak);
  const marker = new Container();
  const peakPoint = points[peakIndex] ?? { x: area.left, y: area.top };
  marker.addChild(
    new Graphics()
      .circle(peakPoint.x, peakPoint.y, 7)
      .fill(0xffffff)
      .stroke({ width: 3, color: palette.accent }),
  );
  const peakMonth = months[peakIndex]?.month ?? '';
  const peakLabel = sceneLabel(
    `Peak ${sceneNumber(peak)}`,
    { size: 18, weight: 700, fill: 0xffffff, glow: null },
    palette,
  );
  const peakDate = sceneLabel(
    `${MONTHS[Number(peakMonth.slice(5, 7)) - 1] ?? ''} ${year(peakMonth)}`,
    { size: 15, fill: palette.muted, glow: null },
    palette,
  );
  const onLeft = peakPoint.x > area.left + 180;
  const boxWidth = Math.max(peakLabel.width, peakDate.width) + 20;
  const boxX = onLeft ? peakPoint.x - 30 - boxWidth : peakPoint.x + 30;
  const boxY = Math.max(area.top - 10, peakPoint.y - 20);
  marker.addChild(
    new Graphics()
      .roundRect(boxX, boxY, boxWidth, 48, Math.min(8, palette.radius))
      .fill({ color: 0x0e1016, alpha: 0.88 })
      .stroke({ width: 1, color: 0xffffff, alpha: 0.15 }),
  );
  peakLabel.position.set(boxX + 10, boxY + 4);
  peakDate.position.set(boxX + 10, boxY + 26);
  marker.addChild(peakLabel, peakDate);
  display.addChild(marker);
  return {
    display,
    update(_progress, elapsed) {
      drawRevealedLine(
        line,
        points,
        area.bottom,
        clampUnit((elapsed - 150) / 1100),
        palette.accent,
        0.22,
      );
      marker.alpha = clampUnit((elapsed - 850) / 300);
    },
  };
}

/** A whole number with thousands separators. */
function sceneNumber(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

/** The skills the strain graph adds up (`aimNoSliders` repeats `aim` and is left out). */
const STRAIN_SKILLS = ['aim', 'speed', 'flashlight'];

/** The strain graph's values: the known skills summed per section, smoothed over 3 sections. */
export function strainCurve(strains: NonNullable<SceneData['beatmap']['strains']>): number[] {
  const skills = STRAIN_SKILLS.map((name) => strains.skills[name]).filter((v) => v !== undefined);
  const length = Math.max(0, ...skills.map((values) => values.length));
  const sums = Array.from({ length }, (_, i) =>
    skills.reduce((sum, values) => sum + (values[i] ?? 0), 0),
  );
  return sums.map((_, i) => {
    const window = sums.slice(Math.max(0, i - 1), i + 2);
    return window.reduce((sum, value) => sum + value, 0) / window.length;
  });
}

/**
 * With `failPoint` the graph sits in a tile of its own, the curve in its lower part under the
 * room the scene's texts take (FAILED at, how much of the map).
 */
const FAIL_PLOT = { margin: 16, top: 0.42, bottom: 8 };

/**
 * The strain graph. With `failPoint` and a failed play it is a tile with the curve of the whole
 * beatmap: the part the play got through in the failure colour, the rest dimmed, and a white
 * line where it failed.
 */
function strainView(element: SceneElement, size: SceneRect, context: ElementContext): ElementView {
  const display = new Container();
  const { data, palette } = context;
  const strains = data.beatmap.strains;
  const curve = strains ? strainCurve(strains) : [];
  const peak = Math.max(...curve, 1e-9);
  const fraction =
    element.failPoint === true && data.play.failed !== null
      ? clampUnit(data.play.failed.fraction)
      : null;
  // The curve's box: the element's, or inside the tile of a failed play's.
  const plot =
    fraction === null
      ? { x: 0, y: 0, width: size.width, height: size.height }
      : {
          x: FAIL_PLOT.margin,
          y: size.height * FAIL_PLOT.top,
          width: size.width - 2 * FAIL_PLOT.margin,
          height: size.height * (1 - FAIL_PLOT.top) - FAIL_PLOT.bottom,
        };
  const points = curve.map((value, index) => ({
    x: (index / Math.max(1, curve.length - 1)) * plot.width,
    y: plot.height - (value / peak) * plot.height * 0.92,
  }));
  const chart = new Container();
  chart.position.set(plot.x, plot.y);
  const line = new Graphics();
  chart.addChild(line);
  if (fraction === null) {
    display.addChild(chart);
    return {
      display,
      update(_progress, elapsed) {
        drawRevealedLine(
          line,
          points,
          plot.height,
          clampUnit((elapsed - 100) / 1000),
          palette.accent,
          0.35,
        );
      },
    };
  }
  const rest = new Graphics();
  rest.alpha = 0.6;
  const marker = new Graphics()
    .rect(Math.round(fraction * plot.width) - 1, 0, 2, plot.height)
    .fill(0xffffff);
  marker.alpha = 0;
  chart.addChild(rest, marker);
  display.addChild(drawTile(size.width, size.height, palette), chart);
  return {
    display,
    update(_progress, elapsed) {
      const reveal = clampUnit((elapsed - 100) / 1000);
      // The played part in the failure colour, the rest of the beatmap dimmed.
      drawRevealedLine(line, points, plot.height, Math.min(reveal, fraction), palette.failed, 0.4);
      drawRevealedLine(rest, points, plot.height, reveal, palette.muted, 0.18, fraction);
      marker.alpha = clampUnit((elapsed - 850) / 300);
    },
  };
}

// ---------------------------------------------------------------------------
// Top plays
// ---------------------------------------------------------------------------

/** A row of the top plays: a website score, or this play. */
interface TopRow {
  grade: ReplayRank;
  mods: string[];
  maxCombo: number;
  accuracy: number;
  pp: number | null;
  /** When it was set; null for this play. */
  endedAt: number | null;
}

/** How long ago `then` was before `now`: `today`, `5d ago`, `3mo ago`, `2y ago`. */
export function agoText(then: number, now: number): string {
  const days = Math.floor((now - then) / 86_400_000);
  if (days < 1) return 'today';
  if (days < 31) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30.44)}mo ago`;
  return `${Math.floor(days / 365.25)}y ago`;
}

/** The mods of a website score as the scenes write them. */
function scoreMods(data: SceneData, score: OsuScore): string[] {
  const text = sceneText({ ...data, play: { ...data.play, mods: score.mods } }, 'play.mods');
  return (text ?? 'NM').split(' ');
}

function scoreRow(data: SceneData, score: OsuScore): TopRow {
  return {
    grade: score.rank,
    mods: scoreMods(data, score),
    maxCombo: score.maxCombo,
    accuracy: score.accuracy,
    pp: score.pp,
    endedAt: score.endedAt,
  };
}

/** The heading's height above the rows, and its size (that of the results' panel headings). */
const HEADING_HEIGHT = 40;
const HEADING_SIZE = 22;
/** The distance between rows and a row's height. */
const ROW_STEP = 52;
const ROW_HEIGHT = 48;
/** When this play slides in, after the list has appeared (template ms), and for how long. */
const INSERT_AT = 1700;
const INSERT_MS = 700;

function topPlaysView(
  element: SceneElement,
  size: SceneRect,
  context: ElementContext,
): ElementView {
  const { data, palette } = context;
  const online = data.online;
  const scores = online?.topPlays ?? [];
  const index = online?.topPlayIndex ?? null;
  const height = size.height - HEADING_HEIGHT;
  const slots = Math.max(1, Math.floor((height + ROW_STEP - ROW_HEIGHT) / ROW_STEP));
  const now = data.player.playedAt ?? Math.max(0, ...scores.map((s) => s.endedAt));
  const font = element.style.size;
  const display = new Container();

  // The heading belongs to the list, so that a panel holding the list goes with it.
  const heading = sceneLabel(
    `${data.player.name} · top plays`,
    { size: HEADING_SIZE, weight: 600, fill: palette.muted },
    palette,
  );
  heading.anchor.set(0, 0.5);
  heading.position.set(0, HEADING_HEIGHT / 2 - 5);
  display.addChild(heading);
  if (index !== null) {
    const note = sceneLabel(
      `this play: #${index + 1}`,
      { size: HEADING_SIZE, weight: 600, fill: palette.accent },
      palette,
    );
    note.anchor.set(1, 0.5);
    note.position.set(size.width, HEADING_HEIGHT / 2 - 5);
    display.addChild(note);
    fitWidth(heading, size.width - note.width - 24);
  } else fitWidth(heading, size.width);

  const list = new Container();
  list.y = HEADING_HEIGHT;
  const mask = new Graphics().rect(0, HEADING_HEIGHT, size.width, height).fill(0xffffff);
  list.mask = mask;
  display.addChild(list, mask);

  const thisPlay: TopRow = {
    grade: data.play.grade,
    mods: (sceneText(data, 'play.mods') ?? 'NM').split(' '),
    maxCombo: data.play.maxCombo,
    accuracy: data.play.accuracy,
    pp: data.play.pp,
    endedAt: null,
  };
  const rowView = (
    row: TopRow,
    highlighted: boolean,
  ): { view: Container; rank: ReturnType<typeof sceneLabel> } => {
    const view = new Container();
    if (highlighted)
      view.addChild(
        new Graphics()
          .roundRect(0, 0, size.width, ROW_HEIGHT, Math.min(12, palette.radius))
          .fill({ color: palette.accent, alpha: 0.2 })
          .stroke({ width: 2, color: palette.accent, alignment: 1 }),
      );
    const middle = ROW_HEIGHT / 2;
    const text = (
      content: string,
      x: number,
      anchor: number,
      fill: number,
      weight: 400 | 700 = 400,
    ) => {
      const label = sceneLabel(content, { size: font, weight, fill, glow: null }, palette);
      label.anchor.set(anchor, 0.5);
      label.position.set(x, middle);
      view.addChild(label);
      return label;
    };
    const rank = text('', 14, 0, highlighted ? palette.accent : palette.muted, 700);
    const letter = sceneText({ ...data, play: { ...data.play, grade: row.grade } }, 'play.grade');
    const grade = sceneLabel(
      letter ?? row.grade,
      { size: font * 1.1, weight: 900, fill: gradeColour(row.grade), italic: true, glow: null },
      palette,
    );
    grade.anchor.set(0.5);
    grade.position.set(100, middle);
    view.addChild(grade);
    const badges = drawModBadges(row.mods, 28, 16, palette);
    badges.position.set(150, middle - 14);
    view.addChild(badges);
    const right = size.width - 14;
    text(
      row.endedAt === null ? 'this play' : agoText(row.endedAt, now),
      right,
      1,
      highlighted ? 0xffffff : palette.faint,
    );
    const ppColour = highlighted ? palette.accent : palette.text;
    text(row.pp === null ? '—' : `${sceneNumber(row.pp)}pp`, right - 140, 1, ppColour, 700);
    text(`${formatAccuracyFloor(row.accuracy)}%`, right - 260, 1, palette.soft);
    text(`${sceneNumber(row.maxCombo)}x`, right - 390, 1, palette.soft);
    return { view, rank };
  };

  // Only the rows that can show: those in the list, and the one this play may push out of it.
  const rows = scores
    .slice(0, slots + 1)
    .map((score, i) => ({ ...rowView(scoreRow(data, score), false), at: i }));
  for (const row of rows) list.addChild(row.view);
  const inserted = index === null ? null : rowView(thisPlay, true);
  if (inserted) list.addChild(inserted.view);
  // Where this play shows: its place, or the last slot when its place is further down.
  const slot = index === null ? null : Math.min(index, slots - 1);

  return {
    display,
    update(_progress, elapsed) {
      const q = inserted ? easeOut(clampUnit((elapsed - INSERT_AT) / INSERT_MS)) : 0;
      for (const row of rows) {
        const below = slot !== null && row.at >= slot;
        const position = row.at + (below ? q : 0);
        row.view.y = position * ROW_STEP;
        // The row pushed out of the list fades as it goes.
        row.view.alpha = below && row.at === slots - 1 ? 1 - q : 1;
        const shown = row.at + 1 + (index !== null && row.at >= index && q > 0.5 ? 1 : 0);
        if (row.rank.text !== `#${shown}`) row.rank.text = `#${shown}`;
      }
      if (inserted && slot !== null && index !== null) {
        inserted.view.y = slot * ROW_STEP;
        inserted.view.alpha = q;
        const pop = 0.94 + 0.06 * q + 0.025 * Math.sin(Math.PI * q);
        inserted.view.scale.set(pop);
        inserted.view.pivot.set(size.width / 2, ROW_HEIGHT / 2);
        inserted.view.position.x = size.width / 2;
        inserted.view.y += ROW_HEIGHT / 2;
        if (inserted.rank.text !== `#${index + 1}`) inserted.rank.text = `#${index + 1}`;
      }
    },
  };
}

// ---------------------------------------------------------------------------
// Leaderboard place
// ---------------------------------------------------------------------------

function leaderboardView(
  element: SceneElement,
  size: SceneRect,
  context: ElementContext,
): ElementView {
  const display = new Container();
  const { palette } = context;
  const online = context.data.online;
  const place = sceneLabel(
    sceneText(context.data, 'online.leaderboardRank') ?? '',
    { ...labelOptions(element.style, context) },
    palette,
  );
  const suffix = sceneLabel('on this map', { size: 30, weight: 600, fill: palette.text }, palette);
  place.position.set(0, 0);
  suffix.anchor.set(0, 1);
  suffix.position.set(place.width + 12, element.style.size * 1.1);
  display.addChild(place, suffix);
  const first = online?.previousFirst ?? null;
  if (first) {
    const y = element.style.size * 1.25 + 14;
    display.addChild(
      new Graphics().rect(0, y, size.width, 1).fill({ color: 0xffffff, alpha: 0.1 }),
    );
    const pp = first.pp === null ? '' : ` · ${sceneNumber(first.pp)}pp`;
    const accuracy = ` · ${formatAccuracyFloor(first.accuracy)}%`;
    const note = sceneLabel(
      `Previous #1: ${first.user.username}${pp}${accuracy}`,
      { size: 21, fill: palette.muted },
      palette,
    );
    note.position.set(0, y + 12);
    fitWidth(note, size.width);
    display.addChild(note);
  }
  return { display, update() {} };
}

/** The view of a chart-like element (see `createElementView`). */
export function createChartView(
  element: SceneElement,
  size: SceneRect,
  context: ElementContext,
): ElementView {
  switch (element.type) {
    case 'difficultyBars':
      return difficultyView(element, size, context);
    case 'playCountGraph':
      return playCountView(element, size, context);
    case 'strainGraph':
      return strainView(element, size, context);
    case 'topPlays':
      return topPlaysView(element, size, context);
    case 'leaderboardPlace':
      return leaderboardView(element, size, context);
    default:
      throw new Error(`Not a chart element: ${element.type}`);
  }
}
