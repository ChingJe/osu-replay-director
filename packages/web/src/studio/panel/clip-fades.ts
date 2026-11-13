/**
 * The panel's rows for the fades of a clip: a picture fades its opacity in and out, a sound its
 * gain. The two fields of a clip, the switch that links the fades of a linked picture and sound
 * (a change of one then changes the other), and, for a play, a Sound section with the fades of its
 * game sound beside the Picture section.
 */

import { clipDuration, clipPlaces } from '@ord/core/edit';
import type { AudioClip, ClipPlace, Link, VideoClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { createSwitch } from '../../ui/switch.ts';
import { formRow } from '../../ui/options-form.ts';
import { clipName } from '../timeline/labels.ts';
import { clipField } from './clip-field.ts';
import type { PanelContext } from './context.ts';
import { actions, button, section } from './parts.ts';

/** The fields of the fades (in seconds) of `clip`; `prefix` names them for the tests (`clip-fade-in`…). */
export function fadeFields(
  ctx: PanelContext,
  clip: Readonly<VideoClip | AudioClip>,
  prefix: string,
): HTMLElement[] {
  const length = clipDuration(clip, ctx.state.timeline.clockRate);
  const field = (side: 'in' | 'out'): HTMLElement => {
    const ms = side === 'in' ? clip.fadeInMs : clip.fadeOutMs;
    const key = side === 'in' ? 'fadeInMs' : 'fadeOutMs';
    const text = side === 'in' ? 'Fade in' : 'Fade out';
    return formRow(
      text,
      clipField(ctx, {
        label: `${text} of the clip`,
        name: `${prefix}-fade-${side}`,
        value: ms / 1000,
        unit: 's',
        perPixel: ctx.frameMs / 1000,
        min: 0,
        max: length / 1000,
        decimals: 3,
        // A linked partner follows; Alt on the drag handles is the way to change one alone.
        patch: (seconds) => ({
          op: 'setClip',
          clip: clip.id,
          patch: { [key]: Math.round(seconds * 1000) },
          alone: false,
        }),
      }),
    );
  };
  return [field('in'), field('out')];
}

/** The link `clipId` is in with the clip on the other side of it (a picture's sound, a sound's picture). */
export function linkedClip(
  ctx: PanelContext,
  clipId: string,
): { link: Link; partner: ClipPlace } | null {
  const { timeline } = ctx.state;
  const link = timeline.links.find((entry) => entry.video === clipId || entry.audio === clipId);
  if (link === undefined) return null;
  const partner = clipPlaces(timeline).get(link.video === clipId ? link.audio : link.video);
  return partner === undefined ? null : { link, partner };
}

/** The switch that links the fades of `clipId` and its partner, with the partner's name. */
export function linkFadesRow(ctx: PanelContext, clipId: string): HTMLElement[] {
  const found = linkedClip(ctx, clipId);
  if (found === null) return [];
  const { state } = ctx;
  const { link, partner } = found;
  const name = clipName(partner.clip, ctx.elements);
  return [
    el('div', { class: 'studio-switch-line' }, [
      createSwitch({
        label: `Link fades with ‘${name}’`,
        name: 'link-fades',
        checked: link.fadesLinked,
        onChange: (linked) =>
          state.edit({ op: 'setLinkFades', link: link.id, linked, from: clipId }),
      }),
    ]),
  ];
}

/**
 * The rows of the fades of a picture clip: its Picture section, and, for a play, the Sound section
 * of its game sound (which is linked to it) with the switch that ties the two together.
 */
export function pictureFadeRows(
  ctx: PanelContext,
  place: Extract<ClipPlace, { kind: 'video' }>,
): HTMLElement[] {
  const { clip } = place;
  const rows: HTMLElement[] = [section('Picture'), ...fadeFields(ctx, clip, 'clip')];
  const found = linkedClip(ctx, clip.id);
  if (found === null || found.partner.kind !== 'audio') return rows;
  if (clip.kind === 'playfield') {
    const sound = found.partner.clip;
    rows.push(
      section('Sound'),
      ...fadeFields(ctx, sound, 'sound'),
      ...linkFadesRow(ctx, clip.id),
      actions(
        button('Select linked sound', 'select-linked-sound', () => {
          ctx.state.select({ clips: [sound.id] });
        }),
      ),
    );
  } else {
    rows.push(...linkFadesRow(ctx, clip.id));
  }
  return rows;
}
