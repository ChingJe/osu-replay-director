import { PP_TEXT, READY, builtinManifest, plateNodes, themeLabel } from './shared.ts';
import type { StyleNode } from '../types.ts';

/** The length of the corner marks' strokes, and how thick they are. */
const CORNER = 14;
const STROKE = 2;

/** Corner marks in the accent: at each corner two strokes that meet there. */
function cornerNodes(): StyleNode[] {
  const mark = (id: string, x: number | string, y: number | string, w: number, h: number) =>
    ({ type: 'rect', id, x, y, width: w, height: h, fill: 'theme.accent' }) as StyleNode;
  const right = `box.width - ${CORNER}`;
  const rightStroke = `box.width - ${STROKE}`;
  const bottom = `box.height - ${CORNER}`;
  const bottomStroke = `box.height - ${STROKE}`;
  return [
    mark('corner-tl-h', 0, 0, CORNER, STROKE),
    mark('corner-tl-v', 0, 0, STROKE, CORNER),
    mark('corner-tr-h', right, 0, CORNER, STROKE),
    mark('corner-tr-v', rightStroke, 0, STROKE, CORNER),
    mark('corner-bl-h', 0, bottomStroke, CORNER, STROKE),
    mark('corner-bl-v', 0, bottom, STROKE, CORNER),
    mark('corner-br-h', right, bottomStroke, CORNER, STROKE),
    mark('corner-br-v', rightStroke, bottom, STROKE, CORNER),
  ];
}

/**
 * An info box on the theme's plate, framed by corner marks in the accent: a label on the left,
 * the pp so far on the right, and (as an option) ` / <the FC pp so far>` (`pp.fcNow`) after it in
 * the muted colour.
 */
export const PP_BOX = builtinManifest({
  styleId: 'pp.box',
  type: 'pp',
  name: 'Info box',
  description:
    'The pp so far in a framed box, with the pp the play would have as a full combo from here on after it.',
  box: { width: 220, height: 64 },
  place: { x: 1120, y: 996 },
  params: [
    { key: 'label', kind: 'text', label: 'Label', default: 'PP', maxLength: 24 },
    { key: 'fc', kind: 'boolean', label: 'Show FC pp', default: true },
  ],
  vars: { show: 'var(--fc) and pp != null and pp.fcNow != null' },
  root: [
    {
      type: 'group',
      id: 'known',
      visible: READY,
      width: 'box.width',
      height: 'box.height',
      children: [
        ...plateNodes(),
        ...cornerNodes(),
        {
          ...themeLabel({
            id: 'label',
            text: '{var(--label)}',
            y: 32,
            size: 13,
            fitsSpacing: true,
          }),
          x: 16,
        },
        {
          type: 'group',
          id: 'numbers',
          width: 'box.width - 16',
          layout: { direction: 'row', align: 'end' },
          children: [
            {
              type: 'text',
              id: 'value',
              text: PP_TEXT,
              y: 32,
              align: 'right',
              valign: 'middle',
              font: 'theme.numbers',
              size: 32,
              weight: 600,
              colour: 'theme.text',
            },
            {
              type: 'text',
              id: 'rest',
              text: "{var(--show) ? ' / ' : ''}{var(--show) ? thousands(pp.fcNow ?? 0) : ''}",
              y: 34.2,
              align: 'right',
              valign: 'middle',
              font: 'theme.numbers',
              size: 22,
              weight: 600,
              colour: 'theme.muted',
            },
          ],
        },
      ],
    },
  ],
});
