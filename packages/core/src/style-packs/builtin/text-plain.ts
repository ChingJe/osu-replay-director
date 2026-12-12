import { FREE_TEXT_SHADOW, FREE_TEXT_VARS, builtinManifest } from './shared.ts';
import { STYLE_PACK_LIMITS } from '../../styles/style-pack-limits.ts';

/**
 * Text the user writes, with tokens of the play (`{player}`, `{acc}`, `{pp}`…) filled in as the
 * play goes, in one of the shipped fonts. It breaks into lines at its box's width and is centred
 * on its box's height, its lines aligned left, centred or right.
 */
export const TEXT_PLAIN = builtinManifest({
  styleId: 'text.plain',
  type: 'text',
  name: 'Text',
  description: 'Text with tokens of the play, wrapped to its box.',
  box: { width: 400, height: 200, resize: 'fill' },
  place: { x: 760, y: 440 },
  params: [
    {
      key: 'text',
      kind: 'template',
      label: 'Text',
      default: 'New text',
      maxLength: STYLE_PACK_LIMITS.wrappedTextChars,
      purpose: 'scene',
    },
    {
      key: 'size',
      kind: 'number',
      label: 'Text size',
      default: 40,
      min: 8,
      max: 200,
      step: 1,
      unit: 'px',
    },
    { key: 'colour', kind: 'colour', label: 'Colour', default: 'text' },
    {
      key: 'weight',
      kind: 'enum',
      label: 'Weight',
      default: 'bold',
      choices: [
        { value: 'regular', label: 'Regular' },
        { value: 'bold', label: 'Bold' },
      ],
    },
    {
      key: 'align',
      kind: 'enum',
      label: 'Align',
      default: 'center',
      choices: [
        { value: 'left', label: 'Left' },
        { value: 'center', label: 'Centre' },
        { value: 'right', label: 'Right' },
      ],
    },
    { key: 'font', kind: 'font', label: 'Font', default: 'display' },
  ],
  vars: {
    ...FREE_TEXT_VARS,
    face: "var(--weight) == 'bold' ? 700 : 400",
    // The side the text is anchored at: 0 left, 0.5 centre, 1 right. The shadow's distance is
    // counted in the size of the text, which the anchor multiplies, so the text is moved back by
    // that share of it and sits in the box as it would without a shadow.
    side: "var(--align) == 'left' ? 0 : (var(--align) == 'right' ? 1 : 0.5)",
  },
  root: [
    {
      type: 'text',
      id: 'text',
      text: '{var(--text)}',
      wrap: true,
      x: '0 - var(--grow) * var(--side)',
      y: 'var(--grow) * -0.5',
      width: 'box.width',
      height: 'box.height',
      align: 'var(--align)',
      valign: 'middle',
      font: 'var(--font)',
      size: 'var(--size)',
      weight: 'var(--face)',
      colour: 'var(--colour)',
      shadow: FREE_TEXT_SHADOW,
    },
  ],
});
