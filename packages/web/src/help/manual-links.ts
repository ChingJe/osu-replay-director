/**
 * Where the online manual explains each help topic. `site/help-links.json` names, for a topic, the
 * page and heading of the manual site that covers it; a topic it does not list goes to the page of
 * its chapter. The addresses are https links, which the desktop shell opens in the browser.
 */

import helpLinks from '../../../../site/help-links.json' with { type: 'json' };
import type { HelpScreen } from '../keys/shortcuts.ts';

/**
 * Where the manual site is published: the repository's GitHub Pages address, ending with a slash.
 * The same name is set in `site/.vitepress/site-config.ts`; `manual-links.test.ts` checks that the
 * two agree.
 */
export const MANUAL_SITE_URL = 'https://chingje.github.io/osu-replay-director/';

interface HelpLinks {
  readonly chapters: Readonly<Record<string, string>>;
  readonly topics: Readonly<Record<string, string>>;
}

const LINKS: HelpLinks = helpLinks;

/** The manual site's `page` or `page#heading` that explains topic `id` of chapter `screen`. */
export function manualPage(id: string, screen: HelpScreen): string {
  const link = LINKS.topics[id] ?? LINKS.chapters[screen];
  if (link === undefined) throw new Error(`Help topic "${id}" has no page in the online manual.`);
  return link;
}

/** The address of the online manual's explanation of topic `id` of chapter `screen`. */
export function manualUrl(id: string, screen: HelpScreen): string {
  return new URL(manualPage(id, screen), MANUAL_SITE_URL).href;
}
