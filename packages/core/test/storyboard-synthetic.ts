/**
 * A made-up storyboard of any size, the same for the same seed: sprites and animations in every
 * layer and origin, every command kind with and without its optional fields, loops, triggers,
 * samples, variables and comments, and now and then a line the decoder has to skip or read in an
 * unusual way (a malformed or out-of-range number, an unknown section, an old event). The decoder
 * tests compare what it decodes to; the storyboard benchmark decodes a large one.
 */

/** A small seeded generator (mulberry32): the same seed gives the same numbers on every machine. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LAYERS = ['Background', 'Fail', 'Pass', 'Foreground', 'Overlay', '0', '3', '7'];
const ORIGINS = [
  'TopLeft',
  'Centre',
  'CentreLeft',
  'TopRight',
  'BottomCentre',
  'TopCentre',
  'Custom',
  'CentreRight',
  'BottomLeft',
  'BottomRight',
  '1',
  '12',
];
const PICTURES = ['sb/dot.png', 'sb/star.png', 'sb\\\\glow.png', '"sb/bar wide.png"', 'sb/p.jpg'];
const TRIGGERS = ['Passing', 'Failing', 'HitSoundClap', 'HitSoundWhistle1', 'HitObjectHit'];

/** Lines the decoder skips or reads in an unusual way, put in now and then. */
const ODD_LINES: readonly (string | readonly string[])[] = [
  ' F,0,100,200,abc,1',
  ' F,0,100,200,1e3,.5',
  ' S,0,100,200,5.,-0',
  ' R,0,100,200,Infinity,-infinity',
  ' M,0,100,200,99999999999,0',
  ' MX,0, 100 ,200,\t3\t',
  ' Q,0,100,200,1',
  ' C,0,100,200,255,128',
  ' P,0,100,200,Z',
  ' P,0,100,100,H',
  ' V,0,300,100,1,2',
  ' F,1.5,100,200,0,1',
  ' L,10',
  ' T,HitSound',
  '__F,0,100,,0,1',
  'Sprite,Pass,Centre,"x.png",320,240 // a comment after the line',
  'Sprite,Foreground,Nowhere,"x.png",0,0',
  'Sprite,Foreground,Centre,"x.png",200000,0',
  'Video,0,"intro.mp4"',
  'Video,500,"old.jpg"',
  '0,0,"bg.jpg",0,0',
  'Break,100,200',
  '3,100,255,255,255',
  // A sprite in a section that is not known is not read; a section given by number is.
  ['[Unknown]', 'Sprite,Pass,Centre,"inside unknown section.png",0,0', ' F,0,0,10,1', '[4]'],
  '[4]',
  // In [Metadata] a `//` does not start a comment, so a header with one after it is no header
  // there, and the sprite under it is not read either.
  [
    '[Metadata]',
    'Title:Not // a comment',
    '[Events] // still in metadata',
    'Sprite,Pass,Centre,"inside metadata.png",0,0',
    '[Events]',
  ],
  // White space that is not ASCII is cut from the end of a line too.
  'Sprite,Foreground,Centre,"sb/dot.png",320,240　',
  ' F,0,100,200,0,1　',
  '// a whole-line comment',
  '',
  '   ',
];

export interface SyntheticOptions {
  /** About how many lines the storyboard has. */
  readonly lines: number;
  readonly seed: number;
  /** The first line's format version (old versions convert an animation's frame delay). */
  readonly formatVersion?: number;
  /** The share of lines that are unusual (0 to 1). */
  readonly oddShare?: number;
}

/** The text of a made-up `.osb` (or `.osu` storyboard) of about `options.lines` lines. */
export function syntheticStoryboard(options: SyntheticOptions): string {
  const next = random(options.seed);
  const int = (below: number): number => Math.floor(next() * below);
  const pick = <T>(list: readonly T[]): T => list[int(list.length)]!;
  const chance = (share: number): boolean => next() < share;
  const oddShare = options.oddShare ?? 0.01;
  /**
   * A number as a storyboard tool writes it: mostly whole or with a short fraction, sometimes with
   * many digits or an exponent.
   */
  const number = (below: number, offset = 0): string => {
    const value = int(below) + offset;
    const kind = next();
    if (kind < 0.6) return String(value);
    if (kind < 0.85) return (value + int(1000) / 1000).toFixed(chance(0.5) ? 1 : 3);
    if (kind < 0.95) return (value + next()).toFixed(6);
    if (kind < 0.98) return (value + next()).toFixed(13);
    return `${value}.${int(1000)}e-1`;
  };
  /** A time in ms: whole, now and then with a fraction. */
  const at = (time: number): string => (chance(0.05) ? `${time}.${int(10000)}` : String(time));

  const out: string[] = [];
  out.push(`osu file format v${options.formatVersion ?? 14}`, '');
  out.push('[General]', 'UseSkinSprites: 0', 'WidescreenStoryboard: 1', '');
  out.push('[Variables]', '$c=Centre', '$fg=Foreground', '$p="sb/var.png"', '$half=0.5', '');
  out.push('[Events]', '//Background and Video events', '//Storyboard Layer 0 (Background)');

  const commandLine = (indent: string, time: number): string => {
    const easing = chance(0.8) ? 0 : int(35);
    const length = chance(0.15) ? 0 : int(2000) + 1;
    const end = length === 0 && chance(0.6) ? '' : at(time + length);
    const head = `${easing},${at(time)},${end}`;
    const instant = chance(0.2);
    switch (int(11)) {
      case 0:
      case 1:
        return `${indent}F,${head},${instant ? number(2) : `${number(2)},${number(2)}`}`;
      case 2:
        return `${indent}S,${head},${number(3)},${number(3)}`;
      case 3:
        return `${indent}V,${head},${number(3)},${number(3)}${instant ? '' : `,${number(3)},${number(3)}`}`;
      case 4:
        return `${indent}R,${head},${number(7, -3)},${number(7, -3)}`;
      case 5:
      case 6:
        return `${indent}M,${head},${number(854, -107)},${number(480)}${instant ? '' : `,${number(854, -107)},${number(480)}`}`;
      case 7:
        return `${indent}${chance(0.5) ? 'MX' : 'MY'},${head},${number(640)},${number(640)}`;
      case 8:
        return `${indent}C,${head},${int(256)},${int(256)},${int(256)}${instant ? '' : `,${int(256)},${int(256)},${int(256)}`}`;
      case 9:
        return `${indent}P,${head},${pick(['A', 'H', 'V'])}`;
      default:
        return `${indent}F,${head},$half`;
    }
  };

  while (out.length < options.lines) {
    if (chance(oddShare)) {
      const odd = pick(ODD_LINES);
      if (typeof odd === 'string') out.push(odd);
      else out.push(...odd);
      continue;
    }
    if (chance(0.01)) {
      out.push(`Sample,${at(int(200000))},${pick(LAYERS)},"sfx/hit${int(5)}.wav",${int(101)}`);
      continue;
    }
    const layer = chance(0.1) ? '$fg' : pick(LAYERS);
    const origin = chance(0.1) ? '$c' : pick(ORIGINS);
    const picture = chance(0.05) ? '$p' : pick(PICTURES);
    const position = `${number(640)},${number(480)}`;
    if (chance(0.15)) {
      const loop = chance(0.2) ? 'LoopOnce' : chance(0.5) ? 'LoopForever' : String(int(3));
      out.push(
        `Animation,${layer},${origin},${picture},${position},${int(12)},${number(200, 1)},${loop}`,
      );
    } else {
      out.push(`Sprite,${layer},${origin},${picture},${position}`);
    }
    let time = int(200000) - 1000;
    const commands = int(30);
    for (let i = 0; i < commands; i++) {
      time += int(500);
      const indent = chance(0.05) ? '_' : ' ';
      if (chance(0.06)) {
        out.push(`${indent}L,${at(time)},${int(8)}`);
        let inner = 0;
        for (let k = int(5) + 1; k > 0; k--) {
          inner += int(300);
          out.push(commandLine(chance(0.1) ? '__' : '  ', inner));
        }
      } else if (chance(0.03)) {
        const window = chance(0.5)
          ? `,${at(time)},${at(time + int(10000))}${chance(0.5) ? `,${int(3)}` : ''}`
          : '';
        out.push(`${indent}T,${pick(TRIGGERS)}${window}`);
        for (let k = int(3) + 1; k > 0; k--) out.push(commandLine('  ', int(1000)));
      } else {
        const tie = chance(0.03);
        if (tie) {
          // Commands of one property with the same start and end, and one that starts earlier
          // than those before it: they are put in order as the game does.
          const kind = pick(['F', 'MX', 'S']);
          out.push(`${indent}${kind},0,${time},${time + 100},${number(2)},${number(2)}`);
          out.push(`${indent}${kind},1,${time},${time + 100},${number(2)},${number(2)}`);
          out.push(`${indent}${kind},2,${time},${time + 100},${number(2)}`);
          out.push(commandLine(indent, Math.max(0, time - int(3000))));
        } else {
          out.push(commandLine(indent, time));
        }
      }
    }
  }
  return out.join(chance(0.5) ? '\n' : '\r\n');
}
