/**
 * Framing a picture of the user's on the monitor (a player's own avatar or cover): the frame the
 * style draws it in is outlined over the picture, a drag inside it moves the picture under the
 * frame and the wheel zooms it. Pure, in reference pixels: the geometry is the one the renderer
 * and the inspector draw by (`framedPictureRect`).
 */

import { isPictureField, movedPictureFrame } from '@ord/core';
import type { AssetRef, PictureFrame, PlayerOverrides } from '@ord/core';
import type { ElementClip, SceneClip, TimelineEdit } from '@ord/core/edit';
import { lookKey } from '@ord/core/edit';
import { apply } from '../../geometry/affine.ts';
import { framedSites } from '../../render/pack/framed-sites.ts';
import type { PickTarget, Point, Quad } from './monitor-pick.ts';
import type { DragSession } from './monitor-sessions.ts';

/** A framed picture of the selected clip as the monitor can edit it. */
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
  const sites = [
    ...framedSites(
      lookKey({
        type: clip.kind === 'scene' ? clip.scene : clip.type,
        styleId: clip.styleId,
        options: clip.options,
        theme: clip.theme,
        player,
        rows: clip.kind === 'element' ? clip.rows : undefined,
      }),
    ),
  ];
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

/** The edit that keeps `frame` as the framing of the picture `handle` is. */
export function frameEdit(handle: FramingHandle, frame: Readonly<PictureFrame>): TimelineEdit {
  return {
    op: 'setPlayer',
    clips: [handle.clipId],
    field: handle.field,
    value: { asset: handle.asset, frame: { ...frame } },
  };
}

/**
 * Drags the picture of `handle` inside its frame as the pointer moves from `from`: the picture
 * follows the pointer (a side it exactly fits cannot move, as the picture always covers its frame).
 */
export function frameSession(handle: FramingHandle, from: Point): DragSession | null {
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
      return { edit: frameEdit(handle, frame), guides: [] };
    },
  };
}
