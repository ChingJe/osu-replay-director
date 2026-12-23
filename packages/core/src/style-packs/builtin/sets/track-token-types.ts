import type { PaperInk } from './paper-token-types.ts';
import type { PlateInk } from './token-types.ts';

export interface ComboTrackTokens {
  readonly shape: ComboTrackShape;
}

export type ComboTrackShape =
  TrackPlain | TrackBlocks | TrackLines | TrackSlabs | TrackPaper | TrackBracket | TrackCut;

export interface TrackBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface TrackNumber {
  /** Where the number starts and the middle line it stands on; the mark after it is `markSize` px. */
  readonly number: { readonly x: number; readonly y: number; readonly markSize: number };
}

interface TrackShape extends TrackNumber {
  /** As long as the beatmap's full combo. */
  readonly track: TrackBox;
}

/** `x` is the right end of the text, `y` its middle line. */
interface TagText {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

/** A box with `FC` in it, the text's middle at `text` from the box's corner. */
interface TagBox extends TrackBox {
  readonly text: { readonly x: number; readonly y: number; readonly size: number };
}

export interface TrackPlain extends TrackShape {
  readonly kind: 'plain';
  readonly cap: TrackBox;
  /** A triangle pointing up, `half` px either side of its middle, centred on `y`. */
  readonly notch: { readonly half: number; readonly y: number };
  readonly fc: TagText;
}

export interface TrackBlocks extends TrackShape {
  readonly kind: 'blocks';
  readonly bestWidth: number;
  /** What is left of the block of `FC` once a full combo is lost. */
  readonly stub: { readonly width: number; readonly fill: string };
  readonly fc: TagBox;
  readonly ink: PlateInk;
}

export interface TrackLines extends TrackShape {
  readonly kind: 'lines';
  readonly ruleY: number;
  readonly now: { readonly width: number; readonly height: number };
  readonly best: { readonly width: number; readonly height: number; readonly alpha: number };
  readonly end: { readonly width: number; readonly aliveWidth: number; readonly height: number };
  readonly fc: TagText;
}

export interface TrackSlabs extends TrackNumber {
  readonly kind: 'slabs';
  /** `count` chips, `pitch` px from one to the next with `gap` px of it left free. */
  readonly chips: {
    readonly x: number;
    readonly y: number;
    readonly count: number;
    readonly pitch: number;
    readonly gap: number;
    readonly height: number;
    readonly lean: number;
    readonly rest: string;
    readonly best: string;
  };
  readonly fc: TagBox & { readonly lean: number };
  readonly ink: PlateInk;
}

export interface TrackPaper extends TrackShape, PaperInk {
  readonly kind: 'paper';
  /** How far under the fill the second ink of the best is printed. */
  readonly off: number;
  readonly base: { readonly y: number; readonly height: number };
  readonly cap: TrackBox;
  readonly fc: TagText & { readonly weight: number; readonly off: number };
}

export interface TrackBracket extends TrackShape {
  readonly kind: 'bracket';
  readonly edge: { readonly colour: string; readonly opacity: number };
  readonly line: { readonly height: number; readonly fill: string };
  readonly ticks: {
    readonly y: number;
    readonly count: number;
    readonly every: number;
    readonly long: number;
    readonly short: number;
    readonly fill: string;
  };
  /** A triangle pointing down, from `y`; its line is `stroke` px where it is hollow. */
  readonly best: {
    readonly y: number;
    readonly half: number;
    readonly depth: number;
    readonly stroke: number;
  };
  readonly fc: TagBox & { readonly arm: number };
}

export interface TrackCut extends TrackShape {
  readonly kind: 'cut';
  readonly tip: number;
  /** The bright line along the fill, `inset` px from its ends. */
  readonly core: { readonly height: number; readonly inset: number; readonly alpha: number };
  /** The diamond, `half` px from its middle to a point, kept `margin` px inside the track. */
  readonly best: { readonly half: number; readonly margin: number; readonly stroke: number };
  readonly fc: TagBox & { readonly cut: number };
  readonly ink: PlateInk;
}
