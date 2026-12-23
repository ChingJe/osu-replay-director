import { defineComponent, h, onMounted, onUnmounted, shallowRef } from 'vue';
import {
  KeyStepsPlayer,
  keyStepCaption,
  keyStepLabel,
  keyStepsStart,
} from '../../../packages/web/src/settings/api-key-player.ts';
import type { KeyStepsState } from '../../../packages/web/src/settings/api-key-player.ts';
import {
  KEY_STEP_CAPTIONS,
  drawKeySteps,
  keyStepAt,
  keyStepStillMs,
} from '../../../packages/web/src/settings/api-key-steps.ts';
import type { KeyStepsColours } from '../../../packages/web/src/settings/api-key-steps.ts';

const COLOURS: KeyStepsColours = {
  ground: 'var(--vp-c-bg)',
  panel: 'var(--vp-c-bg-soft)',
  raised: 'var(--vp-c-bg-elv)',
  line: 'var(--vp-c-border)',
  text: 'var(--vp-c-text-1)',
  textSoft: 'var(--vp-c-text-2)',
  bar: 'var(--vp-c-border)',
  fill: 'var(--key-steps-fill)',
  fillHot: 'var(--key-steps-fill-hot)',
  onFill: '#ffffff',
  accent: 'var(--vp-c-brand-1)',
  highlight: 'var(--vp-c-brand-soft)',
  success: 'var(--vp-c-green-1)',
};

/**
 * The animation of the app's osu! API settings. The page as built, and so without JavaScript, has
 * the first step as a still picture and no buttons.
 */
export const ApiKeySteps = defineComponent({
  setup() {
    const state = shallowRef<KeyStepsState>({ timeMs: keyStepStillMs(0), playing: false });
    const player = shallowRef<KeyStepsPlayer | null>(null);
    const ended = new AbortController();
    onMounted(() => {
      state.value = keyStepsStart();
      player.value = new KeyStepsPlayer(
        state.value,
        (next) => {
          state.value = next;
        },
        ended.signal,
      );
    });
    onUnmounted(() => ended.abort());
    return () => {
      const { timeMs, playing } = state.value;
      const step = keyStepAt(timeMs);
      const running = player.value;
      const steps = KEY_STEP_CAPTIONS.map((_, i) =>
        h('button', {
          type: 'button',
          class: 'key-steps__step',
          'aria-label': keyStepLabel(i),
          'aria-current': i === step ? 'step' : undefined,
          onClick: () => running?.show(i),
        }),
      );
      return h(
        'div',
        { class: 'key-steps', role: 'group', 'aria-label': 'How to get the client id and secret' },
        [
          h('div', { class: 'key-steps__picture', innerHTML: drawKeySteps(timeMs, COLOURS) }),
          h('div', { class: 'key-steps__controls' }, [
            running &&
              h('button', {
                type: 'button',
                class: ['key-steps__play', playing && 'is-playing'],
                'aria-label': playing ? 'Pause' : 'Play',
                onClick: () => running.toggle(),
              }),
            h('span', { class: 'key-steps__caption' }, keyStepCaption(step)),
            running && h('span', { class: 'key-steps__steps' }, steps),
          ]),
        ],
      );
    };
  },
});
