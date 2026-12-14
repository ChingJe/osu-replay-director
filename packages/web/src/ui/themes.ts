/**
 * The interface themes, the mode and the layout options, and the contract between them and the
 * stylesheets.
 *
 * Three independent layers, freely combined:
 * - a **theme** changes only the look (colours, fonts, radii, shadows, shear, selection and
 *   hover effects, motion): A (close to osu!lazer), B (a richer tool look) and C
 *   (a director's monitor). Each has a dark and a light set of colours.
 * - the **mode** is dark (the default), light, or the system's, which is resolved to one of the
 *   two. It picks between the two sets of colours of the theme, and nothing else.
 * - **layout options** change the arrangement: the list style (compact rows with a thumbnail,
 *   background banners, or a thumbnail grid), the side of the detail panel, and the arc of the
 *   banner list. The three list styles share the same data, virtual scrolling and keyboard
 *   handling; only how an item is drawn differs.
 *
 * Contract with the stylesheets:
 * - The choices are attributes of the document's root element (`<html>`), named in
 *   `APPEARANCE_ATTRIBUTES` (`appearance-prefs.ts`): `data-theme="a|b|c"`, `data-mode="dark|light"`
 *   (`system` is resolved before it gets there), `data-list-style="rows|banners|grid"`,
 *   `data-detail-side="left|right"` and `data-arc="on|off"`. They are always present once the
 *   page has started; stylesheets select on them (`:root[data-theme='a'] { ... }`,
 *   `:root[data-list-style='grid'] .library-list { ... }`).
 * - Each theme has one block `:root[data-theme='<id>'] { ... }` that defines every token of
 *   {@link THEME_TOKENS} (both kinds); that block is the token's one source. Theme B's block
 *   also serves a root without `data-theme`, and `ui/tokens.css` defines none of them. Every
 *   other token is in `ui/tokens.css`, and no other stylesheet writes a colour out (checked by
 *   the unit tests).
 * - A colour that differs between the modes is written once, as `light-dark(<light>, <dark>)`,
 *   in the same declaration; the browser picks by the `color-scheme` of the element that uses
 *   it. The root's is `dark` or, with `data-mode="light"`, `light`. The dark regions (the video
 *   and its surroundings, the thumbnail canvas, the covers with text on them) are the elements
 *   in the one selector list of `ui/tokens.css` that sets `color-scheme: dark`: inside them
 *   every token has its dark value, with no token declared again. What is not a colour and
 *   differs between the modes (see `ThemeToken.modes`) is declared again under
 *   `:root[data-mode='light']` (`tokens.css`) or the theme's light block. Components refer only to tokens, so their rules are the same for every
 *   theme; a theme's own decorations (theme C's frame corners, theme A's shear) are extra rules
 *   under its selector, kept few.
 * - Under `prefers-reduced-motion: reduce` every duration token is 0ms whatever the theme
 *   (the media query in `tokens.css` must out-rank the theme blocks).
 * - Text keeps WCAG AA contrast (4.5:1) on its surfaces in every theme.
 * - The page background (the selected beatmap's background, blurred and dimmed) is drawn by
 *   script into a downscaled canvas, not with `backdrop-filter`; its blur and dim are user
 *   settings per theme (`BackdropSettings` in `appearance-prefs.ts`). The dim reaches CSS as `--backdrop-dim`
 *   (0–1) on the root.
 */

/**
 * A CSS custom property every theme block defines. `existing` tokens were in `tokens.css`
 * before there were themes (each theme now gives its own value); `theme` tokens came with the
 * themes.
 */
export interface ThemeToken {
  readonly name: `--${string}`;
  readonly kind: 'existing' | 'theme';
  /**
   * How the token differs between the modes: `both` is written `light-dark(<light>, <dark>)`
   * (colours, and shadows and rings whose colours differ); `same` is one value in both modes;
   * `keyed` has the dark value in the theme's block and may have another in the theme's
   * light block (`:root[data-theme='x'][data-mode='light']`), for what is not a colour.
   */
  readonly modes: 'both' | 'same' | 'keyed';
  /** What it is for, and its unit or CSS type. */
  readonly role: string;
}

/** Every token a theme must define. */
export const THEME_TOKENS: readonly ThemeToken[] = Object.freeze([
  // Surfaces, borders and text (colours).
  {
    name: '--color-bg',
    modes: 'both',
    kind: 'existing',
    role: 'Page background behind everything',
  },
  { name: '--color-field', modes: 'both', kind: 'existing', role: 'Inputs and wells' },
  { name: '--color-surface-1', modes: 'both', kind: 'existing', role: 'Lowest raised surface' },
  { name: '--color-surface-2', modes: 'both', kind: 'existing', role: 'Raised surface' },
  {
    name: '--color-surface-3',
    modes: 'both',
    kind: 'existing',
    role: 'Higher surface, hovered controls',
  },
  {
    name: '--color-surface-4',
    modes: 'both',
    kind: 'existing',
    role: 'Highest surface, pressed controls',
  },
  {
    name: '--color-floating',
    modes: 'both',
    kind: 'existing',
    role: 'Ground of what floats over the page: menus, tooltips, toasts, popovers',
  },
  { name: '--color-border-subtle', modes: 'both', kind: 'existing', role: 'Dividers' },
  { name: '--color-border', modes: 'both', kind: 'existing', role: 'Control borders' },
  { name: '--color-border-strong', modes: 'both', kind: 'existing', role: 'Emphasised borders' },
  { name: '--color-text', modes: 'both', kind: 'existing', role: 'Primary text' },
  { name: '--color-text-2', modes: 'both', kind: 'existing', role: 'Secondary text' },
  {
    name: '--color-text-3',
    modes: 'both',
    kind: 'existing',
    role: 'Tertiary text (still AA on surfaces)',
  },
  // Accent.
  {
    name: '--color-accent',
    modes: 'both',
    kind: 'existing',
    role: 'Accent for text, icons and outlines',
  },
  { name: '--color-accent-hover', modes: 'both', kind: 'existing', role: 'Accent when hovered' },
  { name: '--color-accent-fill', modes: 'both', kind: 'existing', role: 'Primary button fill' },
  {
    name: '--color-accent-fill-hover',
    modes: 'both',
    kind: 'existing',
    role: 'Primary button fill, hovered',
  },
  {
    name: '--color-accent-fill-active',
    modes: 'both',
    kind: 'existing',
    role: 'Primary button fill, pressed',
  },
  {
    name: '--color-accent-soft',
    modes: 'both',
    kind: 'existing',
    role: 'Translucent accent background',
  },
  { name: '--color-accent-soft-hover', modes: 'both', kind: 'existing', role: 'The same, hovered' },
  { name: '--color-accent-border', modes: 'both', kind: 'existing', role: 'Accent border' },
  { name: '--color-focus', modes: 'both', kind: 'existing', role: 'Keyboard focus outline' },
  {
    name: '--focus-ring',
    modes: 'both',
    kind: 'existing',
    role: 'Keyboard focus ring (box-shadow)',
  },
  // Timeline.
  { name: '--color-timeline-track', modes: 'both', kind: 'existing', role: 'Timeline track' },
  {
    name: '--color-timeline-played',
    modes: 'both',
    kind: 'existing',
    role: 'Played part of the timeline',
  },
  // Shape.
  {
    name: '--radius-control',
    modes: 'same',
    kind: 'theme',
    role: 'Corner radius of buttons and inputs (px)',
  },
  {
    name: '--radius-panel',
    modes: 'same',
    kind: 'theme',
    role: 'Corner radius of panels, rows, cards (px)',
  },
  {
    name: '--shear',
    modes: 'same',
    kind: 'theme',
    role: 'Skew of sheared buttons and rows (angle; 0deg for none). Content is unskewed by the negated angle',
  },
  // Type.
  {
    name: '--font-display',
    modes: 'same',
    kind: 'theme',
    role: 'Font stack of titles (an open-source display face), ending in var(--font-ui)',
  },
  // Panels over the page background.
  {
    name: '--color-glass',
    modes: 'both',
    kind: 'theme',
    role: 'Translucent panel background over the backdrop',
  },
  {
    name: '--shadow-panel',
    modes: 'both',
    kind: 'theme',
    role: 'Shadow of panels (box-shadow; none allowed)',
  },
  // Lists and selection.
  {
    name: '--color-row',
    modes: 'both',
    kind: 'theme',
    role: 'Background of a list row (may be transparent)',
  },
  {
    name: '--color-selection',
    modes: 'both',
    kind: 'theme',
    role: 'Background of the selected item',
  },
  {
    name: '--selection-ring',
    modes: 'both',
    kind: 'theme',
    role: 'Outline or glow of the selected item (box-shadow)',
  },
  {
    name: '--color-hover-layer',
    modes: 'both',
    kind: 'theme',
    role: 'Layer drawn over a hovered item',
  },
  {
    name: '--hover-blend',
    modes: 'keyed',
    kind: 'theme',
    role: 'mix-blend-mode of the hover layer',
  },
  // Motion.
  { name: '--duration-hover-in', modes: 'same', kind: 'theme', role: 'Hover fade-in (time)' },
  { name: '--duration-hover-out', modes: 'same', kind: 'theme', role: 'Hover fade-out (time)' },
  {
    name: '--duration-emphasis',
    modes: 'same',
    kind: 'theme',
    role: 'Selection and panel transitions (time)',
  },
  { name: '--ease-emphasis', modes: 'same', kind: 'theme', role: 'Their easing (timing function)' },
  // Banner list.
  {
    name: '--banner-bleed',
    modes: 'same',
    kind: 'theme',
    role: 'How far banners extend past the list edge (px; 0 for none)',
  },
  {
    name: '--banner-offset',
    modes: 'same',
    kind: 'theme',
    role: 'Inset of unselected banners (px)',
  },
  {
    name: '--banner-gap',
    modes: 'same',
    kind: 'theme',
    role: 'Space between banners (px; negative overlaps them)',
  },
] as const satisfies readonly ThemeToken[]);
