import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRenderer, createSSRApp, nextTick } from 'vue';
import type { App } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { HELP_TOPICS } from '../../packages/web/src/help/topics.ts';
import { ApiKeySteps } from '../../site/.vitepress/theme/api-key-steps.ts';
import theme from '../../site/.vitepress/theme/index.ts';

// The theme's own pages need a browser; only what the site adds to them is looked at here.
vi.mock('vitepress/theme', () => ({ default: {} }));
vi.mock('vitepress', () => ({ withBase: (link: string) => link }));

const GUIDE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../site/guide');

interface PageNode {
  readonly tag: string;
  text: string;
  readonly props: Record<string, unknown>;
  readonly children: PageNode[];
  parent: PageNode | null;
}

const node = (tag: string, text = ''): PageNode => ({
  tag,
  text,
  props: {},
  children: [],
  parent: null,
});

function take(child: PageNode): void {
  child.parent?.children.splice(child.parent.children.indexOf(child), 1);
  child.parent = null;
}

/** Mounts components as a browser does, into plain objects. */
const page = createRenderer<PageNode, PageNode>({
  createElement: (tag) => node(tag),
  createText: (text) => node('#text', text),
  createComment: (text) => node('#comment', text),
  setText: (target, text) => {
    target.text = text;
  },
  setElementText: (target, text) => {
    target.children.length = 0;
    target.text = text;
  },
  patchProp: (target, key, _, value) => {
    target.props[key] = value;
  },
  insert: (child, parent, before) => {
    take(child);
    child.parent = parent;
    const at = before == null ? -1 : parent.children.indexOf(before);
    parent.children.splice(at < 0 ? parent.children.length : at, 0, child);
  },
  remove: take,
  parentNode: (target) => target.parent,
  nextSibling: (target) =>
    target.parent?.children[target.parent.children.indexOf(target) + 1] ?? null,
});

function mount(reducedMotion = false) {
  const frames = new Map<number, (now: number) => void>();
  let ids = 0;
  vi.stubGlobal('requestAnimationFrame', (run: (now: number) => void) => {
    frames.set(++ids, run);
    return ids;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.stubGlobal('matchMedia', () => ({ matches: reducedMotion }));
  const tab = Object.assign(new EventTarget(), { hidden: false });
  vi.stubGlobal('document', tab);
  const root = node('root');
  const app = page.createApp(ApiKeySteps);
  app.mount(root);
  const all = (of: PageNode): PageNode[] => [of, ...of.children.flatMap(all)];
  return {
    app,
    frames,
    tab,
    button: (label: string): PageNode | undefined =>
      all(root).find(({ tag, props }) => tag === 'button' && props['aria-label'] === label),
    caption: (): string | undefined =>
      all(root).find(({ props }) => props.class === 'key-steps__caption')?.text,
    async frame(now: number): Promise<void> {
      const due = [...frames.values()];
      frames.clear();
      for (const run of due) run(now);
      await nextTick();
    },
    async click(label: string): Promise<void> {
      (this.button(label)!.props.onClick as () => void)();
      await nextTick();
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('the steps to an osu! API key in a browser', () => {
  it('play, pause and go to a step', async () => {
    const steps = mount();
    await nextTick();
    expect(steps.button('Pause')).toBeDefined();
    await steps.frame(0);
    await steps.frame(3500);
    expect(steps.caption()).toBe('2. Under OAuth, press New OAuth Application');
    await steps.click('Pause');
    expect(steps.frames.size).toBe(0);
    await steps.click('Step 5: Paste the id and the secret here');
    expect(steps.caption()).toBe('5. Paste the id and the secret here');
    expect(steps.button('Play')).toBeDefined();
  });

  it('do not start by themselves with reduced motion', async () => {
    const steps = mount(true);
    await nextTick();
    expect(steps.button('Play')).toBeDefined();
    expect(steps.frames.size).toBe(0);
  });

  it('stop when the page is left', async () => {
    const steps = mount();
    expect(steps.frames.size).toBe(1);
    steps.app.unmount();
    expect(steps.frames.size).toBe(0);
    steps.tab.dispatchEvent(new Event('visibilitychange'));
    expect(steps.frames.size).toBe(0);
  });

  it('are a component the pages can name', () => {
    const app = createSSRApp({}) as App;
    theme.enhanceApp?.({ app } as Parameters<NonNullable<typeof theme.enhanceApp>>[0]);
    expect(app.component('ApiKeySteps')).toBe(ApiKeySteps);
  });
});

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
