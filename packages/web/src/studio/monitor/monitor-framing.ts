/**
 * Framing a picture of the user's on the monitor (a player's own avatar or cover): the frame the
 * style draws it in is outlined over the picture, a drag inside it moves the picture under the
 * frame and the wheel zooms it. With several clips selected every one of them that has a picture
 * is outlined, and a drag or the wheel on one writes to all of them as the inspector's framing
 * does (`reframed`). Pure, in reference pixels: the geometry is the one the renderer and the
 * inspector draw by (`framedPictureRect`).
 */

import { changedFramePart, isPictureField, movedPictureFrame, reframed } from '@ord/core';
import type { AssetRef, ChosenPicture, PictureFrame, PlayerOverrides } from '@ord/core';
import type { ElementClip, SceneClip, TimelineEdit } from '@ord/core/edit';
import { styledLookKey } from '@ord/core/edit';
import { apply } from '../../geometry/affine.ts';
import { framedSites } from '../../render/pack/framed-sites.ts';
import type { PickTarget, Point, Quad } from './monitor-pick.ts';
import type { DragSession } from './monitor-sessions.ts';

/** A framed picture of a selected clip as the monitor can edit it. */
export interface FramingHandle {
  readonly clipId: string;
  readonly field: 'avatar' | 'cover';
  readonly asset: AssetRef;
  /** The picture's framing now. */
  readonly frame: Readonly<PictureFrame>;
  /** The size of the style's frame (in the pack's pixels) and of the picture (pixels). */
  readonly frameSize: { readonly w: number; readonly h: number };
  readonly picture: { readonly w: number; readonly h: number };
  /** The frame where the monitor shows it, and the layer's map back to its own box. */
  readonly quad: Quad;
  readonly target: PickTarget;
  /** The frame as a share of the layer's box. */
  readonly share: {
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  };
}

/**
 * The frames of the clip's own pictures where the style draws them. `size` gives a picture's pixels
 * (undefined: not loaded, so it cannot be framed yet).
 */
export function framingHandles(
  clip: ElementClip | SceneClip | undefined,
  target: PickTarget | undefined,
  size: (sha256: string) => { w: number; h: number } | undefined,
): FramingHandle[] {
  const player: PlayerOverrides | undefined = clip?.player;
  if (clip === undefined || target === undefined || player === undefined) return [];
  if (target.inverse === null) return [];
  const sites = [...framedSites(styledLookKey(clip))];
  const found: FramingHandle[] = [];
  for (const field of ['avatar', 'cover'] as const) {
    const own = player[field];
    if (own?.asset == null || !isPictureField(field)) continue;
    const at = sites.findIndex((site) => site.sha256 === own.asset!.sha256);
    const picture = size(own.asset.sha256);
    if (at < 0 || picture === undefined) continue;
    const site = sites.splice(at, 1)[0]!;
    const { box } = target;
    const corner = (x: number, y: number): Point => {
      const [px, py] = apply(target.map, [box.x + x * box.width, box.y + y * box.height]);
      return { x: px, y: py };
    };
    found.push({
      clipId: clip.id,
      field,
      asset: own.asset,
      frame: own.frame,
      frameSize: { w: site.width, h: site.height },
      picture,
      quad: [
        corner(site.x, site.y),
        corner(site.x + site.w, site.y),
        corner(site.x + site.w, site.y + site.h),
        corner(site.x, site.y + site.h),
      ],
      target,
      share: { x: site.x, y: site.y, w: site.w, h: site.h },
    });
  }
  return found;
}

/** A chosen picture of a selected clip, drawn at the playhead or not: what an edit of one is written to. */
export interface FramingPeer {
  readonly clipId: string;
  readonly field: 'avatar' | 'cover';
  readonly picture: ChosenPicture;
}

/** The chosen avatars and covers of `clips`. */
export function framingPeers(clips: readonly (ElementClip | SceneClip)[]): FramingPeer[] {
  return clips.flatMap((clip) =>
    (['avatar', 'cover'] as const).flatMap((field) => {
      const picture = clip.player?.[field];
      return picture?.asset == null
        ? []
        : [{ clipId: clip.id, field, picture: picture as ChosenPicture }];
    }),
  );
}

/**
 * The edit that sets the parts `part` of the framing in every picture of `peers` of the field
 * `handle` is, each keeping the parts it is not given.
 */
export function frameEdit(
  handle: FramingHandle,
  peers: readonly FramingPeer[],
  part: Readonly<Partial<PictureFrame>>,
): TimelineEdit {
  const same = peers.filter((peer) => peer.field === handle.field);
  return {
    op: 'setPlayerPictures',
    field: handle.field,
    pictures: reframed(
      same.map((peer) => peer.picture),
      part,
    ).map((write) => ({ clip: same[write.target]!.clipId, value: write.picture })),
  };
}

/**
 * Drags the picture of `handle` inside its frame as the pointer moves from `from`: the picture
 * follows the pointer (a side it exactly fits cannot move, as the picture always covers its frame).
 * The sides it moves along are set in every picture of `peers`.
 */
export function frameSession(
  handle: FramingHandle,
  peers: readonly FramingPeer[],
  from: Point,
): DragSession | null {
  const { inverse, box } = handle.target;
  if (inverse === null) return null;
  const start = handle.frame;
  const origin = apply(inverse, [from.x, from.y]);
  // The pack's pixels in a unit of the layer's box.
  const perBoxX = handle.frameSize.w / (handle.share.w * box.width);
  const perBoxY = handle.frameSize.h / (handle.share.h * box.height);
  return {
    label: `Framing of ${handle.field === 'avatar' ? 'the picture' : 'the cover'}`,
    edit(pointer) {
      const now = apply(inverse, [pointer.x, pointer.y]);
      const dx = (now[0] - origin[0]) * perBoxX;
      const dy = (now[1] - origin[1]) * perBoxY;
      const frame = movedPictureFrame(handle.frameSize, handle.picture, start, dx, dy);
      return { edit: frameEdit(handle, peers, changedFramePart(start, frame)), guides: [] };
    },
  };
}
