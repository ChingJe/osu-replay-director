import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { HELP_TOPICS } from '../../packages/web/src/help/topics.ts';
import { ApiKeySteps } from '../../site/.vitepress/theme/api-key-steps.ts';

const GUIDE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site/guide');

describe('the steps to an osu! API key on the manual site', () => {
  it('are the first step as a still picture before any script runs', async () => {
    const html = await renderToString(createSSRApp(ApiKeySteps));
    expect(html).toContain('viewBox="0 0 440 240"');
    expect(html).toContain('>Sign Out<');
    expect(html).toContain('1. Click your picture, then Settings');
    expect(html).not.toContain('<button');
  });

  it('stand in Getting started, in the words of the wizard', () => {
    const page = readFileSync(path.join(GUIDE, 'getting-started.md'), 'utf8').replace(/\s+/g, ' ');
    expect(page).toContain('<ApiKeySteps />');
    for (const words of [
      '**Settings** on the website',
      'Under **OAuth**, press **New OAuth Application**. Any name will do; leave **Application Callback URLs** empty.',
      'Press **Show client secret** and copy the **Client ID** and the **Client Secret**.',
      'if you missed it, press **Reset client secret** there.',
    ])
      expect(page).toContain(words);
  });

  it('name no address to enter, on the site and in the help of the app', () => {
    for (const file of readdirSync(GUIDE)) {
      expect(readFileSync(path.join(GUIDE, file), 'utf8'), file).not.toContain('localhost');
    }
    for (const topic of HELP_TOPICS)
      expect(topic.body.join(' '), topic.id).not.toContain('localhost');
  });
});
