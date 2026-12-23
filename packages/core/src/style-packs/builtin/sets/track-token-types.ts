export interface ComboTrackTokens {
  readonly shape: ComboTrackShape;
}

export type ComboTrackShape = TrackPlain;

interface TrackBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

interface TrackShape {
  /** Where the number starts and the middle line it stands on; the mark after it is `markSize` px. */
  readonly number: { readonly x: number; readonly y: number; readonly markSize: number };
  /** As long as the beatmap's full combo. */
  readonly track: TrackBox;
}

export interface TrackPlain extends TrackShape {
  readonly kind: 'plain';
  readonly cap: TrackBox;
  /** A triangle pointing up, `half` px either side of its middle, centred on `y`. */
  readonly notch: { readonly half: number; readonly y: number };
  /** `y` is the middle line. */
  readonly fc: { readonly y: number; readonly size: number };
}
