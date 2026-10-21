// The renderer's entry point: the library screen and the Auto playback.
import './ui/tokens.css';
import './ui/base.css';
import './ui/controls.css';
import './ui/containers.css';
import './style.css';
// The CSP forbids eval(); this module swaps PixiJS's generated-code paths for
// eval-free ones. It must be imported before anything renders.
import 'pixi.js/unsafe-eval';
import { mountPlayback } from './play/playback-view.ts';
import { loadPrefs, savePrefs } from './prefs.ts';
import type { ReplayInfo } from '@ord/core';
import { mountLibrary } from './shell/library-view.ts';
import type { Selection } from './shell/library-view.ts';
import { installTooltips } from './ui/tooltip.ts';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Missing #app element');
const app: HTMLElement = root;

/** Takes down the screen currently shown. */
let dispose: () => void = () => {};
let prefs = loadPrefs();
let lastSelection: Selection | null = null;

/** One audio context for the page, and the node everything played through it goes to. */
let output: { audio: AudioContext; master: GainNode } | null = null;

function audioOutput(): { audio: AudioContext; master: GainNode } {
  if (output === null) {
    const audio = new AudioContext({ latencyHint: 'interactive' });
    const master = audio.createGain();
    master.connect(audio.destination);
    output = { audio, master };
  }
  if (output.audio.state === 'suspended') void output.audio.resume().catch(() => {});
  return output;
}

function showLibrary(): void {
  dispose();
  // Nothing plays outside a playback: a suspended context stops the audio
  // thread from running for nothing. The next playback resumes it.
  if (output?.audio.state === 'running') void output.audio.suspend().catch(() => {});
  dispose = mountLibrary(app, {
    prefs,
    selection: lastSelection,
    onPrefsChange(next) {
      prefs = next;
      savePrefs(prefs);
    },
    onPlay(request) {
      lastSelection = { setId: request.setId, filename: request.filename };
      showPlayback(request.setId, request.filename, request.title, request.replay);
    },
  });
}

function showPlayback(
  setId: string,
  filename: string,
  title: string,
  replay: ReplayInfo | null,
): void {
  dispose();
  // Created (or resumed) from the click that starts the playback, which lets it run.
  const { audio, master } = audioOutput();
  dispose = mountPlayback(app, {
    target: { setId, filename, skinId: prefs.skinId },
    replay,
    title,
    auto: {
      style: prefs.autoCursorStyle,
      natural: {
        keys: prefs.autoKeys,
        seed: prefs.autoSeed,
        preset: prefs.naturalPreset,
        tuning: prefs.naturalTuning,
      },
    },
    onAutoChoice({ style, natural }) {
      prefs = {
        ...prefs,
        autoCursorStyle: style,
        autoKeys: natural.keys,
        autoSeed: natural.seed,
        naturalPreset: natural.preset,
        naturalTuning: natural.tuning,
      };
      savePrefs(prefs);
    },
    showHit300: prefs.showHit300,
    audio,
    master,
    onExit: showLibrary,
  });
}

installTooltips();
showLibrary();
