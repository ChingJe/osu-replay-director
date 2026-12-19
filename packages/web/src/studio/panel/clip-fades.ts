/**
 * The panel's rows for the fades of a clip: a picture fades its opacity in and out, a sound its
 * gain. The two fields of a clip, the switch that links the fades of a linked picture and sound
 * (a change of one then changes the other), and, for a play, a Sound section with the fades of its
 * game sound beside the Picture section.
 */

import { clipDuration, clipPlaces, fadeFollowers, linkOf } from '@ord/core/edit';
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
      side === 'in' ? 'fadeIn' : 'fadeOut',
    );
  };
  return [field('in'), field('out')];
}

/** The link `clipId` is in with the other clips of it (a picture's sound, a sound's picture, …). */
function linkedClips(
  ctx: PanelContext,
  clipId: string,
): { link: Link; partners: ClipPlace[] } | null {
  const { timeline } = ctx.state;
  const link = linkOf(timeline, clipId);
  if (link === undefined) return null;
  const places = clipPlaces(timeline);
  const partners = link.clips.flatMap((id) => (id === clipId ? [] : (places.get(id) ?? [])));
  return partners.length === 0 ? null : { link, partners };
}

/** The switch that links the fades of `clipId` and its partners, with the partner's name. */
export function linkFadesRow(ctx: PanelContext, clipId: string): HTMLElement[] {
  const found = linkedClips(ctx, clipId);
  if (found === null) return [];
  const { state } = ctx;
  const { link } = found;
  // Only the clips whose fades follow this clip's are named (core's one rule).
  const following = new Set(
    fadeFollowers(ctx.state.timeline, clipId, clipPlaces(ctx.state.timeline)),
  );
  const partners = found.partners.filter((partner) => following.has(partner.clip.id));
  if (partners.length === 0) return [];
  const name =
    partners.length === 1 ? `‘${clipName(partners[0]!.clip)}’` : `${partners.length} linked clips`;
  return [
    el(
      'div',
      {
        class: 'studio-switch-line',
        attrs: { 'data-prop': 'link:fadesLinked', 'data-focus-key': 'link:fadesLinked' },
      },
      [
        createSwitch({
          label: `Link fades with ${name}`,
          name: 'link-fades',
          checked: link.fadesLinked,
          onChange: (linked) =>
            state.edit({ op: 'setLinkFades', link: link.id, linked, from: clipId }),
        }),
      ],
    ),
  ];
}

/**
 * The rows of the fades of a picture clip: its Picture (or Fade) section, and, for a play, the Sound section
 * of its game sound (which is linked to it) with the switch that ties the two together.
 */
export function pictureFadeRows(
  ctx: PanelContext,
  place: Extract<ClipPlace, { kind: 'video' }>,
): HTMLElement[] {
  const { clip } = place;
  const found = linkedClips(ctx, clip.id);
  const sounds = found?.partners.filter((partner) => partner.kind === 'audio') ?? [];
  // A play has a Sound section beside it: "Picture" tells them apart; any other clip is just faded.
  const heading = clip.kind === 'playfield' && sounds.length > 0 ? 'Picture' : 'Fade';
  const rows: HTMLElement[] = [section(heading), ...fadeFields(ctx, clip, 'clip')];
  if (found === null || sounds.length === 0) return rows;
  if (clip.kind === 'playfield') {
    const sound = sounds[0]!.clip;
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
