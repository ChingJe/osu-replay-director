/**
 * Framing a picture of the user's on the monitor: which frames the selected clip offers, and how a
 * drag moves the picture under its frame (through the layer's own transform, whatever it is).
 */
import { CLASSIC_THEME } from '@ord/core';
import { afterEach, describe, expect, it } from 'vitest';
import type { FrameNode } from '@ord/core';
import { styledLookKey } from '@ord/core/edit';
import type { FramedPicture } from '@ord/core';
import type { ElementClip, SceneClip } from '@ord/core/edit';
import {
  framedSites,
  framedSitesOf,
  registerFramedSites,
} from '../src/render/pack/framed-sites.ts';
import {
  frameEdit,
  frameSession,
  framingHandles,
  framingPeers,
} from '../src/studio/monitor/monitor-framing.ts';
import type { PickTarget } from '../src/studio/monitor/monitor-pick.ts';

const SHA = 'a'.repeat(64);
const FILE = { sha256: SHA, type: 'png' as const, name: 'me.png' };
const BOX = { x: 100, y: 50, width: 400, height: 200 };

/** An image node of the user's framed picture, 100 x 100 at (20, 30) of the pack's box. */
const IMAGE = {
  type: 'image',
  x: 20,
  y: 30,
  width: 100,
  height: 100,
  originX: 0,
  originY: 0,
  scaleX: 1,
  scaleY: 1,
  src: { kind: 'image', source: 'library', id: SHA, frame: { x: 0, y: 0, scale: 1 } },
} as unknown as FrameNode;

const clip = (player: ElementClip['player'], id = 'a'): ElementClip =>
  ({
    id,
    kind: 'element',
    type: 'playerInfo',
    styleId: 'builtin:x',
    options: {},
    theme: CLASSIC_THEME,
    ...(player === undefined ? {} : { player }),
  }) as unknown as ElementClip;

/** A layer whose box is drawn at `scale` times its size, from (10, 20). */
const target = (scale: number): PickTarget =>
  ({
    box: BOX,
    map: { a: scale, b: 0, c: 0, d: scale, tx: 10, ty: 20 },
    inverse: { a: 1 / scale, b: 0, c: 0, d: 1 / scale, tx: -10 / scale, ty: -20 / scale },
  }) as unknown as PickTarget;

const stops: (() => void)[] = [];
afterEach(() => {
  while (stops.length > 0) stops.pop()!();
});
const show = (own: ElementClip | SceneClip, nodes: readonly FrameNode[]): void => {
  stops.push(
    registerFramedSites(styledLookKey(own), () =>
      framedSitesOf(nodes, { width: 400, height: 200 }),
    ),
  );
};
const size = () => ({ w: 400, h: 200 });

describe('the frames of the pictures a clip has chosen', () => {
  it('are found in what the pack draws, placed by the groups it is in', () => {
    const group = {
      type: 'group',
      x: 40,
      y: 0,
      originX: 0,
      originY: 0,
      scaleX: 0.5,
      scaleY: 0.5,
      translate: [4, 0],
      children: [IMAGE],
    } as unknown as FrameNode;
    expect(framedSitesOf([group], { width: 400, height: 200 })).toEqual([
      // (40 + 4 + 20 * 0.5, 0 + 30 * 0.5) of a 400 x 200 box; 50 x 50 pixels.
      { sha256: SHA, x: 54 / 400, y: 15 / 200, w: 50 / 400, h: 50 / 200, width: 50, height: 50 },
    ]);
  });

  it('leave out pictures the user did not choose', () => {
    const website = { ...IMAGE, src: { kind: 'image', source: 'avatar', id: SHA } } as never;
    const plain = {
      ...IMAGE,
      src: { kind: 'image', source: 'library', id: SHA },
    } as unknown as FrameNode;
    expect(framedSitesOf([website, plain], { width: 400, height: 200 })).toEqual([]);
  });

  it('are listed only while a view draws them', () => {
    const own = clip({ avatar: { asset: FILE, frame: { x: 0, y: 0, scale: 1 } } });
    expect(framedSites(styledLookKey(own))).toEqual([]);
    show(own, [IMAGE]);
    expect(framedSites(styledLookKey(own))).toHaveLength(1);
    stops.pop()!();
    expect(framedSites(styledLookKey(own))).toEqual([]);
  });
});

describe('the frames the monitor offers', () => {
  const own = clip({ avatar: { asset: FILE, frame: { x: 0.25, y: 0, scale: 1 } } });

  it('are those of the clip’s own pictures, where the layer shows them', () => {
    show(own, [IMAGE]);
    const [handle] = framingHandles(own, target(1), size);
    expect(handle).toMatchObject({ clipId: 'a', field: 'avatar', frameSize: { w: 100, h: 100 } });
    // The frame is (20, 30) in the pack's box, which is drawn at (100, 50): plus the map's move.
    expect(handle!.quad.map((point) => [point.x, point.y])).toEqual([
      [10 + 100 + 20, 20 + 50 + 30],
      [10 + 100 + 120, 20 + 50 + 30],
      [10 + 100 + 120, 20 + 50 + 130],
      [10 + 100 + 20, 20 + 50 + 130],
    ]);
  });

  it('are of each player of a card of two plays, and an edit of one is of that player', () => {
    const other = 'b'.repeat(64);
    const avatar = (sha256: string) => ({
      asset: { ...FILE, sha256 },
      frame: own.player!.avatar!.frame,
    });
    const card = {
      ...own,
      kind: 'scene',
      scene: 'results',
      options: { 'left-play': 'second' },
      player: { avatar: avatar(SHA) },
      secondPlayer: { avatar: avatar(other) },
    } as unknown as SceneClip;
    const second = { ...IMAGE, src: { ...(IMAGE as { src: object }).src, id: other } } as never;
    show(card, [IMAGE, second]);
    const handles = framingHandles(card, target(1), size);
    expect(handles.map(({ play, asset }) => [play, asset.sha256])).toEqual([
      [2, other],
      [undefined, SHA],
    ]);
    const peers = framingPeers([card]);
    expect(frameEdit(handles[0]!, peers, { scale: 2 })).toEqual({
      op: 'setPlayerPictures',
      play: 2,
      field: 'avatar',
      pictures: [{ clip: 'a', value: { ...avatar(other), frame: { x: 0.25, y: 0, scale: 2 } } }],
    });
    expect(frameEdit(handles[1]!, peers, { scale: 2 })).not.toHaveProperty('play');
  });

  it('are still found on a leaderboard that keeps rows of its own', () => {
    const board = {
      ...own,
      type: 'leaderboard',
      rows: { edits: { 's:1': { shown: false } }, added: [] },
    } as unknown as ElementClip;
    show(board, [IMAGE]);
    expect(framingHandles(board, target(1), size)).toHaveLength(1);
    // The sites are those of the look with the rows: a key without them finds none.
    expect(
      framedSites(styledLookKey({ ...board, rows: undefined } as unknown as ElementClip)),
    ).toEqual([]);
  });

  it('are still found on a results card that lists best scores of its own', () => {
    const card = {
      ...own,
      kind: 'scene',
      scene: 'results',
      topPlays: { edits: { 's:1': { shown: false } }, added: [] },
    } as unknown as SceneClip;
    show(card, [IMAGE]);
    expect(framingHandles(card, target(1), size)).toHaveLength(1);
    // The sites are those of the look with the best scores: a key without them finds none.
    expect(
      framedSites(styledLookKey({ ...card, topPlays: undefined } as unknown as SceneClip)),
    ).toEqual([]);
  });

  it('are none for a clip with no picture of its own, or one the pack does not draw', () => {
    show(own, [IMAGE]);
    expect(framingHandles(clip(undefined), target(1), size)).toEqual([]);
    expect(framingHandles(clip({ name: 'x' }), target(1), size)).toEqual([]);
    expect(
      framingHandles(
        clip({ avatar: { asset: null, frame: own.player!.avatar!.frame } }),
        target(1),
        size,
      ),
    ).toEqual([]);
    expect(framingHandles(own, undefined, size)).toEqual([]);
    // A picture whose size is not known yet cannot be framed.
    expect(framingHandles(own, target(1), () => undefined)).toEqual([]);
  });

  it('are none while the pack draws no frame for the picture', () => {
    expect(framingHandles(own, target(1), size)).toEqual([]);
    show(own, []);
    expect(framingHandles(own, target(1), size)).toEqual([]);
  });
});

describe('a drag of the picture', () => {
  const own = clip({ avatar: { asset: FILE, frame: { x: 0, y: 0, scale: 1 } } });

  /** The framing the drag by (dx, dy) reference pixels makes, at a layer scale. */
  const dragged = (scale: number, dx: number, dy: number) => {
    show(own, [IMAGE]);
    const [handle] = framingHandles(own, target(scale), size);
    const session = frameSession(handle!, framingPeers([own]), { x: 300, y: 200 })!;
    const { edit } = session.edit({ x: 300 + dx, y: 200 + dy }, true);
    expect(edit).toMatchObject({ op: 'setPlayerPictures', field: 'avatar' });
    const [written, ...others] = (
      edit as unknown as { pictures: { clip: string; value: FramedPicture }[] }
    ).pictures;
    expect(others).toEqual([]);
    expect(written!.clip).toBe('a');
    return written!.value.frame;
  };

  it('moves the picture with the pointer along the side it overflows', () => {
    // 400 x 200 covers a 100 x 100 frame as 200 x 100: it overflows by 100 px across.
    expect(dragged(1, 25, 40)).toEqual({ x: -0.5, y: 0, scale: 1 });
    expect(dragged(1, -25, 0).x).toBe(0.5);
  });

  it('is the same in the frame’s own pixels at any scale of the layer', () => {
    // The layer drawn at half size: a pointer move of 12.5 is 25 pixels of the pack's.
    expect(dragged(0.5, 12.5, 0).x).toBe(-0.5);
    expect(dragged(2, 50, 0).x).toBe(-0.5);
  });

  it('keeps the picture’s file and only its framing, and never leaves the frame uncovered', () => {
    expect(dragged(1, -10_000, 0).x).toBe(1);
    show(own, [IMAGE]);
    const [handle] = framingHandles(own, target(1), size);
    expect(frameEdit(handle!, framingPeers([own]), { x: 0.1, y: 0.2, scale: 2 })).toEqual({
      op: 'setPlayerPictures',
      field: 'avatar',
      pictures: [{ clip: 'a', value: { asset: FILE, frame: { x: 0.1, y: 0.2, scale: 2 } } }],
    });
  });

  it('is not made for a layer that is flattened to nothing', () => {
    show(own, [IMAGE]);
    const flat = { ...target(1), inverse: null } as unknown as PickTarget;
    expect(framingHandles(own, flat, size)).toEqual([]);
  });
});

describe('framing with several clips selected', () => {
  const OTHER = { sha256: 'b'.repeat(64), type: 'png' as const, name: 'you.png' };
  const a = clip({ avatar: { asset: FILE, frame: { x: 0.25, y: 0, scale: 1 } } }, 'a');
  // Its own picture and framing; both its sides move once it is zoomed.
  const b = {
    ...clip({ avatar: { asset: OTHER, frame: { x: -0.5, y: 0.5, scale: 2 } } }, 'b'),
    styleId: 'builtin:y',
  } as ElementClip;
  const bare = clip({ name: 'x' }, 'c');
  const covered = clip(
    {
      avatar: { asset: FILE, frame: { x: 0, y: 0, scale: 1 } },
      cover: { asset: OTHER, frame: { x: 0.9, y: 0.9, scale: 3 } },
    },
    'd',
  );
  const peers = framingPeers([a, b, bare]);
  type Written = { clip: string; value: FramedPicture }[];
  const written = (edit: unknown): Written => (edit as { pictures: Written }).pictures;

  it('lists the chosen pictures of the selected clips, drawn now or not', () => {
    expect(peers.map((peer) => [peer.clipId, peer.field])).toEqual([
      ['a', 'avatar'],
      ['b', 'avatar'],
    ]);
    expect(
      framingPeers([covered]).map((peer) => [peer.clipId, peer.field, peer.picture.asset.sha256]),
    ).toEqual([
      ['d', 'avatar', SHA],
      ['d', 'cover', OTHER.sha256],
    ]);
  });

  it('are outlined for every selected clip that draws one', () => {
    show(a, [IMAGE]);
    const { src } = IMAGE as unknown as { src: object };
    const other = { ...IMAGE, src: { ...src, id: OTHER.sha256 } };
    show(b, [other as unknown as FrameNode]);
    const handles = [a, b].flatMap((own) => framingHandles(own, target(1), size));
    expect(handles.map((handle) => handle.clipId)).toEqual(['a', 'b']);
  });

  it('write the side a drag moved along to every picture, each keeping its other values', () => {
    show(a, [IMAGE]);
    const [handle] = framingHandles(a, target(1), size);
    const session = frameSession(handle!, peers, { x: 300, y: 200 })!;
    // 25 pixels right: the dragged picture follows the pointer exactly, to x = -0.25 (0.25 - 0.5).
    const { edit } = session.edit({ x: 325, y: 240 }, true);
    expect(written(edit)).toEqual([
      { clip: 'a', value: { asset: FILE, frame: { x: -0.25, y: 0, scale: 1 } } },
      // The other picture gets the same x only: its y and scale stay.
      { clip: 'b', value: { asset: OTHER, frame: { x: -0.25, y: 0.5, scale: 2 } } },
    ]);
  });

  it('write nothing of a side the dragged picture fits, and leave clips with no picture alone', () => {
    show(a, [IMAGE]);
    const [handle] = framingHandles(a, target(1), size);
    const session = frameSession(handle!, peers, { x: 300, y: 200 })!;
    // Only down: the dragged picture fits down, so no y goes to the other.
    const { edit } = session.edit({ x: 300, y: 260 }, true);
    expect(written(edit).map((entry) => [entry.clip, entry.value.frame])).toEqual([
      ['a', { x: 0.25, y: 0, scale: 1 }],
      ['b', { x: -0.5, y: 0.5, scale: 2 }],
    ]);
  });

  it('write only the scale for the wheel, and only into the pictures of the same field', () => {
    show(covered, [IMAGE]);
    const [handle] = framingHandles(covered, target(1), size);
    const edit = frameEdit(handle!, framingPeers([a, b, covered]), { scale: 2.5 });
    expect(written(edit).map((entry) => [entry.clip, entry.value.frame])).toEqual([
      ['a', { x: 0.25, y: 0, scale: 2.5 }],
      ['b', { x: -0.5, y: 0.5, scale: 2.5 }],
      ['d', { x: 0, y: 0, scale: 2.5 }],
    ]);
    // The cover of the clip that has one is another field: not part of this edit.
    expect(edit).toMatchObject({ field: 'avatar' });
  });
});
