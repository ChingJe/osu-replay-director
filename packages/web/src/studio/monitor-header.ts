/**
 * The header over the studio's monitor: its title, the scene it shows, the fit, the range a loop
 * plays while Loop is on, the marks about the frame and the project (see `monitor-badges.ts`) and
 * the safe areas' button.
 */

import type { EditTimeline, FramePlan } from '@ord/core/edit';
import { el } from '../dom.ts';
import { monitorBadges } from './monitor-badges.ts';
import type { InOut } from './project.ts';
import { formatTenths } from './timeline/labels.ts';

/** What the marks are drawn from. */
export interface HeaderMarks {
  readonly looping: boolean;
  readonly inOut: InOut;
  /** The video's length, ms (where a loop with no Out ends). */
  readonly end: number;
  readonly timeline: Readonly<EditTimeline>;
  /** The frame plan of the playhead; null when none could be made. */
  readonly plan: FramePlan | null;
  /** Frames the preview did not draw in the last second because the computer was behind. */
  readonly dropped: number;
}

export class MonitorHeader {
  readonly element: HTMLElement;
  private readonly scene = el('b');
  private readonly loop: HTMLElement;
  private readonly dropped: HTMLElement;
  private readonly badges: HTMLElement;

  /** `toggleSafeAreas` flips the safe areas on the picture and says whether they are shown now. */
  constructor(toggleSafeAreas: () => boolean) {
    const safe = el('button', {
      class: 'btn btn--ghost btn--sm',
      text: 'Safe areas',
      attrs: {
        type: 'button',
        'aria-pressed': 'false',
        'data-studio': 'safe',
        'data-tip': 'Title and action safe areas',
      },
    });
    safe.addEventListener('click', () =>
      safe.setAttribute('aria-pressed', String(toggleSafeAreas())),
    );
    this.loop = el('span', {
      class: 'studio-readout studio-readout--loop',
      attrs: { 'data-studio': 'loop-range' },
    });
    this.loop.hidden = true;
    this.dropped = el('span', {
      class: 'studio-readout studio-readout--warn',
      attrs: {
        'data-studio': 'dropped',
        'data-tip':
          'The computer cannot draw the video as fast as it plays, so the preview skips frames to keep up with the sound. The export draws every frame.',
      },
    });
    this.dropped.hidden = true;
    this.badges = el('span', { class: 'studio-badges', attrs: { 'data-studio': 'badges' } });
    this.element = el('div', { class: 'studio-panel__head studio-monhead' }, [
      el('span', { class: 'studio-panel__title', text: 'Program' }),
      el('span', { class: 'studio-readout' }, [el('span', { text: 'Scene ' }), this.scene]),
      el('span', { class: 'studio-readout', text: 'Fit 1920×1080' }),
      this.loop,
      this.dropped,
      this.badges,
      safe,
    ]);
  }

  /** Names the scene the picture shows. */
  setScene(name: string): void {
    if (this.scene.textContent !== name) this.scene.textContent = name;
  }

  /** Draws the loop range and the marks for `marks`, touching the page only where they changed. */
  update(marks: HeaderMarks): void {
    const { inOut } = marks;
    const range = `Loop ${formatTenths(inOut.in ?? 0)} – ${formatTenths(inOut.out ?? marks.end)}`;
    this.loop.hidden = !marks.looping;
    if (this.loop.textContent !== range) this.loop.textContent = range;
    const dropped = marks.dropped > 0 ? `Skipping ${marks.dropped} frames/s` : '';
    this.dropped.hidden = dropped === '';
    if (this.dropped.textContent !== dropped) this.dropped.textContent = dropped;
    const badges = monitorBadges(marks.timeline, marks.plan);
    const shown = badges.map((badge) => `${badge.id}:${badge.text}`).join('|');
    if (this.badges.dataset.marks === shown) return;
    this.badges.dataset.marks = shown;
    this.badges.replaceChildren(
      ...badges.map((badge) =>
        el('span', {
          class: 'studio-badge',
          text: badge.text,
          attrs: { 'data-badge': badge.id, 'data-tip': badge.tip },
        }),
      ),
    );
  }
}
