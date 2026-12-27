/**
 * Constants of the user manual site. The site is published at
 * `https://<owner>.github.io/<repo>/`, so every address inside it starts with the repository's
 * name; change `REPO_NAME` (and nothing else) if the repository is renamed.
 */

export const REPO_OWNER = 'ChingJe';
export const REPO_NAME = 'osu-replay-director';

/** The repository's address, for links from the site to files that live there. */
export const REPO_URL = `https://github.com/${REPO_OWNER}/${REPO_NAME}`;

/** The path the site is served under (leading and trailing slash). */
export const SITE_BASE = `/${REPO_NAME}/`;

/** The site's address, for the sitemap and for links that are read elsewhere. */
export const SITE_URL = `https://${REPO_OWNER.toLowerCase()}.github.io${SITE_BASE}`;
