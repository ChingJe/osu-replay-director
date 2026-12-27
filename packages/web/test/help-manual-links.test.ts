/** The addresses of the online manual that the in-app help opens. */
import { describe, expect, it } from 'vitest';
import { REPO_NAME, REPO_OWNER, SITE_BASE } from '../../../site/.vitepress/site-config.ts';
import { MANUAL_SITE_URL, manualUrl } from '../src/help/manual-links.ts';
import { HELP_TOPICS } from '../src/help/topics.ts';

describe('the online manual addresses', () => {
  it('start from the address the site is published at', () => {
    // GitHub Pages serves a repository at <owner>.github.io/<repo>/, with the owner in lower case.
    expect(MANUAL_SITE_URL).toBe(`https://${REPO_OWNER.toLowerCase()}.github.io/${REPO_NAME}/`);
    expect(new URL(MANUAL_SITE_URL).pathname).toBe(SITE_BASE);
  });

  it('are https links to a page of the site, at a heading when the topic has one', () => {
    expect(manualUrl('sources', 'library')).toBe(`${MANUAL_SITE_URL}guide/library#sources`);
    // A topic without a link of its own goes to the page of its chapter.
    expect(manualUrl('manual', 'common')).toBe(`${MANUAL_SITE_URL}guide/playback`);
    for (const topic of HELP_TOPICS) {
      const url = new URL(manualUrl(topic.id, topic.screen));
      expect(url.protocol).toBe('https:');
      expect(url.href.startsWith(MANUAL_SITE_URL)).toBe(true);
    }
  });

  it('send the new export and thumbnail topics to their pages', () => {
    expect(manualUrl('export-video', 'player')).toBe(
      `${MANUAL_SITE_URL}guide/export#export-a-video`,
    );
    expect(manualUrl('thumbnail-editing', 'player')).toBe(
      `${MANUAL_SITE_URL}guide/thumbnail#make-a-thumbnail`,
    );
  });
});
