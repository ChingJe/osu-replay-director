/**
 * The output panel of the segments mode, beside the picture: the length of the video as it will
 * be exported (intro, kept parts, transitions, failure screen and outro) with a bar of its clips,
 * the list of segments and transitions in replay time and in video time, "Preview whole video"
 * at 1, 4 or 8×, the HUD across cuts, how the music follows the cuts, and "Clear all segments".
 */

import type { ProgramClip, ProgramTimeline, SceneKind } from '@ord/core';
import { el } from '../dom.ts';
import { formatLength, formatTenths, segmentLetter } from './segment-edit.ts';
import type { EditResult, SegmentEditorState } from './segment-edit.ts';
import { TRANSITION_INFO, transitionLabel } from './transition-labels.ts';

/** The speeds of the whole video's preview. */
export const PREVIEW_SPEEDS = [1, 4, 8] as const;
export type PreviewSpeed = (typeof PREVIEW_SPEEDS)[number];

export interface OutputPanelConfig {
  readonly state: SegmentEditorState;
  /** The time line of the video with the segments as they are, and of the whole play. */
  program(): { edited: ProgramTimeline; whole: ProgramTimeline };
  readonly previewSpeed: PreviewSpeed;
  preview(): void;
  setPreviewSpeed(speed: PreviewSpeed): void;
  /** An action changed the segments: show it, and tell the user `result`. */
  changed(result?: EditResult): void;
  /** A click on a segment's row: select it and move the playback to its start. */
  showSegment(index: number): void;
  /** A click on a transition's row: open its popover. */
  openTransition(index: number): void;
}

export const SCENE_NAMES: Readonly<Record<SceneKind, string>> = {
  playerCard: 'Player card',
  beatmapCard: 'Beatmap card',
  results: 'Results',
  failCard: 'Failure card',
};

/** The sum of the lengths of the clips `which` picks. */
function total(clips: readonly ProgramClip[], which: (clip: ProgramClip) => boolean): number {
  return clips.filter(which).reduce((sum, clip) => sum + clip.duration, 0);
}

export class OutputPanel {
  readonly element: HTMLElement;
  private readonly config: OutputPanelConfig;
  private readonly body: HTMLElement;
  private readonly head: HTMLElement;
  private speed: PreviewSpeed;
  private durationMs = 1;

  constructor(config: OutputPanelConfig) {
    this.config = config;
    this.speed = config.previewSpeed;
    this.head = el('div', { class: 'seg-bar__head' });
    this.head.hidden = true;
    this.body = el('div', { class: 'seg-panel__body' });
    this.element = el(
      'aside',
      { class: 'seg-panel', attrs: { 'aria-label': 'Output video', 'data-segments': 'panel' } },
      [this.body],
    );
  }

  /** Shows where the whole video's preview is (video ms), or hides it (null). */
  setProgress(videoMs: number | null): void {
    this.head.hidden = videoMs === null;
    if (videoMs !== null) {
      this.head.style.left = `${Math.min(100, (videoMs / this.durationMs) * 100)}%`;
    }
  }

  render(): void {
    const { state } = this.config;
    const { edited, whole } = this.config.program();
    const clips = edited.clips;
    this.durationMs = Math.max(1, edited.durationMs);
    const scenes = (kinds: readonly SceneKind[]): number =>
      total(clips, (clip) => clip.kind === 'scene' && kinds.includes(clip.scene));
    const parts = [
      `${formatLength(scenes(['playerCard', 'beatmapCard']))} intro`,
      `${formatLength(total(clips, (clip) => clip.kind === 'gameplay'))} kept`,
      `${formatLength(total(clips, (clip) => clip.kind === 'transition'))} transitions`,
    ];
    const failure = total(
      clips,
      (clip) => clip.kind === 'failEffect' || (clip.kind === 'scene' && clip.scene === 'failCard'),
    );
    if (failure > 0) parts.push(`${formatLength(failure)} failure`);
    parts.push(`${formatLength(scenes(['results']))} outro`);

    const content: (HTMLElement | null)[] = [
      el('h3', { class: 'seg-panel__title', text: 'Output video' }),
      el('div', { class: 'seg-total' }, [
        el('b', { text: formatTenths(edited.durationMs), attrs: { 'data-segments': 'total' } }),
        el('span', { text: `of ${formatTenths(whole.durationMs)} with the full replay` }),
      ]),
      el('div', { class: 'seg-equation', text: parts.join(' + ') }),
      this.bar(clips),
      state.segments.length === 0
        ? el('div', {
            class: 'seg-empty',
            text: 'No segments yet, so the whole replay is used. Drag on the timeline to keep only part of it, or press I / O at the playhead.',
          })
        : this.list(clips),
      this.previewRow(),
      el('p', {
        class: 'seg-note',
        text: 'A quick preview: crossfades, ghost frames, scenes and the HUD’s count are shown simplified. The video always plays at normal speed.',
      }),
      this.hudSection(),
      this.musicSection(),
      this.clearSection(),
    ];
    this.body.replaceChildren(...content.filter((part) => part !== null));
  }

  private bar(clips: readonly ProgramClip[]): HTMLElement {
    const blocks = clips.map((clip) => {
      const share = (clip.duration / this.durationMs) * 100;
      const block = el('div', { class: 'seg-bar__clip', attrs: { 'data-clip': clip.kind } });
      block.style.width = `${clip.kind === 'transition' && clip.duration === 0 ? 0 : Math.max(0.6, share)}%`;
      if (clip.kind === 'gameplay') {
        block.textContent =
          this.config.state.segments.length > 0 ? segmentLetter(clip.segment) : 'Replay';
      } else if (clip.kind === 'transition') {
        const info = TRANSITION_INFO[clip.transition];
        block.style.setProperty('--tc', info.colour);
        if (share > 2) block.textContent = info.mark;
      } else if (clip.kind === 'scene') {
        if (share > 8) block.textContent = SCENE_NAMES[clip.scene].split(' ')[0]!;
      }
      block.dataset.tip = `${this.clipName(clip)} · ${formatLength(clip.duration)}`;
      return block;
    });
    return el('div', { class: 'seg-bar', attrs: { 'data-segments': 'bar' } }, [
      ...blocks,
      this.head,
    ]);
  }

  private clipName(clip: ProgramClip): string {
    switch (clip.kind) {
      case 'scene':
        return SCENE_NAMES[clip.scene];
      case 'gameplay':
        return this.config.state.segments.length > 0
          ? `Segment ${segmentLetter(clip.segment)}`
          : 'Whole replay';
      case 'transition':
        return transitionLabel(clip.settings, { kind: clip.transition, duration: clip.duration });
      case 'failEffect':
        return 'Failure effect';
    }
  }

  private list(clips: readonly ProgramClip[]): HTMLElement {
    /** The segment of the last gameplay clip: the one a transition comes after. */
    let previous = 0;
    const rows = clips.map((clip) => {
      const video = `video ${formatTenths(clip.start)} → ${formatTenths(clip.start + clip.duration)}`;
      if (clip.kind === 'gameplay') {
        previous = clip.segment;
        const letter = segmentLetter(clip.segment);
        const remove = el('button', {
          class: 'icon-btn icon-btn--sm seg-row__delete',
          text: '✕',
          attrs: { type: 'button', 'aria-label': `Delete segment ${letter}` },
        });
        remove.addEventListener('click', (event) => {
          event.stopPropagation();
          this.config.changed(this.config.state.remove(clip.segment));
        });
        const row = el(
          'div',
          {
            class:
              this.config.state.selected === clip.segment
                ? 'seg-row seg-row--segment is-selected'
                : 'seg-row seg-row--segment',
            attrs: { 'data-segment-row': String(clip.segment) },
          },
          [
            el('span', { class: 'seg-row__mark', text: letter }),
            el('div', { class: 'seg-row__text' }, [
              el('b', { text: `${formatTenths(clip.from)} → ${formatTenths(clip.to)}` }),
              el('small', { text: video }),
            ]),
            el('span', { class: 'seg-row__length' }, [formatLength(clip.duration), remove]),
          ],
        );
        row.addEventListener('click', () => this.config.showSegment(clip.segment));
        return row;
      }
      if (clip.kind === 'transition') {
        const info = TRANSITION_INFO[clip.transition];
        const index = previous;
        const gap = clip.to - clip.from;
        const row = el(
          'button',
          {
            class: 'seg-row seg-row--transition',
            attrs: { type: 'button', 'data-transition-row': String(index) },
          },
          [
            el('span', { class: 'seg-row__mark', text: info.mark }),
            el('div', { class: 'seg-row__text' }, [
              el('b', {
                text: transitionLabel(clip.settings, {
                  kind: clip.transition,
                  duration: clip.duration,
                }),
              }),
              el('small', {
                text: `${gap > 50 ? `skips ${formatLength(gap)}` : 'split point'} · click to change`,
              }),
            ]),
            el('span', {
              class: 'seg-row__length',
              text: clip.duration > 0 ? `+${formatLength(clip.duration)}` : '0 s',
            }),
          ],
        );
        row.style.setProperty('--tc', info.colour);
        row.addEventListener('click', () => this.config.openTransition(index));
        return row;
      }
      return el('div', { class: 'seg-row' }, [
        el('span', { class: 'seg-row__mark', text: clip.kind === 'scene' ? '▣' : '✕' }),
        el('div', { class: 'seg-row__text' }, [
          el('b', { text: this.clipName(clip) }),
          el('small', { text: video }),
        ]),
        el('span', { class: 'seg-row__length', text: formatLength(clip.duration) }),
      ]);
    });
    return el('div', { class: 'seg-list', attrs: { 'data-segments': 'list' } }, rows);
  }

  private previewRow(): HTMLElement {
    const play = el('button', {
      class: 'btn btn--primary',
      text: '▶ Preview whole video',
      attrs: {
        type: 'button',
        'data-segments': 'preview-whole',
        'data-tip-shortcut': 'player.segmentPreview',
      },
    });
    play.addEventListener('click', () => this.config.preview());
    const speeds = PREVIEW_SPEEDS.map((speed) => {
      const button = el('button', {
        text: `${speed}×`,
        attrs: {
          type: 'button',
          role: 'radio',
          'aria-checked': String(speed === this.speed),
          'data-preview-speed': String(speed),
        },
      });
      button.addEventListener('click', () => {
        this.speed = speed;
        this.config.setPreviewSpeed(speed);
        for (const other of speeds) {
          other.setAttribute('aria-checked', String(other === button));
        }
      });
      return button;
    });
    return el('div', { class: 'seg-preview-row' }, [
      play,
      el(
        'div',
        { class: 'segmented', attrs: { role: 'radiogroup', 'aria-label': 'Preview speed' } },
        speeds,
      ),
    ]);
  }

  private hudSection(): HTMLElement {
    const { state } = this.config;
    const option = (value: 'continue' | 'hide', title: string, text: string): HTMLButtonElement => {
      const button = el(
        'button',
        {
          class: 'seg-choice',
          attrs: {
            type: 'button',
            role: 'radio',
            'aria-checked': String(state.hudContinuity === value),
            'data-hud': value,
          },
        },
        [el('i'), el('span', {}, [el('b', { text: title }), el('small', { text })])],
      );
      button.addEventListener('click', () => this.config.changed(state.setHudContinuity(value)));
      return button;
    };
    return el('section', { class: 'seg-section' }, [
      el('h3', { class: 'seg-panel__title', text: 'HUD across cuts' }),
      el('div', { attrs: { role: 'radiogroup', 'aria-label': 'HUD across cuts' } }, [
        option(
          'continue',
          'Continue values',
          'Score, combo and accuracy run to the next part’s real values with a quick count.',
        ),
        option(
          'hide',
          'Hide HUD during transitions',
          'The HUD disappears for the transition and fades back in with the next part.',
        ),
      ]),
    ]);
  }

  private musicSection(): HTMLElement {
    const { segments } = this.config.state;
    const rows = segments.map((segment, index) =>
      el('div', { class: 'seg-music' }, [
        el('span', { class: 'seg-row__mark', text: segmentLetter(index) }),
        el('span', {
          class: 'seg-music__bar',
          attrs: { 'data-tip': `${formatTenths(segment.start)} → ${formatTenths(segment.end)}` },
        }),
      ]),
    );
    return el('section', { class: 'seg-section' }, [
      el('h3', { class: 'seg-panel__title', text: 'Music' }),
      el('p', {
        class: 'seg-note',
        text: 'The song follows the kept parts, so it stays in sync with the gameplay. Each cut gets a short fade out and in; fades and crossfades blend the audio the same way. During a fast-forward the music is muted and a soft whoosh plays.',
      }),
      ...rows,
    ]);
  }

  private clearSection(): HTMLElement {
    const clear = el('button', {
      class: 'btn btn--sm',
      text: 'Clear all segments',
      attrs: { type: 'button', 'data-segments': 'clear' },
    });
    clear.disabled = this.config.state.segments.length === 0;
    clear.addEventListener('click', () => this.config.changed(this.config.state.clear()));
    return el('section', { class: 'seg-section' }, [clear]);
  }
}
