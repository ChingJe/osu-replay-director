/**
 * The property panel for a clip of the time line: whether it plays, where it lies, what is its
 * own (a card's length and style, a play's range, an element's style,
 * options and file, a sound's gain and fades), its link, its group, its place in the drawing
 * order, and, for a picture, its transform with the keyframes and their curve. Every change is an
 * edit of the time line (or, for an element's look and file, of the layout), one step of the
 * history. A clip whose file is gone says so in its first row.
 */

import { BUILTIN_STYLES } from '@ord/core';
import type { OptionSpec, PlacedElement } from '@ord/core';
import { BACKGROUND_LIMITS, clipEnd, clipPlaces } from '@ord/core/edit';
import type { ClipPlace, TimelineEdit, VideoClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import {
  assetName,
  assetType,
  hasAsset,
  knownAssets,
  linkStatus,
  mediaLengths,
} from '../../assets/asset-catalogue.ts';
import { Select } from '../../ui/select.ts';
import { createSwitch } from '../../ui/switch.ts';
import { elementName, setOption } from '../../project/layout-edit.ts';
import { clipMedia } from '../media/media-status.ts';
import type { ClipMedia } from '../media/media-status.ts';
import { formRow, numberField } from '../../ui/options-form.ts';
import { replaceSoundFile, replacementTypes } from '../../assets/replace-file.ts';
import { sceneLookParts } from '../scene-inspector.ts';
import { clipName } from '../timeline/labels.ts';
import { formatLength, formatTenths } from '../../ui/time-format.ts';
import { trackLabel } from '../timeline/model.ts';
import { mixRows, soundRows } from './clip-audio.ts';
import { crossfadeRows } from './clip-crossfade.ts';
import { pictureFadeRows } from './clip-fades.ts';
import { drawOrderRows, groupRow, linkRows } from './clip-links.ts';
import { fileRows, inPointRows } from './clip-media.ts';
import type { Replacement } from './clip-media.ts';
import type { PanelContext } from './context.ts';
import { curveRows } from './curve-rows.ts';
import { editLayout, styleRows } from './element-rows.ts';
import { actions, button, head, note, section } from './parts.ts';
import { clipPropertyRows } from './property-row.ts';

/** The place of a clip on its track: the track's name, or its number (V3). */
function trackName(place: ClipPlace): string {
  return place.track.name === '' ? trackLabel(place.kind, place.trackIndex) : place.track.name;
}

/** The status of the file `clip` plays, as the library has it now; null for a clip with none. */
function mediaOf(ctx: PanelContext, clip: ClipPlace['clip']): ClipMedia | null {
  return clipMedia(
    clip,
    ctx.elements,
    {
      has: hasAsset,
      changed: (sha256) => linkStatus(sha256)?.state === 'changed',
      name: assetName,
      lengths: mediaLengths(),
    },
    ctx.state.timeline.clockRate,
  );
}

/** The option of `element`'s style that chooses its file; undefined for an element without one. */
function fileOption(element: PlacedElement): Extract<OptionSpec, { kind: 'asset' }> | undefined {
  const spec = BUILTIN_STYLES.get(element.styleId)?.options.find(
    (option) => option.kind === 'asset',
  );
  return spec?.kind === 'asset' ? spec : undefined;
}

/**
 * The rows that name the file a clip plays and replace it (a missing file is a red row): they
 * come first in the panel. Empty for a clip with no file.
 */
function fileSection(ctx: PanelContext, place: ClipPlace, media: ClipMedia | null): HTMLElement[] {
  if (media === null) return [];
  const { state } = ctx;
  const clip = place.clip;
  let replacement: Replacement | null = null;
  if (clip.kind === 'element') {
    const element = ctx.elements.get(clip.elementId);
    const option = element === undefined ? undefined : fileOption(element);
    if (element !== undefined && option !== undefined) {
      replacement = {
        types: option.types,
        apply: (sha256) =>
          editLayout(state, `Replace file of ${elementName(element)}`, (layout) =>
            setOption(layout, element.id, option.key, sha256),
          ),
      };
    }
  } else if (clip.kind === 'media' && clip.source.kind === 'asset') {
    const asset = clip.source.asset;
    replacement = {
      types: replacementTypes(assetType(media.sha256) ?? asset.type),
      apply: (sha256) => {
        const info = knownAssets().get(sha256);
        if (info === undefined) return;
        const next = replaceSoundFile(state.timeline, clip.id, {
          sha256,
          type: info.type,
          name: info.name,
        });
        if (next !== null) state.commit({ timeline: next }, 'Replace file of the clip', false);
      },
    };
  }
  return fileRows(ctx, clip.id, media, replacement);
}

/** A note on the plays drawn while `clip` is, and what that costs; null when it is alone. */
function overlapNote(
  ctx: PanelContext,
  clip: Extract<VideoClip, { kind: 'playfield' }>,
): string | null {
  const { timeline } = ctx.state;
  const end = clipEnd(clip, timeline.clockRate);
  let others = 0;
  for (const track of timeline.video) {
    if (track.disabled) continue;
    for (const other of track.clips) {
      if (other.kind !== 'playfield' || other.id === clip.id || other.disabled) continue;
      if (other.start < end - 1e-6 && clipEnd(other, timeline.clockRate) > clip.start + 1e-6) {
        others++;
      }
    }
  }
  return others === 0
    ? null
    : `${others} other ${others === 1 ? 'play is' : 'plays are'} drawn while this one is. Every play on screen is a playback of its own, drawn every frame (at most 4 at once).`;
}

/** The "Follows" row of an element clip: the video track whose picture it belongs to. */
function followsRow(ctx: PanelContext, place: Extract<ClipPlace, { kind: 'video' }>): HTMLElement {
  const { state } = ctx;
  const clip = place.clip;
  // A track of backgrounds has no picture of a play or a card for an element to follow.
  const tracks = state.timeline.video.filter(
    (track) =>
      track.id !== place.track.id &&
      !(track.clips.length > 0 && track.clips.every((entry) => entry.kind === 'background')),
  );
  return formRow(
    'Follows',
    new Select<string>({
      label: 'The track this clip follows',
      name: 'clip-follows',
      small: true,
      options: [
        { value: '', label: 'Nothing (independent)' },
        ...tracks.map((track) => ({
          value: track.id,
          label: `${trackLabel('video', state.timeline.video.indexOf(track))} ${track.name}`.trim(),
        })),
      ],
      value: clip.kind === 'element' ? (clip.follows ?? '') : '',
      onChange: (value) =>
        state.edit({
          op: 'setClip',
          clip: clip.id,
          patch: { follows: value === '' ? null : value },
          alone: false,
        }),
    }).element,
  );
}

/** The rows of an element clip: the track it follows, the element's look, where it is in its file. */
function elementRows(
  ctx: PanelContext,
  place: Extract<ClipPlace, { kind: 'video' }>,
  media: ClipMedia | null,
): HTMLElement[] {
  const { state } = ctx;
  const clip = place.clip;
  if (clip.kind !== 'element') return [];
  const element = ctx.elements.get(clip.elementId);
  if (element === undefined) return [];
  const rows: HTMLElement[] = [
    followsRow(ctx, place),
    ...styleRows(state, element, ctx.files, fileOption(element) !== undefined),
  ];
  if (media !== null) {
    rows.push(
      ...inPointRows(ctx, clip, clip.media.inPoint, media, mediaLengths().get(media.sha256)),
    );
  }
  rows.push(
    el('div', { class: 'studio-note studio-note--row' }, [
      el('span', { text: 'Its place and the scenes it shows in belong to the element.' }),
      button('Select the element', 'select-element', () => state.selectElement(element.id)),
    ]),
  );
  return rows;
}

/** The dimming and blur of a background clip: a number each, dragged live and set as one step. */
function backgroundRows(
  ctx: PanelContext,
  clip: Extract<VideoClip, { kind: 'background' }>,
): HTMLElement[] {
  const { state } = ctx;
  const patch = (field: 'dim' | 'blur', value: number): TimelineEdit => ({
    op: 'setClip',
    clip: clip.id,
    patch: { [field]: value },
    alone: false,
  });
  const dim = BACKGROUND_LIMITS.dim;
  const blur = BACKGROUND_LIMITS.blur;
  return [
    note("The beatmap's picture under the scene. A card or the gameplay draws none of its own."),
    formRow(
      'Dim',
      numberField({
        value: clip.dim * 100,
        name: 'background-dim',
        unit: '%',
        step: 1,
        scrub: {
          perPixel: 0.5,
          min: dim.min * 100,
          max: dim.max * 100,
          decimals: 0,
          live: (percent) => state.previewEdit(patch('dim', percent / 100)),
          end: () => {
            state.finish('Dim the background');
          },
          cancel: () => state.cancel(),
        },
        onCommit: (percent) => state.edit(patch('dim', percent / 100)),
      }),
    ),
    formRow(
      'Blur',
      numberField({
        value: clip.blur,
        name: 'background-blur',
        unit: 'px',
        step: 1,
        scrub: {
          perPixel: 0.25,
          min: blur.min,
          max: blur.max,
          decimals: 0,
          live: (pixels) => state.previewEdit(patch('blur', pixels)),
          end: () => {
            state.finish('Blur the background');
          },
          cancel: () => state.cancel(),
        },
        onCommit: (pixels) => state.edit(patch('blur', pixels)),
      }),
    ),
  ];
}

/** The length field of a card, a failure effect or a background clip. */
function lengthRow(
  ctx: PanelContext,
  clip: Extract<VideoClip, { kind: 'scene' | 'fail' | 'background' }>,
): HTMLElement {
  const { state } = ctx;
  const trim = (seconds: number): TimelineEdit => ({
    op: 'trim',
    clips: [clip.id],
    edge: 'end',
    to: clip.start + Math.round(seconds * 1000),
    push: true,
    alone: false,
  });
  return formRow(
    'Length',
    numberField({
      value: clip.duration / 1000,
      name: 'clip-length',
      unit: 's',
      step: 0.1,
      scrub: {
        perPixel: ctx.frameMs / 1000,
        min: 0.1,
        decimals: 3,
        live: (seconds) => state.previewEdit(trim(seconds)),
        end: () => {
          state.finish('Change the length of the clip');
        },
        cancel: () => state.cancel(),
      },
      onCommit: (seconds) => state.edit(trim(seconds)),
    }),
  );
}

/** The play's own rows: its range of the beatmap, its in-point, what it costs. */
function gameplayRows(
  ctx: PanelContext,
  clip: Extract<VideoClip, { kind: 'playfield' }>,
): HTMLElement[] {
  const { state } = ctx;
  const overlap = overlapNote(ctx, clip);
  const slip = (seconds: number): TimelineEdit => ({
    op: 'setClip',
    clip: clip.id,
    patch: { inPoint: Math.round(seconds * 1000) },
    alone: false,
  });
  return [
    note(
      `Plays ${formatTenths(clip.inPoint)} – ${formatTenths(clip.outPoint)} of the beatmap. Drag its edges to trim it; the razor or Ctrl+K splits it.`,
    ),
    formRow(
      'In-point',
      numberField({
        value: clip.inPoint / 1000,
        name: 'clip-in-point',
        unit: 's',
        step: 0.1,
        scrub: {
          perPixel: ctx.frameMs / 1000,
          min: ctx.facts.play.start / 1000,
          decimals: 3,
          live: (seconds) => state.previewEdit(slip(seconds)),
          end: () => {
            state.finish('In-point of the clip');
          },
          cancel: () => state.cancel(),
        },
        onCommit: (seconds) => state.edit(slip(seconds)),
      }),
    ),
    ...(overlap === null ? [] : [note(overlap)]),
  ];
}

/** The rows of a video clip that depend on its kind. */
function videoRows(
  ctx: PanelContext,
  place: Extract<ClipPlace, { kind: 'video' }>,
  media: ClipMedia | null,
): HTMLElement[] {
  const { state } = ctx;
  const clip = place.clip;
  const rows: HTMLElement[] = [];
  if (clip.kind === 'scene' || clip.kind === 'fail' || clip.kind === 'background') {
    rows.push(lengthRow(ctx, clip));
  }
  if (clip.kind === 'background') rows.push(...backgroundRows(ctx, clip));
  if (clip.kind === 'scene') {
    rows.push(...sceneLookParts(state, clip.scene));
  }
  if (clip.kind === 'fail') {
    rows.push(
      formRow(
        'Style',
        new Select<'classic' | 'freeze'>({
          label: 'Failure effect',
          name: 'clip-fail-style',
          small: true,
          options: [
            { value: 'classic', label: 'Classic' },
            { value: 'freeze', label: 'Freeze' },
          ],
          value: clip.style,
          onChange: (style) =>
            state.edit({ op: 'setClip', clip: clip.id, patch: { style }, alone: false }),
        }).element,
      ),
    );
  }
  if (clip.kind === 'playfield') rows.push(...gameplayRows(ctx, clip));
  rows.push(...elementRows(ctx, place, media));
  return rows;
}

/** The rows of a sound clip that depend on its kind, and how it is mixed. */
function audioRows(
  ctx: PanelContext,
  place: Extract<ClipPlace, { kind: 'audio' }>,
  media: ClipMedia | null,
): HTMLElement[] {
  const clip = place.clip;
  const rows: HTMLElement[] = [...soundRows(ctx, clip)];
  if (clip.kind === 'media') {
    rows.push(
      ...inPointRows(
        ctx,
        clip,
        clip.inPoint,
        media,
        media === null ? undefined : mediaLengths().get(media.sha256),
      ),
    );
  } else if (clip.kind === 'song') {
    rows.push(...inPointRows(ctx, clip, clip.inPoint, null, undefined));
  }
  rows.push(...mixRows(ctx, place));
  return rows;
}

/** A note that the group's own adjustments apply on top of the clip's transform. */
function groupNote(ctx: PanelContext, place: Extract<ClipPlace, { kind: 'video' }>): HTMLElement[] {
  const group = ctx.state.timeline.groups.find((entry) => entry.id === place.track.group);
  if (group?.kind !== 'video') return [];
  const { adjust } = group;
  const keyed = [adjust.opacity, adjust.position, adjust.scale, adjust.rotation].some(
    (animated) => animated.keys.length > 0,
  );
  const plain =
    !keyed &&
    adjust.opacity.value === 1 &&
    adjust.scale.value === 1 &&
    adjust.rotation.value === 0 &&
    adjust.position.value[0] === 0 &&
    adjust.position.value[1] === 0;
  return plain ? [] : [note(`In group ${group.name}: the group's transform also applies.`)];
}

/** The panel's rows for the clip `clipId`; empty when the project has no such clip. */
export function clipPanel(ctx: PanelContext, clipId: string): HTMLElement[] {
  const { state } = ctx;
  const timeline = state.timeline;
  const place = clipPlaces(timeline).get(clipId);
  if (place === undefined) return [];
  const { clip } = place;
  const name = clipName(clip, ctx.elements);
  const length = clipEnd(clip, timeline.clockRate) - clip.start;
  const media = mediaOf(ctx, clip);
  const rows: HTMLElement[] = [
    head(place.kind === 'video' ? 'Video clip' : 'Audio clip', name),
    ...fileSection(ctx, place, media),
    formRow(
      'Plays',
      createSwitch({
        label: 'Plays in the video',
        name: 'clip-enabled',
        checked: !clip.disabled,
        onChange: (enabled) =>
          state.edit({ op: 'setEnabled', clips: [clipId], enabled, alone: false }),
      }),
    ),
    note(
      `${formatTenths(clip.start)} – ${formatTenths(clip.start + length)} · ${formatLength(length)} · on ${trackName(place)}`,
    ),
    ...groupRow(ctx, clipId),
  ];
  if (place.kind === 'video')
    rows.push(...videoRows(ctx, place, media), ...pictureFadeRows(ctx, place));
  else rows.push(...audioRows(ctx, place, media));
  rows.push(...linkRows(ctx, clipId));
  if (place.kind === 'video') {
    rows.push(
      ...drawOrderRows(ctx, clipId),
      section('Transform'),
      ...groupNote(ctx, place),
      ...clipPropertyRows(ctx, clipId, name),
      ...crossfadeRows(ctx, clipId),
      ...curveRows(ctx),
    );
  }
  rows.push(
    actions(
      button('Delete clip', 'delete-clip', () => {
        if (state.edit({ op: 'delete', clips: [clipId], alone: false }).ok) state.selectClip(null);
      }),
    ),
  );
  return rows;
}
