/**
 * The control bar of the player: the timeline's markers (`TimelineMarkersView`), the
 * timeline (object density, breaks, the part played, the playhead) and the transport row
 * (±5 s, play / pause, frame steps, the time, the playback speed, the volume, the toggle that
 * hides the HUD, and fullscreen). The DOM only: what the controls do is the owner's
 * (`PlayerHandlers`).
 */

import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import type { IconName } from '../ui/icons.ts';
import type { VolumeSettings } from '../audio/volume.ts';
import { Select } from '../ui/select.ts';
import { tipKeyAttrs } from '../ui/tooltip.ts';
import type { TipKey } from '../ui/tooltip.ts';
import { LONG_JUMP_MS, PLAYBACK_SPEEDS } from '../keys/shortcuts.ts';
import type { PlayerAction } from '../keys/shortcuts.ts';
import { formatPlayerTime, formatSpeed, timeAtFraction, timelineFraction } from './controls.ts';
import type { TimelineRange } from '../playback/timeline-range.ts';
import type { TransportClock } from '../playback/transport.ts';
import type { TimelineSpan } from './timeline-data.ts';
import { holdPress } from '../ui/held-press.ts';
import { TimelineDrag } from '../ui/timeline-drag.ts';
import { TimelineMarkersView } from './timeline-markers-view.ts';
import type { MarkersContent } from '../playback/timeline-markers.ts';
import type { ScrubHandlers } from '../ui/timeline-drag.ts';
import { onLookChange } from '../ui/look-change.ts';
import { VolumeControl } from './volume-control.ts';

export interface PlayerHandlers extends ScrubHandlers {
  playPause(): void;
  step(action: Extract<PlayerAction, { type: 'jump' | 'frame' }>): void;
  setSpeed(speed: number): void;
  setVolume(volume: VolumeSettings): void;
  toggleHud(): void;
  /** Pauses and moves to `time` (a click on a marker of the timeline). */
  seekTo(time: number): void;
  /** Jumps to the next (1) or previous (-1) marker (the jump buttons). */
  jumpToMarker(direction: 1 | -1): void;
  toggleFullscreen(): void;
}

export interface PlayerPanelConfig {
  readonly range: TimelineRange;
  /** Object density along the timeline, 0–1 per equal part (see `objectDensity`). */
  readonly density: readonly number[];
  readonly breaks: readonly TimelineSpan[];
  /** The misses, slider breaks, 100s and 50s of the play, and where it failed. */
  readonly markers: MarkersContent;
  readonly speed: number;
  readonly volume: VolumeSettings;
  readonly hudHidden: boolean;
  readonly handlers: PlayerHandlers;
}

export class PlayerPanel {
  readonly element: HTMLElement;
  /** The timeline: the markers above, the track, the tooltip. */
  readonly timeline: HTMLElement;
  private readonly range: TimelineRange;
  private readonly density: readonly number[];
  readonly track: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly played: HTMLElement;
  private readonly playhead: HTMLElement;
  private readonly hover: HTMLElement;
  private readonly timeText: HTMLElement;
  private readonly playButton: HTMLButtonElement;
  private readonly frameButtons: HTMLButtonElement[];
  private readonly hideButton: HTMLButtonElement;
  private readonly fullscreenButton: HTMLButtonElement;
  private readonly speedSelect: Select<string>;
  private readonly volumeControl: VolumeControl;
  private readonly markers: TimelineMarkersView;
  private playing: boolean | null = null;
  private readonly drag: TimelineDrag;
  private letGo = (): void => {};
  /** Ends the listeners on the window. */
  private readonly lifetime = new AbortController();
  private shownTime = '';
  private timeListener: ((time: number) => void) | null = null;
  private readonly resizeObserver: ResizeObserver;

  constructor(config: PlayerPanelConfig) {
    const { handlers } = config;
    this.range = config.range;
    this.density = config.density;
    this.drag = new TimelineDrag({
      ...handlers,
      scrubStart: () => {
        this.letGo = holdPress({
          drop: () => this.drag.end(),
          takeBack: () => this.drag.takeBack(),
        });
        handlers.scrubStart();
      },
      scrubEnd: () => {
        this.letGo();
        handlers.scrubEnd();
      },
      scrubTakeBack: () => {
        this.letGo();
        handlers.scrubTakeBack();
      },
    });
    this.lifetime.signal.addEventListener('abort', () => this.letGo());
    this.markers = new TimelineMarkersView({
      ...config.markers,
      range: this.range,
      seekTo: (time) => handlers.seekTo(time),
      jump: (direction) => handlers.jumpToMarker(direction),
    });

    this.canvas = el('canvas', { class: 'timeline__density' });
    // Drawn in the colours of the theme and the mode: drawn again when they change.
    onLookChange(() => this.drawDensity(), this.lifetime.signal);
    this.played = el('div', { class: 'timeline__played' });
    this.hover = el('div', { class: 'timeline__hover' });
    this.playhead = el('div', { class: 'playhead', attrs: { 'data-player': 'playhead' } });
    this.track = el(
      'div',
      {
        class: 'timeline__track',
        attrs: {
          role: 'slider',
          tabindex: '0',
          'aria-label': 'Timeline',
          'aria-valuemin': String(Math.floor(this.range.start)),
          'aria-valuemax': String(Math.ceil(this.range.end)),
          'data-player': 'timeline',
        },
      },
      [
        this.canvas,
        ...config.breaks.map((span) => {
          // Set through the CSSOM: a `style` attribute is an inline style,
          // which the page's Content Security Policy blocks.
          const marker = el('div', { class: 'timeline__break' });
          marker.style.left = `${span.left * 100}%`;
          marker.style.width = `${span.width * 100}%`;
          return marker;
        }),
        ...(this.markers.failedSpan ? [this.markers.failedSpan] : []),
        this.played,
        this.hover,
        this.playhead,
      ],
    );
    this.setUpTrack();

    const button = (
      name: string,
      label: string,
      kbd: TipKey,
      iconName: IconName,
      onClick: () => void,
      iconSize?: 'lg',
    ): HTMLButtonElement => {
      const result = el(
        'button',
        {
          class: 'icon-btn',
          attrs: {
            type: 'button',
            'aria-label': label,
            'data-tip': label,
            ...tipKeyAttrs(kbd),
            'data-player': name,
          },
        },
        [icon(iconName, iconSize)],
      );
      result.addEventListener('click', onClick);
      return result;
    };
    const back = button(
      'back5',
      'Back 5 seconds',
      'Shift+←',
      'rotate-ccw',
      () => handlers.step({ type: 'jump', ms: -LONG_JUMP_MS }),
      'lg',
    );
    const forward = button(
      'forward5',
      'Forward 5 seconds',
      'Shift+→',
      'rotate-cw',
      () => handlers.step({ type: 'jump', ms: LONG_JUMP_MS }),
      'lg',
    );
    const frameBack = button('frameBack', 'Previous frame', ',', 'step-back', () =>
      handlers.step({ type: 'frame', frames: -1 }),
    );
    const frameOn = button('frameForward', 'Next frame', '.', 'step-forward', () =>
      handlers.step({ type: 'frame', frames: 1 }),
    );
    this.frameButtons = [frameBack, frameOn];
    this.playButton = el('button', {
      class: 'transport-play',
      attrs: { type: 'button', 'data-tip-shortcut': 'player.playPause', 'data-player': 'play' },
    });
    this.playButton.addEventListener('click', () => handlers.playPause());

    this.timeText = el('span', { class: 'time', attrs: { 'data-player': 'time' } });
    this.speedSelect = new Select({
      label: 'Playback speed',
      prefix: 'Speed',
      small: true,
      name: 'speed',
      options: PLAYBACK_SPEEDS.map((speed) => ({
        value: String(speed),
        label: formatSpeed(speed),
      })),
      value: String(config.speed),
      onChange: (value) => handlers.setSpeed(Number(value)),
    });

    this.volumeControl = new VolumeControl({
      volume: config.volume,
      onChange: (volume) => handlers.setVolume(volume),
    });

    this.hideButton = el(
      'button',
      {
        class: 'btn btn--ghost',
        attrs: {
          type: 'button',
          'aria-pressed': String(config.hudHidden),
          'data-tip': 'Hide the score, combo and other HUD elements',
          'data-tip-shortcut': 'player.toggleHud',
          'data-player': 'hideHud',
        },
      },
      [icon('eye-off'), el('span', { class: 'hide-label', text: 'Hide UI' })],
    );
    this.hideButton.addEventListener('click', () => handlers.toggleHud());
    this.fullscreenButton = button('fullscreen', 'Fullscreen', 'F11', 'maximize', () =>
      handlers.toggleFullscreen(),
    );
    this.fullscreenButton.setAttribute('aria-pressed', 'false');

    this.timeline = el('div', { class: 'timeline' }, [
      el('div', { class: 'timeline__markers' }, [this.markers.layer]),
      this.track,
      this.markers.tip,
    ]);
    this.element = el('div', { class: 'player-ctl', attrs: { 'data-player': 'controls' } }, [
      this.markers.bar,
      this.timeline,
      el('div', { class: 'controls' }, [
        back,
        this.playButton,
        forward,
        el('span', { class: 'toolbar__sep' }),
        frameBack,
        frameOn,
        this.timeText,
        this.speedSelect.element,
        this.volumeControl.element,
        el('span', { class: 'toolbar__spacer' }),
        this.hideButton,
        this.fullscreenButton,
      ]),
    ]);

    this.resizeObserver = new ResizeObserver(() => {
      this.drawDensity();
      this.markers.layout(this.track.clientWidth);
    });
    this.resizeObserver.observe(this.track);
    this.setPlaying(false);
  }

  private setUpTrack(): void {
    const track = this.track;
    const timeAt = (clientX: number): number => {
      const rect = track.getBoundingClientRect();
      return timeAtFraction((clientX - rect.left) / Math.max(1, rect.width), this.range);
    };
    track.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !this.drag.press(timeAt(event.clientX))) return;
      try {
        track.setPointerCapture(event.pointerId);
      } catch {
        // The pointer may already be gone; the next move without a button ends the drag.
      }
    });
    track.addEventListener('pointermove', (event) => {
      const rect = track.getBoundingClientRect();
      this.hover.style.left = `${event.clientX - rect.left}px`;
      this.drag.move(timeAt(event.clientX), event.buttons);
    });
    const end = (): void => this.drag.end();
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      track.addEventListener(type, end);
    }
    // The release may never arrive once another window has the focus.
    window.addEventListener('blur', end, { signal: this.lifetime.signal });
  }

  /** Puts `control` in the transport row, before the "Hide UI" toggle. */
  insertControl(control: HTMLElement): void {
    this.hideButton.before(control);
  }

  /** Calls `listener` with the time on every update (one listener). */
  onTime(listener: ((time: number) => void) | null): void {
    this.timeListener = listener;
  }

  /**
   * Shows the time of the playback and whether it runs. Cheap when nothing changed. The time text
   * reads `clock` when there is one (the studio's video, which is longer than the play), else
   * `time` over the range's end.
   */
  update(time: number, playing: boolean, clock?: TransportClock): void {
    this.timeListener?.(time);
    const percent = `${timelineFraction(time, this.range) * 100}%`;
    this.playhead.style.left = percent;
    this.played.style.width = percent;
    const shown = clock ?? { time, end: this.range.end };
    const text = `${formatPlayerTime(shown.time)} / ${formatPlayerTime(shown.end)}`;
    if (text !== this.shownTime) {
      this.shownTime = text;
      this.timeText.replaceChildren(
        formatPlayerTime(shown.time),
        el('span', { text: ` / ${formatPlayerTime(shown.end)}` }),
      );
      this.track.setAttribute('aria-valuenow', String(Math.round(shown.time)));
      this.track.setAttribute('aria-valuetext', formatPlayerTime(shown.time));
    }
    this.setPlaying(playing);
  }

  /**
   * Where a jump to the next (1) or previous (-1) marker of the kinds shown goes from `time`;
   * null when there is none that way.
   */
  markerJump(time: number, direction: 1 | -1): number | null {
    return this.markers.jumpTarget(time, direction);
  }

  /** Shows volumes set elsewhere (the settings) in the volume control. */
  setVolume(volume: VolumeSettings): void {
    this.volumeControl.setVolume(volume);
  }

  setSpeed(speed: number): void {
    this.speedSelect.setValue(String(speed));
  }

  setHudHidden(hidden: boolean): void {
    this.hideButton.setAttribute('aria-pressed', String(hidden));
  }

  /** Shows whether the window is in fullscreen. */
  setFullscreen(on: boolean): void {
    const label = on ? 'Exit fullscreen' : 'Fullscreen';
    this.fullscreenButton.setAttribute('aria-pressed', String(on));
    this.fullscreenButton.setAttribute('aria-label', label);
    this.fullscreenButton.dataset.tip = label;
    this.fullscreenButton.replaceChildren(icon(on ? 'minimize' : 'maximize'));
  }

  private setPlaying(playing: boolean): void {
    if (playing === this.playing) return;
    this.playing = playing;
    const label = playing ? 'Pause' : 'Play';
    this.playButton.setAttribute('aria-label', label);
    this.playButton.dataset.tip = label;
    this.playButton.replaceChildren(icon(playing ? 'pause' : 'play'));
    this.element.toggleAttribute('data-playing', playing);
    // Frame steps only make sense while paused.
    for (const button of this.frameButtons) {
      button.disabled = playing;
      button.dataset.tip = playing
        ? 'Pause to step frames'
        : button.dataset.player === 'frameBack'
          ? 'Previous frame'
          : 'Next frame';
    }
  }

  private drawDensity(): void {
    const canvas = this.canvas;
    const width = Math.max(1, Math.round(canvas.clientWidth * window.devicePixelRatio));
    const height = Math.max(1, Math.round(canvas.clientHeight * window.devicePixelRatio));
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, width, height);
    // The canvas's own colour (the stylesheet gives it the token): a token written for both modes
    // is resolved only where a property uses it.
    context.fillStyle = getComputedStyle(canvas).color;
    const bins = this.density;
    const barWidth = width / Math.max(1, bins.length);
    bins.forEach((value, index) => {
      const barHeight = value * height * 0.85;
      context.fillRect(index * barWidth, height - barHeight, Math.max(1, barWidth - 1), barHeight);
    });
  }

  destroy(): void {
    this.lifetime.abort();
    this.resizeObserver.disconnect();
    this.markers.destroy();
    this.speedSelect.destroy();
    this.volumeControl.destroy();
  }
}
