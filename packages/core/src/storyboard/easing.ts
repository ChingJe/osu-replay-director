/**
 * The easing functions a storyboard command can name (0 to 35), ported from osu!framework's
 * `DefaultEasingFunction` (MIT license; see THIRD_PARTY_NOTICES.md). Each function maps the
 * progress of a command, 0 to 1, to the share of the way from its start value to its end value;
 * the elastic, back and bounce curves leave the 0 to 1 range on purpose. A number outside 0 to 35
 * is the linear easing, as in the framework.
 *
 * The statements follow the framework's one by one, so that the floating point results are the
 * same: C#'s `--time * time * time + 1` decrements first, so it is `(time - 1)³ + 1`.
 */

/** The names of the easings in the order of their numbers. */
export const EASING_NAMES = [
  'None',
  'Out',
  'In',
  'InQuad',
  'OutQuad',
  'InOutQuad',
  'InCubic',
  'OutCubic',
  'InOutCubic',
  'InQuart',
  'OutQuart',
  'InOutQuart',
  'InQuint',
  'OutQuint',
  'InOutQuint',
  'InSine',
  'OutSine',
  'InOutSine',
  'InExpo',
  'OutExpo',
  'InOutExpo',
  'InCirc',
  'OutCirc',
  'InOutCirc',
  'InElastic',
  'OutElastic',
  'OutElasticHalf',
  'OutElasticQuarter',
  'InOutElastic',
  'InBack',
  'OutBack',
  'InOutBack',
  'InBounce',
  'OutBounce',
  'InOutBounce',
  'OutPow10',
] as const;

const ELASTIC_CONST = (2 * Math.PI) / 0.3;
const ELASTIC_CONST2 = 0.3 / 4;
const BACK_CONST = 1.70158;
const BACK_CONST2 = BACK_CONST * 1.525;
const BOUNCE_CONST = 1 / 2.75;

// Constants that make the expo and elastic curves start at 0 and end at 1.
const EXPO_OFFSET = 2 ** -10;
const ELASTIC_OFFSET_FULL = 2 ** -11;
const ELASTIC_OFFSET_HALF = 2 ** -10 * Math.sin((0.5 - ELASTIC_CONST2) * ELASTIC_CONST);
const ELASTIC_OFFSET_QUARTER = 2 ** -10 * Math.sin((0.25 - ELASTIC_CONST2) * ELASTIC_CONST);
const IN_OUT_ELASTIC_OFFSET =
  2 ** -10 * Math.sin(((1 - ELASTIC_CONST2 * 1.5) * ELASTIC_CONST) / 1.5);

function outBounce(input: number): number {
  let time = input;
  if (time < BOUNCE_CONST) return 7.5625 * time * time;
  if (time < 2 * BOUNCE_CONST) {
    time -= 1.5 * BOUNCE_CONST;
    return 7.5625 * time * time + 0.75;
  }
  if (time < 2.5 * BOUNCE_CONST) {
    time -= 2.25 * BOUNCE_CONST;
    return 7.5625 * time * time + 0.9375;
  }
  time -= 2.625 * BOUNCE_CONST;
  return 7.5625 * time * time + 0.984375;
}

/** The share of the way at progress `input` of the easing numbered `easing`. */
export function applyEasing(easing: number, input: number): number {
  let time = input;
  switch (easing) {
    case 2: // In
    case 3: // InQuad
      return time * time;
    case 1: // Out
    case 4: // OutQuad
      return time * (2 - time);
    case 5: // InOutQuad
      if (time < 0.5) return time * time * 2;
      time -= 1;
      return time * time * -2 + 1;
    case 6: // InCubic
      return time * time * time;
    case 7: // OutCubic
      time -= 1;
      return time * time * time + 1;
    case 8: // InOutCubic
      if (time < 0.5) return time * time * time * 4;
      time -= 1;
      return time * time * time * 4 + 1;
    case 9: // InQuart
      return time * time * time * time;
    case 10: // OutQuart
      time -= 1;
      return 1 - time * time * time * time;
    case 11: // InOutQuart
      if (time < 0.5) return time * time * time * time * 8;
      time -= 1;
      return time * time * time * time * -8 + 1;
    case 12: // InQuint
      return time * time * time * time * time;
    case 13: // OutQuint
      time -= 1;
      return time * time * time * time * time + 1;
    case 14: // InOutQuint
      if (time < 0.5) return time * time * time * time * time * 16;
      time -= 1;
      return time * time * time * time * time * 16 + 1;
    case 15: // InSine
      return 1 - Math.cos(time * Math.PI * 0.5);
    case 16: // OutSine
      return Math.sin(time * Math.PI * 0.5);
    case 17: // InOutSine
      return 0.5 - 0.5 * Math.cos(Math.PI * time);
    case 18: // InExpo
      return 2 ** (10 * (time - 1)) + EXPO_OFFSET * (time - 1);
    case 19: // OutExpo
      return -(2 ** (-10 * time)) + 1 + EXPO_OFFSET * time;
    case 20: // InOutExpo
      if (time < 0.5) return 0.5 * (2 ** (20 * time - 10) + EXPO_OFFSET * (2 * time - 1));
      return 1 - 0.5 * (2 ** (-20 * time + 10) + EXPO_OFFSET * (-2 * time + 1));
    case 21: // InCirc
      return 1 - Math.sqrt(1 - time * time);
    case 22: // OutCirc
      time -= 1;
      return Math.sqrt(1 - time * time);
    case 23: // InOutCirc
      time *= 2;
      if (time < 1) return 0.5 - 0.5 * Math.sqrt(1 - time * time);
      time -= 2;
      return 0.5 * Math.sqrt(1 - time * time) + 0.5;
    case 24: // InElastic
      return (
        -(2 ** (-10 + 10 * time)) * Math.sin((1 - ELASTIC_CONST2 - time) * ELASTIC_CONST) +
        ELASTIC_OFFSET_FULL * (1 - time)
      );
    case 25: // OutElastic
      return (
        2 ** (-10 * time) * Math.sin((time - ELASTIC_CONST2) * ELASTIC_CONST) +
        1 -
        ELASTIC_OFFSET_FULL * time
      );
    case 26: // OutElasticHalf
      return (
        2 ** (-10 * time) * Math.sin((0.5 * time - ELASTIC_CONST2) * ELASTIC_CONST) +
        1 -
        ELASTIC_OFFSET_HALF * time
      );
    case 27: // OutElasticQuarter
      return (
        2 ** (-10 * time) * Math.sin((0.25 * time - ELASTIC_CONST2) * ELASTIC_CONST) +
        1 -
        ELASTIC_OFFSET_QUARTER * time
      );
    case 28: // InOutElastic
      time *= 2;
      if (time < 1) {
        return (
          -0.5 *
          (2 ** (-10 + 10 * time) *
            Math.sin(((1 - ELASTIC_CONST2 * 1.5 - time) * ELASTIC_CONST) / 1.5) -
            IN_OUT_ELASTIC_OFFSET * (1 - time))
        );
      }
      time -= 1;
      return (
        0.5 *
          (2 ** (-10 * time) * Math.sin(((time - ELASTIC_CONST2 * 1.5) * ELASTIC_CONST) / 1.5) -
            IN_OUT_ELASTIC_OFFSET * time) +
        1
      );
    case 29: // InBack
      return time * time * ((BACK_CONST + 1) * time - BACK_CONST);
    case 30: // OutBack
      time -= 1;
      return time * time * ((BACK_CONST + 1) * time + BACK_CONST) + 1;
    case 31: // InOutBack
      time *= 2;
      if (time < 1) return 0.5 * time * time * ((BACK_CONST2 + 1) * time - BACK_CONST2);
      time -= 2;
      return 0.5 * (time * time * ((BACK_CONST2 + 1) * time + BACK_CONST2) + 2);
    case 32: // InBounce
      time = 1 - time;
      if (time < BOUNCE_CONST) return 1 - 7.5625 * time * time;
      if (time < 2 * BOUNCE_CONST) {
        time -= 1.5 * BOUNCE_CONST;
        return 1 - (7.5625 * time * time + 0.75);
      }
      if (time < 2.5 * BOUNCE_CONST) {
        time -= 2.25 * BOUNCE_CONST;
        return 1 - (7.5625 * time * time + 0.9375);
      }
      time -= 2.625 * BOUNCE_CONST;
      return 1 - (7.5625 * time * time + 0.984375);
    case 33: // OutBounce
      return outBounce(time);
    case 34: // InOutBounce
      if (time < 0.5) return 0.5 - 0.5 * outBounce(1 - time * 2);
      return outBounce((time - 0.5) * 2) * 0.5 + 0.5;
    case 35: // OutPow10
      time -= 1;
      return time * time ** 10 + 1;
    default: // None, and numbers the framework has no easing for
      return time;
  }
}
