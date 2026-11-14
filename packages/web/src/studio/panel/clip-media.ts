/**
 * The panel's rows for the file a clip plays (a picture, a video or a sound): which file it is,
 * a red "Media offline" with Replace file… when the library lost it, Replace file… for a file
 * that is there, where in the file the clip starts (its in-point) and what the file shows at the
 * playhead. Replacing a file changes nothing else of the clips.
 */

import type { AudioClip, TimelineEdit, VideoClip } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { formRow, timeField } from '../../ui/options-form.ts';
import type { FileChooser } from '../../ui/options-form.ts';
import { formatClock, formatLength, formatTenths } from '../../ui/time-format.ts';
import type { ClipMedia } from '../media/media-status.ts';
import type { PanelContext } from './context.ts';
import { button, infoRow, note, problem, section } from './parts.ts';
import { sourceRange } from './source-range.ts';
import type { AssetType } from '@ord/core';

/** What replacing the file of a clip does: the kinds of file it takes, and the replacement. */
export interface Replacement {
  readonly types: readonly AssetType[];
  /** Makes the file `sha256` the clip's file (one step of the history). */
  apply(sha256: string): void;
}

/** Old and new file name of the replacement just made, shown in the clip's panel. */
let justReplaced: {
  clip: string;
  from: string;
  to: string;
  /** The layout and time line the note was first drawn for; null before it was drawn. */
  shownFor: readonly [unknown, unknown] | null;
} | null = null;

/** The rows that name the file and replace it. */
export function fileRows(
  ctx: PanelContext,
  clipId: string,
  media: ClipMedia,
  replacement: Replacement | null,
): HTMLElement[] {
  const files: FileChooser = ctx.files;
  const replace =
    replacement === null
      ? []
      : [
          button('Replace file…', 'replace-file', () => {
            void files.pick(replacement.types).then((sha256) => {
              if (sha256 === null) return;
              // The same file again (one that was gone, put back): the library has it now.
              if (sha256 === media.sha256) {
                ctx.refreshFiles();
                return;
              }
              justReplaced = {
                clip: clipId,
                from: media.name,
                to: files.name(sha256),
                shownFor: null,
              };
              replacement.apply(sha256);
            });
          }),
        ];
  const rows: HTMLElement[] = [];
  if (media.changed) {
    rows.push(
      problem(
        `Changed: ${media.name} is not the file that was linked. Use the changed file, or Relink, in the Media tab.`,
        ...replace,
      ),
    );
  } else if (media.offline) {
    rows.push(problem(`Media offline: ${media.name}`, ...replace));
  } else {
    rows.push(
      el('div', { class: 'studio-row studio-row--file' }, [
        el('span', { class: 'studio-row__label', text: 'File' }),
        el('div', { class: 'studio-file__name', text: media.name, attrs: { 'data-file': 'name' } }),
        ...replace,
      ]),
    );
  }
  // Said once: while the project is as the replacement left it (any other edit, or another clip's
  // panel, ends it), however often the panel is drawn again meanwhile.
  const now = [ctx.state.layout, ctx.state.timeline] as const;
  if (justReplaced?.clip === clipId) {
    justReplaced.shownFor ??= now;
    if (justReplaced.shownFor[0] === now[0] && justReplaced.shownFor[1] === now[1]) {
      rows.push(
        note(
          `Replaced ${justReplaced.from} with ${justReplaced.to}. Times, transform and links are kept.`,
        ),
      );
    } else {
      justReplaced = null;
    }
  } else {
    justReplaced = null;
  }
  return rows;
}

/**
 * The rows of where the clip is in its file: Source in (dragging it slips the content under the
 * clip: the clip stays, and so do the linked clips that cover the same time, which slip with it),
 * Source out and the clip's length against the file's, and the file's time at the playhead.
 * While Source in is dragged the monitor shows the frame of the file there (see `monitor-peek.ts`).
 */
export function inPointRows(
  ctx: PanelContext,
  clip: Readonly<VideoClip | AudioClip>,
  inPoint: number,
  media: ClipMedia | null,
  length: number | undefined,
): HTMLElement[] {
  const { state, frameMs, playhead } = ctx;
  const label = 'Source in of the clip';
  const edit = (ms: number): TimelineEdit => ({
    op: 'setClip',
    clip: clip.id,
    patch: { inPoint: ms },
    alone: false,
  });
  const { lasts, out } = sourceRange(clip, inPoint, state.timeline.clockRate);
  const loops =
    clip.kind === 'media'
      ? clip.loop
      : clip.kind === 'element' && ctx.elements.get(clip.elementId)?.options.loop === true;
  const rows: HTMLElement[] = [
    section('Source'),
    formRow(
      'Source in',
      timeField({
        value: inPoint,
        name: 'clip-in-point',
        scrub: {
          // A pixel is a frame; with Shift a second, with Ctrl a minute.
          perPixel: frameMs,
          stepWith: { shift: 1000, ctrl: 60_000 },
          min: 0,
          // The clip keeps to its file: its in-point goes up to where the clip still fits (a
          // looping clip's is its own).
          ...(length === undefined || loops ? {} : { max: Math.max(0, length - out + inPoint) }),
          decimals: 0,
          live: (ms) => state.previewEdit(edit(Math.round(ms))),
          end: () => {
            state.finish(label);
          },
          cancel: () => state.cancel(),
        },
        onCommit: (ms) => state.edit(edit(Math.round(ms))),
      }),
    ),
  ];
  if (length !== undefined) {
    rows.push(
      infoRow('Source out', formatClock(out)),
      infoRow('Length', `${formatClock(lasts)} of ${formatClock(length)}`),
    );
  }
  const end = clip.start + lasts;
  if (playhead >= clip.start && playhead < end) {
    const at = inPoint + (playhead - clip.start);
    rows.push(
      infoRow(
        'At playhead',
        media?.spentFrom != null && playhead - clip.start >= media.spentFrom
          ? `${formatTenths(at)} (past the end of the file)`
          : formatTenths(at),
      ),
    );
  }
  if (length !== undefined) {
    rows.push(
      note(
        'Changing Source in keeps the clip where it is, and the same length, and shows another part of the file. Dragging the clip’s edge on the timeline trims it.',
      ),
    );
  }
  if (media?.spentFrom != null) {
    rows.push(
      note(
        `The file plays out ${formatLength(media.spentFrom)} into the clip; the rest of the clip is hatched on the timeline.`,
      ),
    );
  }
  return rows;
}
