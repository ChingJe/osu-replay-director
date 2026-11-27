import { builtinManifest } from './shared.ts';

/**
 * A picture of the user's library fitted into the element's box: whole and centred, filling it
 * and cut to it, or stretched to it. An animated picture shows the frame of the element's time.
 * Nothing is drawn while no picture is chosen.
 */
export const IMAGE_PLAIN = builtinManifest({
  styleId: 'image.plain',
  type: 'image',
  name: 'Picture',
  description: 'A picture of the library, fitted into its box.',
  box: { width: 400, height: 200, resize: 'fill' },
  place: { x: 760, y: 440 },
  params: [
    {
      key: 'file',
      kind: 'asset',
      label: 'Picture',
      default: '',
      types: ['png', 'jpeg', 'webp', 'gif'],
    },
    {
      key: 'fit',
      kind: 'enum',
      label: 'Fit',
      default: 'contain',
      choices: [
        { value: 'contain', label: 'Contain' },
        { value: 'cover', label: 'Cover' },
        { value: 'fill', label: 'Stretch' },
      ],
    },
  ],
  root: [
    {
      type: 'image',
      id: 'picture',
      src: 'var(--file)',
      width: 'box.width',
      height: 'box.height',
      fit: 'var(--fit)',
    },
  ],
});
