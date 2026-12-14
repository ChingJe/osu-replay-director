import type { Page } from 'playwright';

/**
 * A token's colour as the page shows it now, as `rgb(r, g, b)` (or `rgba(...)`): the tokens are
 * written for both modes (`light-dark()`), which the browser resolves only where an element uses
 * them, so the value is read through a probe element in the root that uses it as its colour.
 */
export function tokenColour(page: Page, name: string): Promise<string> {
  return page.evaluate((property) => {
    const probe = document.createElement('span');
    probe.style.color = `var(${property})`;
    document.documentElement.append(probe);
    const colour = getComputedStyle(probe).color;
    probe.remove();
    return colour;
  }, name);
}

/** `#rrggbb` for an `rgb(r, g, b)` colour. */
export function hexOf(colour: string): string {
  const match = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(colour);
  if (!match) throw new Error(`Not an opaque rgb colour: ${colour}`);
  return `#${[1, 2, 3].map((at) => Number(match[at]).toString(16).padStart(2, '0')).join('')}`;
}
