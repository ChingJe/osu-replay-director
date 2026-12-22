/**
 * The keys of the edit timeline, in two presets: the Premiere set (the default) and the
 * DaVinci Resolve set. Each row is one action with its keys in both presets; `timelineShortcuts`
 * gives the table of one preset, which `shortcuts.ts` lists, matches and lets the user rebind
 * key by key (the overrides apply on top of the chosen preset).
 *
 * These keys work anywhere in the studio but in a field being typed into, except the arrows
 * while the monitor has the focus and clips are selected, which then nudge them. They never
 * clash with the keys of the player or of the monitor, which have their own scope, only with
 * each other and with the keys that work everywhere.
 */

import type { KeyChord, ShortcutBinding, ShortcutRow, ShortcutTable } from './shortcuts.ts';

/** The key presets of the timeline. */
export type KeymapPreset = 'premiere' | 'resolve';

export const KEYMAP_PRESETS: readonly KeymapPreset[] = ['premiere', 'resolve'];

export const DEFAULT_KEYMAP: KeymapPreset = 'premiere';

/** The names of the presets as the settings show them. */
export const KEYMAP_LABELS: Readonly<Record<KeymapPreset, string>> = {
  premiere: 'Premiere',
  resolve: 'DaVinci Resolve',
};

/** What a timeline key does. */
export type TimelineAction =
  | { readonly type: 'tool'; readonly tool: 'select' | 'razor' }
  | { readonly type: 'split' }
  | { readonly type: 'splitAll' }
  | { readonly type: 'videoEnd'; readonly which: 'start' | 'end' }
  | { readonly type: 'delete'; readonly ripple: boolean }
  | { readonly type: 'toggleEnabled' }
  | { readonly type: 'nudge'; readonly frames: 1 | -1 }
  | { readonly type: 'frame'; readonly frames: 1 | -1 | 5 | -5 }
  | { readonly type: 'goTo'; readonly where: 'start' | 'end' }
  | { readonly type: 'editPoint'; readonly direction: 'previous' | 'next' }
  | { readonly type: 'selectAll' }
  | { readonly type: 'snap' }
  | { readonly type: 'shuttle'; readonly direction: 'reverse' | 'pause' | 'forward' }
  | { readonly type: 'mark'; readonly which: 'in' | 'out' }
  | { readonly type: 'goToMark'; readonly which: 'in' | 'out' }
  | { readonly type: 'clearMark'; readonly which: 'in' | 'out' | 'both' }
  | { readonly type: 'deselect' }
  | { readonly type: 'save' }
  | { readonly type: 'saveAs' }
  | { readonly type: 'renameProject' }
  | { readonly type: 'saveFrame' }
  | { readonly type: 'loop' }
  | { readonly type: 'link' }
  | { readonly type: 'speed' }
  | { readonly type: 'group' }
  | { readonly type: 'ungroup' }
  | { readonly type: 'collapse' }
  | { readonly type: 'maximize' }
  | { readonly type: 'zoom'; readonly mode: 'in' | 'out' | 'fit' }
  | { readonly type: 'monitorFit' }
  | { readonly type: 'mixerTab' };

/** A key written as `[modifiers+]Code`, modifiers among `C` (Ctrl), `A` (Alt), `S` (Shift). */
function k(spec: string): KeyChord {
  const parts = spec.split('+');
  const code = parts.pop()!;
  const has = (mod: string): boolean => parts.includes(mod);
  return {
    code,
    shift: has('S'),
    ...(has('C') ? { ctrl: true } : {}),
    ...(has('A') ? { alt: true } : {}),
  };
}

/** `+` and `-` are typed with or without Shift depending on the layout, so Shift is ignored. */
const either = (spec: string): KeyChord => ({ ...k(spec), shift: null });

interface TimelineRow {
  readonly id: string;
  readonly text: string;
  readonly action: TimelineAction;
  readonly premiere: readonly KeyChord[];
  readonly resolve: readonly KeyChord[];
}

const same = (...chords: KeyChord[]): Pick<TimelineRow, 'premiere' | 'resolve'> => ({
  premiere: chords,
  resolve: chords,
});

const ROWS: readonly TimelineRow[] = [
  {
    id: 'studio.selectTool',
    text: 'Selection tool',
    action: { type: 'tool', tool: 'select' },
    premiere: [k('KeyV')],
    resolve: [k('KeyA')],
  },
  {
    id: 'studio.razorTool',
    text: 'Razor tool',
    action: { type: 'tool', tool: 'razor' },
    premiere: [k('KeyC')],
    resolve: [k('KeyB')],
  },
  {
    id: 'studio.split',
    text: 'Split the selected clips at the playhead (Alt: only this side of a link)',
    action: { type: 'split' },
    premiere: [k('C+KeyK')],
    resolve: [k('C+Backslash'), k('C+KeyB')],
  },
  {
    // Resolve has no key of its own; Shift with the razor cuts every unlocked track there.
    id: 'studio.splitAll',
    text: 'Cut every unlocked track at the playhead',
    action: { type: 'splitAll' },
    premiere: [k('C+S+KeyK')],
    resolve: [],
  },
  {
    id: 'studio.startVideoHere',
    text: 'Start the video at the playhead',
    action: { type: 'videoEnd', which: 'start' },
    ...same(),
  },
  {
    id: 'studio.endVideoHere',
    text: 'End the video at the playhead (moves the Results card there)',
    action: { type: 'videoEnd', which: 'end' },
    ...same(),
  },
  {
    id: 'studio.delete',
    text: 'Delete the selected clips, leaving a gap',
    action: { type: 'delete', ripple: false },
    ...same(k('Delete'), k('Backspace')),
  },
  {
    id: 'studio.rippleDelete',
    text: 'Ripple delete: delete and close the gap',
    action: { type: 'delete', ripple: true },
    premiere: [k('S+Delete')],
    resolve: [k('S+Delete'), k('S+Backspace')],
  },
  {
    id: 'studio.toggleEnabled',
    text: 'Enable / disable the selected clips',
    action: { type: 'toggleEnabled' },
    premiere: [k('S+KeyE')],
    resolve: [k('KeyD')],
  },
  {
    id: 'studio.nudgeBack',
    text: 'Nudge the selected clips one frame earlier',
    action: { type: 'nudge', frames: -1 },
    premiere: [k('A+ArrowLeft')],
    resolve: [k('Comma')],
  },
  {
    id: 'studio.nudgeForward',
    text: 'Nudge the selected clips one frame later',
    action: { type: 'nudge', frames: 1 },
    premiere: [k('A+ArrowRight')],
    resolve: [k('Period')],
  },
  {
    id: 'studio.snap',
    text: 'Snapping on / off',
    action: { type: 'snap' },
    premiere: [k('KeyS')],
    resolve: [k('KeyN')],
  },
  {
    id: 'studio.shuttleReverse',
    text: 'Play backward (again: faster)',
    action: { type: 'shuttle', direction: 'reverse' },
    ...same(k('KeyJ')),
  },
  {
    id: 'studio.shuttlePause',
    text: 'Pause',
    action: { type: 'shuttle', direction: 'pause' },
    ...same(k('KeyK')),
  },
  {
    id: 'studio.shuttleForward',
    text: 'Play forward (again: faster)',
    action: { type: 'shuttle', direction: 'forward' },
    ...same(k('KeyL')),
  },
  {
    id: 'studio.frameBack',
    text: 'One frame back',
    action: { type: 'frame', frames: -1 },
    ...same(k('ArrowLeft')),
  },
  {
    id: 'studio.frameForward',
    text: 'One frame on',
    action: { type: 'frame', frames: 1 },
    ...same(k('ArrowRight')),
  },
  {
    id: 'studio.frameBackFive',
    text: 'Five frames back',
    action: { type: 'frame', frames: -5 },
    ...same(k('S+ArrowLeft')),
  },
  {
    id: 'studio.frameForwardFive',
    text: 'Five frames on',
    action: { type: 'frame', frames: 5 },
    ...same(k('S+ArrowRight')),
  },
  {
    id: 'studio.goToStart',
    text: 'Go to the start of the video',
    action: { type: 'goTo', where: 'start' },
    ...same(k('Home')),
  },
  {
    id: 'studio.goToEnd',
    text: 'Go to the end of the video',
    action: { type: 'goTo', where: 'end' },
    ...same(k('End')),
  },
  {
    id: 'studio.previousEdit',
    text: 'Go to the previous edit point (a clip’s start or end on an unlocked, visible track)',
    action: { type: 'editPoint', direction: 'previous' },
    ...same(k('ArrowUp')),
  },
  {
    id: 'studio.nextEdit',
    text: 'Go to the next edit point (a clip’s start or end on an unlocked, visible track)',
    action: { type: 'editPoint', direction: 'next' },
    ...same(k('ArrowDown')),
  },
  {
    id: 'studio.markIn',
    text: 'Set the In point at the playhead',
    action: { type: 'mark', which: 'in' },
    ...same(k('KeyI')),
  },
  {
    id: 'studio.markOut',
    text: 'Set the Out point at the playhead',
    action: { type: 'mark', which: 'out' },
    ...same(k('KeyO')),
  },
  {
    id: 'studio.goToIn',
    text: 'Go to the In point',
    action: { type: 'goToMark', which: 'in' },
    ...same(k('S+KeyI')),
  },
  {
    id: 'studio.goToOut',
    text: 'Go to the Out point',
    action: { type: 'goToMark', which: 'out' },
    ...same(k('S+KeyO')),
  },
  {
    id: 'studio.clearIn',
    text: 'Clear the In point',
    action: { type: 'clearMark', which: 'in' },
    premiere: [k('C+S+KeyI')],
    resolve: [k('A+KeyI')],
  },
  {
    id: 'studio.clearOut',
    text: 'Clear the Out point',
    action: { type: 'clearMark', which: 'out' },
    premiere: [k('C+S+KeyO')],
    resolve: [k('A+KeyO')],
  },
  {
    id: 'studio.clearInOut',
    text: 'Clear both In and Out',
    action: { type: 'clearMark', which: 'both' },
    premiere: [k('C+S+KeyX')],
    resolve: [k('A+KeyX')],
  },
  {
    id: 'studio.save',
    text: 'Save the project now',
    action: { type: 'save' },
    ...same(k('C+KeyS')),
  },
  {
    id: 'studio.saveAs',
    text: 'Save the project as a new version…',
    action: { type: 'saveAs' },
    ...same(k('C+S+KeyS')),
  },
  {
    id: 'studio.renameProject',
    text: 'Rename the project’s version…',
    action: { type: 'renameProject' },
    ...same(k('F2')),
  },
  {
    id: 'studio.saveFrame',
    text: 'Save the frame at the playhead as a picture, into Media',
    action: { type: 'saveFrame' },
    ...same(k('C+S+KeyE')),
  },
  {
    id: 'studio.selectAll',
    text: 'Select every clip on the unlocked tracks',
    action: { type: 'selectAll' },
    ...same(k('C+KeyA')),
  },
  {
    id: 'studio.deselectAll',
    text: 'Deselect everything',
    action: { type: 'deselect' },
    ...same(k('C+S+KeyA')),
  },
  {
    id: 'studio.loop',
    text: 'Loop playback on / off',
    action: { type: 'loop' },
    premiere: [k('C+S+KeyL')],
    resolve: [k('C+Slash')],
  },
  {
    id: 'studio.link',
    text: 'Link the selected clips, or take them out of their links',
    action: { type: 'link' },
    premiere: [k('C+KeyL')],
    resolve: [k('C+A+KeyL')],
  },
  {
    id: 'studio.speed',
    text: 'Speed/Duration… of the selected clip',
    action: { type: 'speed' },
    ...same(k('C+KeyR')),
  },
  {
    id: 'studio.ungroup',
    text: 'Ungroup the selected group',
    action: { type: 'ungroup' },
    premiere: [k('C+S+KeyG')],
    resolve: [k('C+A+S+KeyG')],
  },
  {
    id: 'studio.collapse',
    text: 'Collapse / expand the selected group',
    action: { type: 'collapse' },
    ...same(k('C+S+KeyC')),
  },
  {
    id: 'studio.maximize',
    text: 'Maximize the panel under the pointer / restore the layout',
    action: { type: 'maximize' },
    ...same(k('Backquote')),
  },
  {
    id: 'studio.zoomIn',
    text: 'Zoom the timeline in',
    action: { type: 'zoom', mode: 'in' },
    premiere: [either('Equal')],
    resolve: [either('C+Equal')],
  },
  {
    id: 'studio.zoomOut',
    text: 'Zoom the timeline out',
    action: { type: 'zoom', mode: 'out' },
    premiere: [either('Minus')],
    resolve: [either('C+Minus')],
  },
  {
    id: 'studio.zoomFit',
    text: 'Fit the whole timeline',
    action: { type: 'zoom', mode: 'fit' },
    premiere: [k('Backslash')],
    resolve: [k('S+KeyZ')],
  },
  {
    // Shift+Z is the timeline's Fit in the Resolve set, so the monitor's is Alt+Z there.
    id: 'studio.monitorFit',
    text: 'Fit the monitor’s picture (after zooming it)',
    action: { type: 'monitorFit' },
    premiere: [k('S+KeyZ')],
    resolve: [k('A+KeyZ')],
  },
  {
    // Premiere's Audio Track Mixer is Shift+6. Resolve has no key for its mixer panel, so this set
    // takes Ctrl+6 (no other row uses a digit).
    id: 'studio.mixerTab',
    text: 'Switch the timeline panel between the Timeline and Mixer tabs',
    action: { type: 'mixerTab' },
    premiere: [k('S+Digit6')],
    resolve: [k('C+Digit6')],
  },
];

function rowOf(row: TimelineRow, preset: KeymapPreset): ShortcutRow<TimelineAction> {
  const bindings: ShortcutBinding<TimelineAction>[] = row[preset].map((chord) => ({
    chord,
    action: row.action,
  }));
  return { id: row.id, bindings, text: row.text, scope: 'timeline' };
}

const tables = new Map<KeymapPreset, ShortcutTable<TimelineAction>>();

/** The timeline's table with the keys of `preset` (the same object for the same preset). */
export function timelineShortcuts(preset: KeymapPreset): ShortcutTable<TimelineAction> {
  let table = tables.get(preset);
  if (table === undefined) {
    table = {
      screen: 'player',
      title: `Timeline (${KEYMAP_LABELS[preset]})`,
      rows: ROWS.map((row) => rowOf(row, preset)),
    };
    tables.set(preset, table);
  }
  return table;
}

/** Reads a stored preset name; anything else is the default. */
export function parseKeymap(value: unknown): KeymapPreset {
  return value === 'resolve' || value === 'premiere' ? value : DEFAULT_KEYMAP;
}
