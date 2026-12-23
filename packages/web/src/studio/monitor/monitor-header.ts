/**
 * The header over the studio's monitor: its title, the scene it shows, the fit, the range a loop
 * plays while Loop is on, the marks about the website's data (`website-mark.ts`), the frame and
 * the project (`monitor-badges.ts`) and the safe areas' control.
 */

import type { FrameShape } from '@ord/core';
import type { CoveredArea, FramePlan } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { PLATFORM_AREAS } from '../../geometry/platform-areas.ts';
import type { PlatformAreas } from '../../geometry/platform-areas.ts';
import { shortcutLabel } from '../../keys/shortcuts.ts';
import { icon } from '../../ui/icons.ts';
import { Select } from '../../ui/select.ts';
import { CustomAreasFields } from './custom-areas.ts';
import type { CustomAreasHost } from './custom-areas.ts';
import { monitorBadges } from './monitor-badges.ts';
import type { MonitorZoom } from './monitor-zoom.ts';
import { MoveToEdgesButton } from './move-to-edges.ts';
import { WebsiteMark } from './website-mark.ts';
import type { WebsiteMarkHost } from './website-mark.ts';
import type { WebsiteBadge } from '../../project/website-hint.ts';
import { ZOOM_STEPS, exceedsQuickPicture, zoomLabel } from './monitor-zoom-model.ts';
import { PREVIEW_SHORT_SIDE } from '../preview/preview-size.ts';
import type { InOut } from '../../project/project.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { formatTenths } from '../../ui/time-format.ts';

/** What the marks are drawn from. */
export interface HeaderMarks {
  readonly looping: boolean;
  readonly inOut: InOut;
  /** The video's length, ms (where a loop with no Out ends). */
  readonly end: number;
  /** The frame plan of the playhead; null when none could be made. */
  readonly plan: FramePlan | null;
  /** Frames the preview did not draw in the last second because the computer was behind. */
  readonly dropped: number;
  /** How far the exact frame being drawn is, 0–1; null when none is. */
  readonly exactProgress: number | null;
  /** While play waits for the loudness gain: how far the measure is (null: unknown); null when it does not wait. */
  readonly loudnessWait: { readonly progress: number | null } | null;
  /** Whether any audio track is soloed. */
  readonly solo: boolean;
  readonly shape: FrameShape;
  /** What the video lacks of the website; null when there is nothing to say. */
  readonly website: WebsiteBadge | null;
}

/** The readout of play waiting for the loudness gain ("Measuring loudness… 43 %"); empty when it does not wait. */
export function loudnessWaitText(wait: { readonly progress: number | null } | null): string {
  if (wait === null) return '';
  const progress =
    wait.progress === null ? '' : ` ${Math.min(99, Math.floor(wait.progress * 100))} %`;
  return `Measuring loudness…${progress}`;
}

/** The readout of an exact frame being drawn ("Exact frame… 43 %"); empty when none is. */
export function exactText(progress: number | null): string {
  if (progress === null) return '';
  // Never 100 % while it is still going: the last frames are the drawing itself.
  return `Exact frame… ${Math.min(99, Math.floor(progress * 100))} %`;
}

/** What the header gives up when it is too narrow, in order. */
const FIT_STEPS = [
  'studio-monhead--icons',
  'studio-monhead--mark',
  'studio-monhead--bare',
  'studio-monhead--short',
] as const;

export interface PlatformAreasHost extends CustomAreasHost {
  get(): PlatformAreas;
  /** What they cover; null while they are off. */
  covered(): CoveredArea | null;
  set(platforms: PlatformAreas): void;
}

export interface MonitorHeaderHost {
  readonly zoom: MonitorZoom;
  toggleSafeAreas(): boolean;
  readonly platformAreas: PlatformAreasHost;
  readonly state: StudioState;
  readonly website: WebsiteMarkHost;
  saveFrame(): void;
}

export class MonitorHeader {
  readonly element: HTMLElement;
  private readonly scene = el('b');
  private readonly loop: HTMLElement;
  private readonly dropped: HTMLElement;
  private readonly exact: HTMLElement;
  private readonly loudness: HTMLElement;
  private readonly badges: HTMLElement;
  private readonly website: WebsiteMark;
  private readonly saveButton: HTMLButtonElement;
  private frameReady = false;
  private saving = false;
  private saveMark: Element = icon('camera', 'sm');
  /** The controls of the safe areas of each shape of video, last in the header. */
  private readonly safeControls: Readonly<Record<FrameShape, readonly HTMLElement[]>>;
  private shape: FrameShape = 'horizontal';
  private readonly moveToEdges: MoveToEdgesButton;
  private readonly zoomMenu: Select<string>;
  private readonly sharp: HTMLElement;
  private readonly zoom: MonitorZoom;
  /** What the menu shows now (to touch the page only when it changes). */
  private zoomShown = '';
  private playing = false;
  /** What the readouts and badges show now (to measure the header only when it changes). */
  private marksShown = '';

  constructor(host: MonitorHeaderHost) {
    const { toggleSafeAreas, platformAreas, zoom, state, saveFrame } = host;
    this.zoom = zoom;
    this.website = new WebsiteMark(host.website, () =>
      this.zoomMenu.element.querySelector('button'),
    );
    this.saveButton = el(
      'button',
      {
        class: 'btn btn--ghost btn--sm studio-save-frame',
        attrs: {
          type: 'button',
          'aria-label': 'Save frame',
          'data-studio': 'save-frame',
          'data-tip': 'Save frame: this frame as a picture, into Media',
          'data-tip-shortcut': 'studio.saveFrame',
        },
      },
      [this.saveMark, el('span', { text: 'Save frame' })],
    );
    this.saveButton.disabled = true;
    this.saveButton.addEventListener('click', saveFrame);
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
    this.moveToEdges = new MoveToEdgesButton({
      state,
      platforms: () => platformAreas.get(),
      covered: () => platformAreas.covered(),
    });
    const custom = new CustomAreasFields({
      custom: () => platformAreas.custom(),
      setCustom: (sides) => {
        platformAreas.setCustom(sides);
        this.moveToEdges.update();
      },
    });
    const platforms = new Select<PlatformAreas>({
      label: 'Safe areas',
      prefix: 'Safe areas',
      options: PLATFORM_AREAS,
      value: platformAreas.get(),
      small: true,
      tip: 'Shades what a phone cuts off, and what the platform’s text and buttons cover',
      name: 'platform-areas',
      panel: { value: 'custom', element: custom.element },
      onChange: (value) => {
        platformAreas.set(value);
        custom.show();
        this.moveToEdges.update();
        // The keys go to the studio again, as after a zoom.
        platforms.element.querySelector('button')?.blur();
        this.fit();
      },
    });
    this.safeControls = {
      horizontal: [safe],
      vertical: [platforms.element, this.moveToEdges.element],
    };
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
          'The computer cannot draw the video as fast as it plays, so the preview skips frames to keep up with the sound. The export draws every frame. A lower Preview frame rate (Settings › Performance) draws fewer frames.',
      },
    });
    this.dropped.hidden = true;
    this.exact = el('span', {
      class: 'studio-readout studio-readout--warn',
      attrs: {
        'data-studio': 'exact-progress',
        'data-tip':
          'A paused frame is drawn exactly as the export draws it, which for a long play means going through the video from where the play starts. The picture is the quick one until it is done.',
      },
    });
    this.exact.hidden = true;
    this.loudness = el('span', {
      class: 'studio-readout studio-readout--warn',
      attrs: {
        'data-studio': 'loudness-wait',
        'data-tip':
          'The sound starts once its loudness is known, so that it does not play loud and drop. Play goes on by itself; pause cancels it.',
      },
    });
    this.loudness.hidden = true;
    this.zoomMenu = new Select<string>({
      label: 'Zoom the picture',
      options: this.zoomOptions(),
      value: 'fit',
      small: true,
      name: 'monitor-zoom',
      onChange: (value) => {
        this.zoom.zoomTo(value === 'fit' ? null : Number(value));
        // The menu's button would take the next Space (to play, or to pan); the keys go to the studio.
        this.zoomMenu.element.querySelector('button')?.blur();
      },
    });
    // The key is written when the pointer arrives: it may have been rebound since.
    const tip = (): void => {
      this.zoomMenu.element.dataset.tip = `100% shows a pixel of the video on a pixel of the screen. Ctrl+wheel zooms at the pointer; Space+drag or the middle button pans; ${shortcutLabel('studio.monitorFit')} goes back to Fit.`;
    };
    tip();
    this.zoomMenu.element.addEventListener('pointerenter', tip);
    this.sharp = el('span', {
      class: 'studio-readout studio-readout--warn',
      text: 'Playing at lower resolution',
      attrs: {
        'data-studio': 'zoom-hint',
        'data-tip':
          'While the video plays, the picture is drawn at most 1080 lines tall and without motion blur. Paused, it is the exported picture, at the exported size.',
      },
    });
    this.sharp.hidden = true;
    zoom.subscribe(() => this.showZoom());
    this.badges = el('span', { class: 'studio-badges', attrs: { 'data-studio': 'badges' } });
    this.element = el('div', { class: 'studio-panel__head studio-monhead' }, [
      el('span', { class: 'studio-panel__title', text: 'Program' }),
      el('span', { class: 'studio-readout studio-readout--scene' }, [
        el('span', { text: 'Scene ' }),
        this.scene,
      ]),
      this.zoomMenu.element,
      this.website.element,
      this.sharp,
      this.loop,
      this.dropped,
      this.exact,
      this.loudness,
      this.badges,
      this.saveButton,
      safe,
    ]);
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => this.fit()).observe(this.element);
    }
  }

  /** Gives up as few of the header's words as its width asks for. */
  private fit(): void {
    const { classList } = this.element;
    const fits = (): boolean =>
      [this.element, ...this.badges.children].every(
        (node) => node.scrollWidth <= node.clientWidth + 1,
      );
    classList.remove(...FIT_STEPS);
    for (const step of FIT_STEPS) {
      if (fits()) break;
      classList.add(step);
    }
    this.website.tip(classList.contains('studio-monhead--mark'));
  }

  /** The menu's options: Fit with the zoom it comes to now, the steps, and the zoom the picture has when it is none of them. */
  private zoomOptions(): { value: string; label: string }[] {
    const fit = this.zoom.fitZoom;
    const options = [{ value: 'fit', label: `Fit ${zoomLabel(fit)}` }];
    const current = this.zoom.view.zoom;
    const steps = [...ZOOM_STEPS];
    if (current !== null && !steps.some((step) => Math.abs(step - current) < 1e-6)) {
      steps.push(current);
      steps.sort((a, b) => a - b);
    }
    for (const step of steps) options.push({ value: String(step), label: zoomLabel(step) });
    return options;
  }

  /** Says whether the preview plays: a picture zoomed past 100 % plays at a lower resolution than it stands at. */
  setPlaying(playing: boolean): void {
    this.playing = playing;
    const { video } = this.zoom.sizes();
    const hidden = !(playing && exceedsQuickPicture(this.zoom.zoom, video, PREVIEW_SHORT_SIDE));
    if (hidden === this.sharp.hidden) return;
    this.sharp.hidden = hidden;
    this.fit();
  }

  /** The menu shows the zoom the picture has now. */
  showZoom(): void {
    this.setPlaying(this.playing);
    const options = this.zoomOptions();
    const current = this.zoom.view.zoom;
    const value = current === null ? 'fit' : String(current);
    const shown = `${value}|${options.map((option) => option.label).join('|')}`;
    if (shown === this.zoomShown) return;
    this.zoomShown = shown;
    this.zoomMenu.setOptions(options);
    this.zoomMenu.setValue(value);
    this.fit();
  }

  setFrameReady(ready: boolean): void {
    this.frameReady = ready;
    this.saveButton.disabled = this.saving || !ready;
  }

  setSavingFrame(on: boolean): void {
    this.saving = on;
    this.setFrameReady(this.frameReady);
    const mark = on ? el('span', { class: 'spinner' }) : icon('camera', 'sm');
    this.saveMark.replaceWith(mark);
    this.saveMark = mark;
  }

  /** Names the scene the picture shows. */
  setScene(name: string): void {
    if (this.scene.textContent === name) return;
    this.scene.textContent = name;
    this.fit();
  }

  /** Draws the loop range and the marks for `marks`, touching the page only where they changed. */
  update(marks: HeaderMarks): void {
    const { inOut } = marks;
    if (marks.shape !== this.shape) {
      for (const control of this.safeControls[this.shape]) control.remove();
      this.element.append(...this.safeControls[marks.shape]);
      this.shape = marks.shape;
    }
    if (marks.shape === 'vertical') this.moveToEdges.update();
    const range = `Loop ${formatTenths(inOut.in ?? 0)} – ${formatTenths(Math.min(inOut.out ?? marks.end, marks.end))}`;
    this.loop.hidden = !marks.looping;
    if (this.loop.textContent !== range) this.loop.textContent = range;
    const dropped = marks.dropped > 0 ? `Skipping ${marks.dropped} frames/s` : '';
    this.dropped.hidden = dropped === '';
    if (this.dropped.textContent !== dropped) this.dropped.textContent = dropped;
    const exact = exactText(marks.exactProgress);
    this.exact.hidden = exact === '';
    if (this.exact.textContent !== exact) this.exact.textContent = exact;
    const wait = loudnessWaitText(marks.loudnessWait);
    this.loudness.hidden = wait === '';
    if (this.loudness.textContent !== wait) this.loudness.textContent = wait;
    const badges = monitorBadges(marks.plan, marks.solo);
    const shown = badges.map((badge) => `${badge.id}:${badge.text}`).join('|');
    if (this.badges.dataset.marks !== shown) {
      this.badges.dataset.marks = shown;
      this.badges.replaceChildren(
        ...badges.map(({ id, text, more = '', tip, neutral = false }) =>
          el(
            'span',
            {
              class: neutral ? 'studio-badge studio-badge--plain' : 'studio-badge',
              attrs: {
                role: 'note',
                'aria-label': text,
                'data-badge': id,
                'data-tip': tip,
                tabindex: '0',
              },
            },
            [
              text.slice(0, text.length - more.length),
              el('span', { class: 'studio-badge__more', text: more }),
            ],
          ),
        ),
      );
    }
    const loop = marks.looping ? range : '';
    const website = this.website.update(marks.website);
    const marksShown = [marks.shape, loop, dropped, exact, wait, shown, website].join('|');
    if (marksShown === this.marksShown) return;
    this.marksShown = marksShown;
    this.fit();
  }
}
