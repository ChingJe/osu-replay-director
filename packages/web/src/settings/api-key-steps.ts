/**
 * The steps to an osu! API key as an animated sketch: the SVG at a time, in the colours given.
 * Imports nothing and touches no DOM: the manual site draws with this file too.
 */

/** CSS colours, as an SVG attribute takes them: `#rrggbb`, or a `var(...)` that follows a theme. */
export interface KeyStepsColours {
  /** Behind everything, and in the text fields. */
  readonly ground: string;
  /** The website's window. */
  readonly panel: string;
  /** A dialog over it. */
  readonly raised: string;
  readonly line: string;
  readonly text: string;
  readonly textSoft: string;
  /** The bars that stand for text of the page. */
  readonly bar: string;
  readonly fill: string;
  readonly fillHot: string;
  readonly onFill: string;
  readonly accent: string;
  /** Behind the menu entry under the pointer. */
  readonly highlight: string;
  readonly success: string;
}

export const KEY_STEP_MS = 3400;

export const KEY_STEP_CAPTIONS = [
  'Click your picture, then Settings',
  'Under OAuth, press New OAuth Application',
  'Type any name and press Register application',
  'Press Show client secret and copy both',
  'Paste the id and the secret here',
] as const;

export const KEY_STEPS_LENGTH_MS = KEY_STEP_MS * KEY_STEP_CAPTIONS.length;

const KEY_STEPS_SIZE = { width: 440, height: 240 } as const;

/** The step (from 0) shown at `timeMs`. */
export function keyStepAt(timeMs: number): number {
  return Math.min(KEY_STEP_CAPTIONS.length - 1, Math.max(0, Math.floor(timeMs / KEY_STEP_MS)));
}

/** The moment of a step that shows it as a still picture: all of it done, nothing fading. */
export function keyStepStillMs(step: number): number {
  return (step + 0.9) * KEY_STEP_MS;
}

const CLIENT_ID = '12345';
const SECRET = 'example-secret';
const HIDDEN_SECRET = '••••••••';
const APP_NAME = 'my video tool';

const clamp = (x: number): number => Math.max(0, Math.min(1, x));
const ease = (x: number): number => clamp(x) ** 2 * (3 - 2 * clamp(x));
const mix = (from: number, to: number, share: number): number => from + (to - from) * share;
const n = (x: number): string => String(Math.round(x * 100) / 100);

/** Whether `p` is inside a stretch of the step. */
const within = (p: number, from: number, to: number): boolean => p > from && p < to;

interface TextLook {
  readonly size?: number;
  readonly colour?: string;
  readonly weight?: number;
  readonly anchor?: 'middle';
}

/** Draws in one set of colours. */
class Sketch {
  readonly c: KeyStepsColours;

  constructor(colours: KeyStepsColours) {
    this.c = colours;
  }

  rect(x: number, y: number, width: number, height: number, fill: string, stroke = ''): string {
    const line = stroke === '' ? '' : ` stroke="${stroke}"`;
    return `<rect x="${n(x)}" y="${n(y)}" width="${n(width)}" height="${n(height)}" fill="${fill}"${line}/>`;
  }

  text(x: number, y: number, value: string, look: TextLook = {}): string {
    const { size = 11, colour = this.c.text, weight = 500, anchor } = look;
    const middle = anchor === undefined ? '' : ` text-anchor="${anchor}"`;
    return `<text x="${n(x)}" y="${n(y)}" font-size="${size}" font-weight="${weight}" fill="${colour}"${middle}>${value}</text>`;
  }

  bar(x: number, y: number, width: number): string {
    return this.rect(x, y, width, 6, this.c.bar);
  }

  button(x: number, y: number, width: number, label: string, hot: boolean): string {
    return (
      this.rect(x, y, width, 24, hot ? this.c.fillHot : this.c.fill) +
      this.text(x + width / 2, y + 16, label, {
        colour: this.c.onFill,
        weight: 600,
        anchor: 'middle',
      })
    );
  }

  field(x: number, y: number, width: number, label: string, value: string, active = false): string {
    return (
      this.text(x, y - 5, label, { size: 10, colour: this.c.textSoft }) +
      this.rect(x, y, width, 24, this.c.ground, active ? this.c.accent : this.c.line) +
      (value === '' ? '' : this.text(x + 8, y + 16, value))
    );
  }

  pointer(x: number, y: number, pressed: boolean): string {
    const ring = `<circle cx="${n(x)}" cy="${n(y)}" r="9" fill="none" stroke="${this.c.accent}" stroke-width="2"/>`;
    return `<path transform="translate(${n(x)} ${n(y)})${pressed ? ' scale(0.88)' : ''}" d="M0 0v17l4.5-4 3 7 3-1.3-3-6.7h6z" fill="#ffffff" stroke="#0c0c0e"/>${pressed ? ring : ''}`;
  }

  /** The website's window; what is inside is cut at its edge. */
  website(inside: string): string {
    const dots = [32, 43, 54].map((x) => `<circle cx="${x}" cy="27" r="3" fill="${this.c.bar}"/>`);
    return (
      this.rect(20, 16, 400, 208, this.c.panel, this.c.line) +
      `<path d="M20 38h400" stroke="${this.c.line}"/>${dots.join('')}` +
      this.rect(76, 21, 200, 12, this.c.ground) +
      this.text(82, 30.5, 'osu! website', { size: 9, colour: this.c.textSoft }) +
      `<svg x="21" y="39" width="398" height="184" viewBox="21 39 398 184">${inside}</svg>`
    );
  }

  /** The account settings, scrolled up by `scrolled`, with the OAuth part at the end. */
  accountPage(scrolled: number, hot: boolean): string {
    const rows = [88, 130, 172].map(
      (y, i) =>
        this.bar(40, y, 70 + i * 12) + this.bar(170, y, 200 - i * 30) + this.bar(170, y + 14, 140),
    );
    return (
      `<g transform="translate(0 ${n(-scrolled)})">` +
      this.text(40, 64, 'Account settings', { size: 15, weight: 600 }) +
      rows.join('') +
      this.text(40, 256, 'OAuth', { size: 13, weight: 600 }) +
      this.button(170, 240, 170, 'New OAuth Application', hot) +
      '</g>'
    );
  }

  /** A dialog of the website over its account settings. */
  dialog(title: string, inside: string): string {
    return this.website(
      `<g opacity="0.3">${this.accountPage(SCROLLED, false)}</g>` +
        this.rect(90, 46, 260, 170, this.c.raised, this.c.line) +
        this.text(106, 68, title, { size: 12.5, weight: 600 }) +
        inside,
    );
  }
}

/** How far the account settings are scrolled to show the OAuth part. */
const SCROLLED = 150;

type DrawStep = (s: Sketch, p: number) => string;

const openSettings: DrawStep = (s, p) => {
  const toPicture = ease(p / 0.3);
  const toEntry = ease((p - 0.46) / 0.26);
  const open = p > 0.38;
  const entries = ['My Profile', 'Friends', 'Settings', 'Sign Out'].map((label, i) => {
    const wanted = label === 'Settings';
    return (
      (wanted && p > 0.68 ? s.rect(300, 138, 104, 22, s.c.highlight) : '') +
      s.text(310, 103 + i * 25, label, {
        colour: wanted ? s.c.text : s.c.textSoft,
        weight: wanted ? 600 : 500,
      })
    );
  });
  return (
    s.website(
      [40, 84, 128].map((x) => s.bar(x, 58, 32)).join('') +
        `<circle cx="388" cy="61" r="12" fill="${s.c.accent}" stroke="${s.c.text}" stroke-width="1.5"/>` +
        `<path d="M21 84h398" stroke="${s.c.line}"/>` +
        s.bar(40, 104, 150) +
        s.bar(40, 120, 210) +
        s.bar(40, 136, 180) +
        (open ? s.rect(296, 80, 112, 112, s.c.raised, s.c.line) + entries.join('') : ''),
    ) +
    s.pointer(
      open ? mix(388, 352, toEntry) : mix(300, 388, toPicture),
      open ? mix(62, 150, toEntry) : mix(170, 62, toPicture),
      within(p, 0.3, 0.4) || within(p, 0.8, 0.93),
    )
  );
};

const newApplication: DrawStep = (s, p) => {
  const move = ease((p - 0.44) / 0.26);
  return (
    s.website(s.accountPage(SCROLLED * ease((p - 0.06) / 0.36), p > 0.68)) +
    s.pointer(mix(360, 255, move), mix(180, 103, move), within(p, 0.76, 0.93))
  );
};

const registerApplication: DrawStep = (s, p) => {
  const typing = p < 0.55;
  const typed = APP_NAME.slice(0, Math.round(APP_NAME.length * clamp((p - 0.08) / 0.4)));
  const move = ease((p - 0.55) / 0.22);
  return (
    s.dialog(
      'Register a new OAuth application',
      s.field(106, 92, 228, 'Application Name', typed + (typing ? '|' : ''), typing) +
        s.field(106, 140, 228, 'Application Callback URLs', '') +
        s.text(114, 156, 'leave empty', { colour: s.c.textSoft }) +
        s.button(145, 180, 150, 'Register application', p > 0.76),
    ) + s.pointer(mix(330, 220, move), mix(128, 194, move), within(p, 0.8, 0.93))
  );
};

const copyBoth: DrawStep = (s, p) => {
  const move = ease(p / 0.26);
  const seen = p > 0.38;
  const field = (y: number, label: string, value: string, selected: boolean, width: number) =>
    s.field(106, y, 228, label, '') +
    (selected ? s.rect(111, y + 3.5, width, 17, s.c.fill) : '') +
    s.text(114, y + 16, value, { colour: selected ? s.c.onFill : s.c.text });
  return (
    s.dialog(
      APP_NAME,
      field(92, 'Client ID', CLIENT_ID, within(p, 0.55, 0.75), 42) +
        field(140, 'Client Secret', seen ? SECRET : HIDDEN_SECRET, p > 0.75, 95) +
        s.button(145, 180, 150, 'Show client secret', within(p, 0.24, 0.4)),
    ) + s.pointer(mix(330, 220, move), mix(120, 194, move), within(p, 0.28, 0.4))
  );
};

const pasteBoth: DrawStep = (s, p) => {
  const id = ease((p - 0.12) / 0.26);
  const secret = ease((p - 0.44) / 0.26);
  const flying = (share: number, y: number, value: string): string =>
    share > 0 && share < 1
      ? s.rect(mix(34, 258, share), y, 110, 24, s.c.raised, s.c.accent) +
        s.text(mix(42, 266, share), y + 16, value)
      : '';
  return (
    s.rect(14, 30, 170, 180, s.c.panel, s.c.line) +
    s.text(26, 54, 'osu! website', { size: 12, weight: 600 }) +
    s.field(26, 86, 146, 'Client ID', CLIENT_ID) +
    s.field(26, 138, 146, 'Client Secret', HIDDEN_SECRET) +
    `<path d="M196 120h34M222 112l9 8-9 8" fill="none" stroke="${s.c.accent}" stroke-width="2"/>` +
    s.rect(244, 30, 182, 180, s.c.panel, s.c.accent) +
    s.text(256, 54, 'osu-replay-director', { size: 12, weight: 600 }) +
    s.field(256, 86, 158, 'Client ID', id >= 1 ? CLIENT_ID : '') +
    s.field(256, 138, 158, 'Client Secret', secret >= 1 ? HIDDEN_SECRET : '') +
    (p > 0.78
      ? `<path d="M258 190l5 5 9-10" fill="none" stroke="${s.c.success}" stroke-width="2.5"/>` +
        s.text(278, 194, 'Connected', { size: 12, colour: s.c.success, weight: 600 })
      : '') +
    flying(id, 86, CLIENT_ID) +
    flying(secret, 138, HIDDEN_SECRET)
  );
};

const STEPS: readonly DrawStep[] = [
  openSettings,
  newApplication,
  registerApplication,
  copyBoth,
  pasteBoth,
];

/** The sketch at `timeMs` (0 to `KEY_STEPS_LENGTH_MS`) as an `<svg>`, hidden from screen readers: the caption says the step. */
export function drawKeySteps(timeMs: number, colours: KeyStepsColours): string {
  const step = keyStepAt(timeMs);
  const sketch = new Sketch(colours);
  const { width, height } = KEY_STEPS_SIZE;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" aria-hidden="true">` +
    sketch.rect(0, 0, width, height, colours.ground) +
    STEPS[step]!(sketch, timeMs / KEY_STEP_MS - step) +
    '</svg>'
  );
}
