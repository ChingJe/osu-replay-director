import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import { KeyStepsPlayer, keyStepCaption, keyStepLabel, keyStepsStart } from './api-key-player.ts';
import type { KeyStepsState } from './api-key-player.ts';
import { KEY_STEP_CAPTIONS, drawKeySteps, keyStepAt } from './api-key-steps.ts';
import type { KeyStepsColours } from './api-key-steps.ts';
import type { SettingsContext } from './settings-context.ts';

const COLOURS: KeyStepsColours = {
  ground: 'var(--color-field)',
  panel: 'var(--color-surface-1)',
  raised: 'var(--color-surface-2)',
  line: 'var(--color-border-strong)',
  text: 'var(--color-text)',
  textSoft: 'var(--color-text-2)',
  bar: 'var(--color-border)',
  fill: 'var(--color-accent-fill)',
  fillHot: 'var(--color-accent-fill-hover)',
  onFill: 'var(--color-text-on-fill)',
  accent: 'var(--color-accent)',
  highlight: 'var(--color-accent-soft-hover)',
  success: 'var(--color-success)',
};

/**
 * The animation beside the wizard's first step. Its state is kept in the wizard, so that the row
 * drawn again goes on where it was; taken out of the page, it stops.
 */
export function apiKeyGuide(ctx: SettingsContext): HTMLElement {
  const picture = el('div', { class: 'key-steps__picture' });
  const play = el('button', {
    class: 'icon-btn icon-btn--sm',
    attrs: { type: 'button', 'data-action': 'key-steps-play' },
  });
  const caption = el('span', { class: 'key-steps__caption' });
  const steps = KEY_STEP_CAPTIONS.map((_, step) => {
    const button = el('button', {
      class: 'key-steps__step',
      attrs: {
        type: 'button',
        'aria-label': keyStepLabel(step),
        'data-tip': keyStepLabel(step),
        'data-key-step': String(step + 1),
      },
    });
    button.addEventListener('click', () => player.show(step));
    return button;
  });
  const root = el(
    'div',
    {
      class: 'key-steps',
      attrs: { role: 'group', 'aria-label': 'How to get the client id and secret' },
    },
    [
      picture,
      el('div', { class: 'key-steps__controls' }, [
        play,
        caption,
        el('span', { class: 'key-steps__steps' }, steps),
      ]),
    ],
  );

  let shown: { step: number; playing: boolean } | null = null;
  const draw = (state: KeyStepsState): void => {
    ctx.wizard.keySteps = state;
    picture.innerHTML = drawKeySteps(state.timeMs, COLOURS);
    const step = keyStepAt(state.timeMs);
    if (shown?.playing !== state.playing) {
      play.replaceChildren(icon(state.playing ? 'pause' : 'play'));
      play.setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
    }
    if (shown?.step !== step) {
      caption.textContent = keyStepCaption(step);
      for (const [i, button] of steps.entries()) {
        if (i === step) button.setAttribute('aria-current', 'step');
        else button.removeAttribute('aria-current');
      }
    }
    shown = { step, playing: state.playing };
  };
  const start = ctx.wizard.keySteps ?? keyStepsStart();
  const ended = new AbortController();
  ctx.wizard.endKeySteps = () => ended.abort();
  const signal = AbortSignal.any([ctx.signal, ended.signal]);
  const player = new KeyStepsPlayer(start, draw, signal, () => root.isConnected);
  play.addEventListener('click', () => player.toggle());
  draw(start);
  return root;
}
