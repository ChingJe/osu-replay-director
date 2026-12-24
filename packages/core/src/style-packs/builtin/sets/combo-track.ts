import { onChip } from '../shared.ts';
import type { StyleNode, StylePackManifest } from '../../types.ts';
import { READY } from '../shared.ts';
import {
  blocksTrack,
  bracketTrack,
  cutTrack,
  linesTrack,
  paperTrack,
  slabsTrack,
} from './combo-track-bars.ts';
import {
  ALIVE,
  AT_BEST,
  BEST_SHOWN,
  FC_SHOWN,
  LENGTH_KNOWN,
  comboFill,
  share,
} from './combo-track-values.ts';
import type { DrawnTrack } from './combo-track-values.ts';
import {
  BREAK_FLASH,
  WHILE_FLASHING,
  breakKeyframes,
  burstFrame,
  burstKeyframes,
  counterBacking,
  shakeAnimation,
} from './counters.ts';
import { boxAndPlace } from './geometry.ts';
import { baselineDrop, inkMuted, inkText, setLabel, setManifest, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { ComboTrackShape, TrackPlain } from './track-token-types.ts';

function plainTrack(tokens: SetTokens, shape: TrackPlain): DrawnTrack {
  const { track, cap, notch, fc } = shape;
  const rise = notch.half * 0.7;
  return {
    numberMarkColour: inkMuted(tokens),
    fillColour: 'theme.accent',
    nodes: [
      { type: 'rect', id: 'track', ...track, fill: tokens.palette.rest },
      comboFill(track, 'theme.accent'),
      {
        type: 'rect',
        id: 'cap',
        ...cap,
        fill: `${ALIVE} ? theme.accent : alpha(theme.muted, 0.5)`,
      },
      {
        type: 'polygon',
        id: 'notch',
        visible: BEST_SHOWN,
        x: `${track.x} + ${share('combo.max')} * ${track.width}`,
        y: notch.y,
        fill: `${AT_BEST} ? ${inkText(tokens)} : ${inkMuted(tokens)}`,
        points: [
          [-notch.half, rise],
          [notch.half, rise],
          [0, -rise],
        ],
      },
      setLabel(tokens, {
        id: 'fc',
        visible: FC_SHOWN,
        text: 'FC',
        ...fc,
        align: 'right',
        colour: 'theme.accent',
      }),
    ],
  };
}

function drawnTrack(tokens: SetTokens, shape: ComboTrackShape): DrawnTrack {
  switch (shape.kind) {
    case 'plain':
      return plainTrack(tokens, shape);
    case 'blocks':
      return blocksTrack(tokens, shape);
    case 'lines':
      return linesTrack(tokens, shape);
    case 'slabs':
      return slabsTrack(tokens, shape);
    case 'paper':
      return paperTrack(tokens, shape);
    case 'bracket':
      return bracketTrack(tokens, shape);
    case 'cut':
      return cutTrack(tokens, shape);
  }
}

export function comboTrackSet(tokens: SetTokens, shape: ComboTrackShape): StylePackManifest {
  const { width, height } = boxAndPlace('combo').box;
  const { number } = shape;
  const { nodes, numberMarkColour, fillColour, rule } = drawnTrack(tokens, shape);
  const { breakFlash } = tokens.counters;
  const burst = typeof breakFlash === 'object' ? breakFlash : null;
  const flash = { keyframes: 'break', ...BREAK_FLASH };
  const numbers: StyleNode = {
    type: 'group',
    id: 'numbers',
    x: number.x,
    layout: { direction: 'row' },
    children: [
      {
        ...setText(tokens, {
          id: 'value',
          text: '{thousands(combo)}',
          y: number.y,
          size: tokens.ramp.primary,
          weight: tokens.primaryWeight,
          tabular: true,
        }),
        ...(breakFlash !== 'plate' ? { animations: [flash] } : {}),
      },
      setText(tokens, {
        id: 'mark',
        text: tokens.counters.comboMark,
        y: number.y + baselineDrop(tokens.ramp.primary, number.markSize),
        size: number.markSize,
        weight: tokens.numberWeight,
        colour: numberMarkColour,
      }),
    ],
  };
  return setManifest(
    tokens,
    'combo',
    {
      description:
        'The combo over a track as long as the full combo, with a mark at the highest combo and FC while there is no miss.',
      ...boxAndPlace('combo'),
      params: [
        { key: 'notch', kind: 'boolean', label: 'Best notch', default: true },
        { key: 'fcTag', kind: 'boolean', label: 'FC tag', default: true },
      ],
      keyframes: {
        ...breakKeyframes(tokens),
        ...(fillColour === null
          ? {}
          : {
              'break-fill': {
                '0%': { fill: tokens.counters.breakColour },
                '100%': { fill: fillColour },
              },
            }),
        ...(burst === null ? {} : burstKeyframes(burst)),
      },
      root: [
        // A plate that flashes in the colour of a break is a chip while it does.
        ((known: StyleNode) => (breakFlash === 'plate' ? onChip(known, WHILE_FLASHING) : known))({
          type: 'group',
          id: 'known',
          visible: READY,
          width: 'box.width',
          height: 'box.height',
          children: [
            ...counterBacking(tokens, {
              side: 'left',
              width,
              height,
              ...(breakFlash === 'plate' ? { plate: { animations: [flash] } } : {}),
              ...(rule === undefined ? {} : { rule }),
            }),
            // The numbers' shake moves a group of its own: the keyframes set its x from 0.
            burst === null
              ? numbers
              : {
                  type: 'group',
                  id: 'shake',
                  animations: [shakeAnimation(burst)],
                  children: [numbers],
                },
            { type: 'group', id: 'length', visible: LENGTH_KNOWN, children: nodes },
            ...(burst === null
              ? []
              : [burstFrame(burst, { width, height }, tokens.counters.breakColour)]),
          ],
        }),
      ],
    },
    { id: 'track', name: 'Combo track' },
  );
}
