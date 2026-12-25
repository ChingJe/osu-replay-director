/**
 * The property panel for a clip of the time line: whether it plays, where it lies, what is its
 * own (a card's length and style, a play's range, an element clip's style, options and file, a
 * sound's gain and fades), its link, its group, and, for a picture, its transform with the
 * keyframes and their curve. Every change is an edit of the time line, one step of the history. A
 * clip whose file is gone says so in its first row.
 */

import { BACKGROUND_LIMITS, clipEnd, clipPlaces } from '@ord/core/edit';
import type {
  ClipPlace,
  EditTimeline,
  ElementClip,
  StoryboardAudioClip,
  StoryboardFrameChoice,
  TimelineEdit,
  VideoClip,
} from '@ord/core/edit';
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
import { clipMedia } from '../media/media-status.ts';
import type { ClipMedia } from '../media/media-status.ts';
import { formRow, numberField } from '../../ui/options-form.ts';
import {
  clipFileTypes,
  replaceClipFile,
  replaceSoundFile,
  replacementTypes,
} from '../../assets/replace-file.ts';
import { cardClipKind, sceneRows } from './scene-inspector.ts';
import { clipHints } from './clip-hints.ts';
import { clipName } from '../timeline/labels.ts';
import { formatLength, formatTenths } from '../../ui/time-format.ts';
import { trackLabel } from '../timeline/model.ts';
import { soundRows } from './clip-audio.ts';
import { stemRows } from './stem-rows.ts';
import { pictureFadeRows } from './clip-fades.ts';
import { groupRow, linkRows } from './clip-links.ts';
import { fileRows, inPointRows } from './clip-media.ts';
import type { Replacement } from './clip-media.ts';
import type { EditOutcome } from '../../project/studio-state.ts';
import { refuseLockedClips } from '../../project/locked-track.ts';
import type { PanelContext } from './context.ts';
import { playfieldSourceRows, sourceRows } from './clip-replay.ts';
import { curveRows } from './curve-rows.ts';
import { styleRows } from './element-rows.ts';
import { clipRowRows } from './board-rows.ts';
import { elementSkinRows, gameSoundSkinRow, hitsoundsRow, skinRows } from './skin-rows.ts';
import { themeSectionOf } from './look-edits.ts';
import { clipPlayerRows } from './player-data.ts';
import { actions, button, head, note, withTip } from './parts.ts';
import { transformRows } from './transform-rows.ts';

/** What the panel's head calls a clip: a card clip says which card. */
function headKind(place: ClipPlace): string {
  if (place.kind === 'audio') return 'Audio clip';
  return place.clip.kind === 'scene' ? cardClipKind(place.clip.scene) : 'Video clip';
}

/** The place of a clip on its track: the track's name, or its number (V3). */
function trackName(place: ClipPlace): string {
  return place.track.name === '' ? trackLabel(place.kind, place.trackIndex) : place.track.name;
}

/** The status of the file `clip` plays, as the library has it now; null for a clip with none. */
function mediaOf(ctx: PanelContext, clip: ClipPlace['clip']): ClipMedia | null {
  return clipMedia(
    clip,
    {
      has: hasAsset,
      changed: (sha256) => linkStatus(sha256)?.state === 'changed',
      name: assetName,
      lengths: mediaLengths(),
    },
    ctx.state.timeline.clockRate,
  );
}

/**
 * The rows that name the file a clip plays and replace it (a missing file is a red row): they
 * come first in the panel. Empty for a clip with no file.
 */
function fileSection(ctx: PanelContext, place: ClipPlace, media: ClipMedia | null): HTMLElement[] {
  if (media === null) return [];
  const { state } = ctx;
  const clip = place.clip;
  const replaced = (timeline: EditTimeline | null): EditOutcome | null => {
    if (timeline === null) return null;
    const refused = refuseLockedClips(state.timeline, timeline, 'A track of these clips is locked');
    if (refused !== null) return { ok: false, reason: refused };
    return state.commit({ timeline }, 'Replace file of the clip');
  };
  let replacement: Replacement | null = null;
  if (clip.kind === 'element') {
    const types = clipFileTypes(clip);
    if (types !== null) {
      replacement = {
        types,
        // This clip, and the sounds linked to it that play the same file.
        apply: (sha256) => {
          const info = knownAssets().get(sha256);
          if (info === undefined) return null;
          const next = replaceClipFile(state.timeline, clip.id, {
            sha256,
            type: info.type,
            name: info.name,
          });
          return replaced(next);
        },
      };
    }
  } else if (clip.kind === 'media') {
    const asset = clip.source.asset;
    replacement = {
      types: replacementTypes(assetType(media.sha256) ?? asset.type),
      apply: (sha256) => {
        const info = knownAssets().get(sha256);
        if (info === undefined) return null;
        const next = replaceSoundFile(state.timeline, clip.id, {
          sha256,
          type: info.type,
          name: info.name,
        });
        return replaced(next);
      },
    };
  }
  return fileRows(ctx, clip.id, media, replacement);
}

/** The rows of an element clip: what it shows of the replay, its own look, where it is in its file. */
function elementRows(
  ctx: PanelContext,
  place: Extract<ClipPlace, { kind: 'video' }>,
  media: ClipMedia | null,
): HTMLElement[] {
  const clip: ElementClip | VideoClip = place.clip;
  if (clip.kind !== 'element') return [];
  const rows: HTMLElement[] = [
    ...sourceRows(ctx, [clip]),
    ...styleRows(ctx, [clip], clipFileTypes(clip) !== null),
    ...clipRowRows(ctx, [clip]),
    ...clipPlayerRows(ctx, [clip]),
  ];
  if (media !== null) {
    rows.push(
      ...inPointRows(ctx, clip, clip.media.inPoint, media, mediaLengths().get(media.sha256)),
    );
  }
  return rows;
}

/** The background clip's own numbers, each dragged live and set as one step. */
function backgroundRows(
  ctx: PanelContext,
  clip: Extract<VideoClip, { kind: 'background' }>,
): HTMLElement[] {
  const { state } = ctx;
  const patch = (field: 'dim' | 'blur' | 'follow', value: number): TimelineEdit => ({
    op: 'setClip',
    clip: clip.id,
    patch: { [field]: value },
    alone: false,
  });
  const dim = BACKGROUND_LIMITS.dim;
  const blur = BACKGROUND_LIMITS.blur;
  const follow = BACKGROUND_LIMITS.follow;
  return [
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
      'dim',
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
      'blur',
    ),
    withTip(
      formRow(
        'Follow cursor',
        numberField({
          value: (clip.follow ?? 0) * 100,
          name: 'background-follow',
          unit: '%',
          step: 1,
          scrub: {
            perPixel: 0.1,
            min: follow.min * 100,
            max: follow.max * 100,
            decimals: 0,
            live: (percent) => state.previewEdit(patch('follow', percent / 100)),
            end: () => {
              state.finish('Make the background follow the cursor');
            },
            cancel: () => state.cancel(),
          },
          onCommit: (percent) => state.edit(patch('follow', percent / 100)),
        }),
        'follow',
      ),
      'The picture is enlarged a little and drifts to the side the cursor is on.',
    ),
  ];
}

/** The dimming of a storyboard clip, the part of the plane it shows and the flashing lights line. */
function storyboardRows(
  ctx: PanelContext,
  clip: Extract<VideoClip, { kind: 'storyboard' }>,
): HTMLElement[] {
  const { state } = ctx;
  const patch = (value: { dim: number } | { frame: StoryboardFrameChoice }): TimelineEdit => ({
    op: 'setClip',
    clip: clip.id,
    patch: value,
    alone: false,
  });
  const dim = BACKGROUND_LIMITS.dim;
  const rows = [
    formRow(
      'Dim',
      numberField({
        value: clip.dim * 100,
        name: 'storyboard-dim',
        unit: '%',
        step: 1,
        scrub: {
          perPixel: 0.5,
          min: dim.min * 100,
          max: dim.max * 100,
          decimals: 0,
          live: (percent) => state.previewEdit(patch({ dim: percent / 100 })),
          end: () => {
            state.finish('Dim the storyboard');
          },
          cancel: () => state.cancel(),
        },
        onCommit: (percent) => state.edit(patch({ dim: percent / 100 })),
      }),
      'dim',
    ),
    formRow(
      'Frame',
      new Select<StoryboardFrameChoice>({
        label: 'Storyboard frame',
        name: 'storyboard-frame',
        small: true,
        options: [
          { value: 'beatmap', label: 'Beatmap' },
          { value: '4:3', label: '4:3' },
          { value: '16:9', label: '16:9' },
        ],
        value: clip.frame,
        onChange: (frame) => state.edit(patch({ frame })),
      }).element,
      'storyboardFrame',
    ),
  ];
  if (ctx.facts.storyboardFlashes === true) {
    const line = note('This storyboard has flashing lights.');
    line.setAttribute('data-storyboard-flashes', '');
    rows.push(line);
  }
  return rows;
}

/** The length field of a failure effect, a background or a storyboard clip, its sounds' too (a card's length is dragged, see `sceneRows`). */
function lengthRow(
  ctx: PanelContext,
  clip: Extract<VideoClip, { kind: 'fail' | 'background' | 'storyboard' }> | StoryboardAudioClip,
): HTMLElement {
  const { state } = ctx;
  const trim = (seconds: number): TimelineEdit => ({
    op: 'trim',
    clips: [clip.id],
    edge: 'end',
    to: clip.start + Math.round(seconds * 1000),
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
    'length',
  );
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
  if (clip.kind === 'fail' || clip.kind === 'background' || clip.kind === 'storyboard') {
    rows.push(lengthRow(ctx, clip));
  }
  if (clip.kind === 'storyboard') {
    rows.push(...storyboardRows(ctx, clip));
    // Only a storyboard that asks for the skin's pictures has clips that keep a skin.
    if (clip.skinId !== undefined) rows.push(...elementSkinRows(state, [clip]));
  }
  if (clip.kind === 'background') rows.push(...backgroundRows(ctx, clip));
  if (clip.kind === 'scene') rows.push(...sceneRows(ctx, clip));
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
        'failStyle',
      ),
      themeSectionOf(state, [clip], ctx.styleFolds),
    );
  }
  if (clip.kind === 'playfield') {
    rows.push(...playfieldSourceRows(ctx, place), ...skinRows(ctx, [clip]));
  }
  if (clip.kind === 'fail') rows.push(...skinRows(ctx, [clip]));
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
  if (clip.kind === 'gameplayAudio') {
    rows.push(...stemRows(ctx, [clip]), hitsoundsRow(ctx, [clip]), gameSoundSkinRow(ctx, [clip]));
  }
  if (clip.kind === 'storyboardAudio')
    rows.push(lengthRow(ctx, clip), gameSoundSkinRow(ctx, [clip]));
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
  return rows;
}

/** The panel's rows for the clip `clipId`; empty when the project has no such clip. */
export function clipPanel(ctx: PanelContext, clipId: string): HTMLElement[] {
  const { state } = ctx;
  const timeline = state.timeline;
  const place = clipPlaces(timeline).get(clipId);
  if (place === undefined) return [];
  const { clip } = place;
  const name = clipName(clip);
  const length = clipEnd(clip, timeline.clockRate) - clip.start;
  const media = mediaOf(ctx, clip);
  const rows: HTMLElement[] = [
    head(headKind(place), name),
    ...clipHints(ctx, [clip]),
    ...fileSection(ctx, place, media),
    formRow(
      'Enable',
      createSwitch({
        label: 'Enable',
        name: 'clip-enabled',
        checked: !clip.disabled,
        onChange: (enabled) =>
          state.edit({ op: 'setEnabled', clips: [clipId], enabled, alone: false }),
      }),
      'enabled',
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
    rows.push(...transformRows(ctx, place.clip as VideoClip, name), ...curveRows(ctx));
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
