/** What the compositor and the monitor share about a layer: what it turns about and how opaque it is. */
import { describe, expect, it } from 'vitest';
import type { Layer } from '@ord/core/edit';
import {
  REFERENCE_FRAME,
  boxOfPlay,
  centreOf,
  elementOpacity,
} from '../src/geometry/layer-place.ts';

const element = (
  patch: Partial<Extract<Layer, { kind: 'element' }>>,
): Extract<Layer, { kind: 'element' }> => ({
  kind: 'element',
  clipId: 'c',
  track: 0,
  elementId: 'e',
  placement: {
    rect: null,
    position: [0, 0],
    scale: 1,
    rotation: 0,
    opacity: 0.8,
    crop: [0, 0, 0, 0],
    group: null,
  },
  clock: null,
  offline: null,
  data: { kind: 'live', play: 0, hud: { opacity: 0.5, carry: null } },
  card: null,
  ...patch,
});

describe('where a play-like layer turns about', () => {
  const playfield = { x: 384, y: 126, width: 1152, height: 864 };
  it('is the clip’s rectangle, else the playfield, else the frame', () => {
    const rect = { x: 10, y: 20, width: 30, height: 40 };
    expect(boxOfPlay(rect, new Map([['playfield', playfield]]))).toBe(rect);
    expect(boxOfPlay(null, new Map([['playfield', playfield]]))).toBe(playfield);
    expect(boxOfPlay(null, new Map())).toBe(REFERENCE_FRAME);
    expect(centreOf(playfield)).toEqual([960, 558]);
  });
});

describe('the opacity of an element layer', () => {
  it('is its placement’s times the HUD’s blend when live, and times the followed card’s fade', () => {
    const fades: unknown[] = [];
    const fade = (card: unknown) => {
      fades.push(card);
      return 0.5;
    };
    expect(elementOpacity(element({}), fade)).toBeCloseTo(0.4, 12);
    expect(elementOpacity(element({ data: { kind: 'result' } }), fade)).toBeCloseTo(0.8, 12);
    const card = {
      scene: 'results',
      sceneTime: 1,
      sceneDuration: 9,
      edges: { entrance: true, exit: true },
    } as const;
    expect(elementOpacity(element({ card }), fade)).toBeCloseTo(0.2, 12);
    expect(fades).toEqual([card]);
  });
});
