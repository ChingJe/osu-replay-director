/**
 * The names the edits' labels and refusals call the fields of clips, tracks and groups by. A
 * label is what the history and the status line show, so it says "fade in", not `fadeInMs`.
 */

const FIELD_NAMES: Readonly<Record<string, string>> = Object.freeze({
  name: 'name',
  follows: 'followed track',
  inPoint: 'in-point',
  gainDb: 'gain',
  fadeInMs: 'fade in',
  fadeOutMs: 'fade out',
  stems: 'stems',
  loop: 'loop',
  style: 'style',
  dim: 'dimming',
  blur: 'blur',
  locked: 'lock',
  hidden: 'visibility',
  disabled: 'enabled state',
  muted: 'mute',
  volumeDb: 'volume',
  priority: 'draw priority',
  collapsed: 'collapsed state',
  position: 'position',
  scale: 'scale',
  rotation: 'rotation',
  opacity: 'opacity',
  crop: 'crop',
  normalize: 'normalization',
  targetLufs: 'target loudness',
  musicDb: 'Music',
  hitsoundsDb: 'Hitsounds',
  effectsDb: 'Effects',
});

/** What a field is called in a label (a field without a name is shown as it is). */
export function fieldName(field: string): string {
  return FIELD_NAMES[field] ?? field;
}

/** `fieldName` of each of `fields`, joined for a label ("fade in, fade out"). */
export function fieldNames(fields: readonly string[]): string {
  return fields.map(fieldName).join(', ');
}
