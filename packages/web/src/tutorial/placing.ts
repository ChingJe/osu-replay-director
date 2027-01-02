/** In CSS pixels of the window. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

type Size = Pick<Box, 'w' | 'h'>;

/** The side of the target the card is on; `corner` when it is not beside it. */
export type Side = 'right' | 'left' | 'below' | 'above' | 'corner';

export interface Around {
  readonly window: Size;
  /** What is pointed at; the card goes near the first. */
  readonly targets: readonly Box[];
  /** What the card never covers when there is any other place. */
  readonly keep: readonly Box[];
  /** Words: covering fewer of them is better. */
  readonly words: readonly Box[];
  /** Controls: covering fewer of them is better. */
  readonly controls: readonly Box[];
}

export interface Placed {
  readonly x: number;
  readonly y: number;
  readonly side: Side;
}

const GAP = 12;
const EDGE = 8;

export function overlap(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return Math.max(0, w) * Math.max(0, h);
}

function distance(a: Box, b: Box): number {
  const dx = Math.max(a.x - (b.x + b.w), b.x - (a.x + a.w), 0);
  const dy = Math.max(a.y - (b.y + b.h), b.y - (a.y + a.h), 0);
  return Math.hypot(dx, dy);
}

/** Where a card about nothing on the page goes: at the right, at the top unless that is over `keep`. */
export function placeAtRight(size: Size, { window, keep }: Around): Placed {
  const x = window.w - size.w - GAP;
  const top = { x, y: GAP * 7, side: 'corner' as const };
  const free = keep.every((one) => overlap({ ...top, ...size }, one) === 0);
  return free ? top : { ...top, y: window.h - size.h - GAP };
}

function corners(size: Size, window: Size): Placed[] {
  const right = window.w - size.w - GAP;
  const bottom = window.h - size.h - GAP;
  return [GAP, right, (window.w - size.w) / 2].flatMap((x) =>
    [bottom, GAP * 7].map((y) => ({ x, y, side: 'corner' as const })),
  );
}

function besides(size: Size, target: Box, gap: number): Placed[] {
  return [0.5, 0, 1].flatMap((k): Placed[] => {
    const y = target.y + (target.h - size.h) * k;
    const x = target.x + (target.w - size.w) * k;
    return [
      { x: target.x + target.w + gap, y, side: 'right' },
      { x: target.x - size.w - gap, y, side: 'left' },
      { x, y: target.y + target.h + gap, side: 'below' },
      { x, y: target.y - size.h - gap, side: 'above' },
    ];
  });
}

// Weights, in the unit of a covered CSS pixel squared: a control covered counts 1.
const OVER_TARGET = 400;
const OVER_KEEP = 1_000_000;
const OVER_WORDS = 6;
const PER_PX_AWAY = 120;
const PER_PX_MOVED = 40;
const CORNER = 20_000;

function best(size: Size, candidates: readonly Placed[], around: Around): Placed {
  const { window } = around;
  const [target] = around.targets;
  let found: (Placed & { cost: number }) | null = null;
  for (const wanted of candidates) {
    const x = Math.max(EDGE, Math.min(window.w - size.w - EDGE, wanted.x));
    const y = Math.max(EDGE, Math.min(window.h - size.h - EDGE, wanted.y));
    const box = { x, y, ...size };
    const moved = Math.abs(x - wanted.x) + Math.abs(y - wanted.y);
    let cost = moved * PER_PX_MOVED;
    for (const one of around.targets) {
      cost +=
        OVER_TARGET * overlap(box, { x: one.x - 6, y: one.y - 6, w: one.w + 12, h: one.h + 12 });
    }
    for (const one of around.keep) if (overlap(box, one) > 0) cost += OVER_KEEP + overlap(box, one);
    for (const one of around.words) cost += OVER_WORDS * overlap(box, one);
    for (const one of around.controls) cost += overlap(box, one);
    if (target !== undefined) cost += PER_PX_AWAY * distance(box, target);
    if (wanted.side === 'corner') cost += CORNER;
    if (found === null || cost < found.cost) found = { x, y, side: wanted.side, cost };
  }
  return { x: Math.round(found!.x), y: Math.round(found!.y), side: found!.side };
}

/** Where a card of `size` goes: beside the first target when that covers nothing that matters. */
export function placeCard(size: Size, around: Around, side?: Side): Placed {
  if (side === 'corner') return placeAtRight(size, around);
  const [target] = around.targets;
  const beside = target === undefined ? [] : besides(size, target, GAP);
  const asked = beside.filter((one) => one.side === side);
  if (asked.length > 0) return best(size, asked, around);
  return best(size, [...beside, ...corners(size, around.window)], around);
}

/** How much of a note is over or under its target when it runs off to one side, px. */
const NOTE_HOLD = 28;

/** Where the note of the other way goes: on one of the sides of `target`. */
export function placeNote(size: Size, target: Box, around: Around): Placed {
  const first = target.x - size.w + NOTE_HOLD;
  const last = target.x + target.w - NOTE_HOLD;
  const along = Array.from({ length: 13 }, (_, i) => first + ((last - first) * i) / 12);
  const aside = along.flatMap((x): Placed[] => [
    { x, y: target.y - size.h - GAP, side: 'above' },
    { x, y: target.y + target.h + GAP, side: 'below' },
  ]);
  return best(size, [...besides(size, target, GAP), ...aside], {
    ...around,
    targets: [target, ...around.targets],
  });
}
