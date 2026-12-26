import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FrameScope,
  colourOfHex,
  compilePack,
  defaultStyleId,
  evaluateFrame,
  paramValues,
  themeValues,
} from '@ord/core';
import type { FrameNode } from '@ord/core';
import { ESTIMATED_MEASURER } from '../../core/src/style-packs/run/estimated-measurer.ts';
import { DEFAULT_PREFS } from '../src/prefs/prefs.ts';
import { boardRequest, scoreLinkWindow } from '../src/settings/api-adds.ts';
import { scenePackOf } from '../src/scenes/create-scene-view.ts';
import { packSourceOf } from '../src/render/pack/installed-packs.ts';
import { sampleCardRequest } from '../src/ui/api-sample-card.ts';
import { sampleScoreLink } from '../src/ui/api-sample.ts';
import { scoreLinkCard } from '../src/ui/score-link-parts.ts';
import type { SettingsContext } from '../src/settings/settings-context.ts';
import { SettingsPage } from '../src/settings/settings-page.ts';
import type { StillRequest } from '../src/render/pack/still-pack.ts';
import { FakeElement, allOf, documentListeners, installFakeDom } from './fake-dom.ts';
import { stubFrames } from './key-steps-frames.ts';

vi.mock('../src/render/hud/font.ts', async (original) => ({
  ...(await original<typeof import('../src/render/hud/font.ts')>()),
  // The pictures wait for the fonts: here they never come, so nothing is drawn.
  loadHudFont: () => new Promise(() => {}),
}));

beforeEach(() => {
  installFakeDom();
  vi.stubGlobal('window', { innerWidth: 1280, innerHeight: 720, addEventListener: () => {} });
  vi.stubGlobal('HTMLElement', FakeElement);
});
afterEach(() => vi.unstubAllGlobals());

const NOT_CONNECTED = { state: 'notConfigured', clientId: null, keychain: 'K' };
const CONNECTED = { state: 'connected', clientId: 12345, keychain: 'K' };

function open(api: object | null = NOT_CONNECTED, options: { reducedMotion?: boolean } = {}) {
  const frames = stubFrames(options);
  const closed = new AbortController();
  const ctx = {
    prefs: () => DEFAULT_PREFS,
    signal: closed.signal,
    data: { api, failures: new Map() },
    wizard: {
      step: 1,
      result: null,
      redo: false,
      clientId: '',
      secret: '',
      keySteps: null,
      endKeySteps: null,
    },
    update: () => {},
    refreshRow: (id: string) => page.refreshRow(id),
  } as unknown as SettingsContext;
  const page = new SettingsPage(
    ctx,
    'api',
    () => {},
    () => {},
  );
  const root = page.page as unknown as FakeElement;
  FakeElement.body.append(root);
  page.renderContent();
  const one = (selector: string): FakeElement => {
    const found = allOf(root, selector);
    expect(found, selector).toHaveLength(1);
    return found[0]!;
  };
  return { frames, closed, ctx, page, root, one };
}

/** Every node a still picture draws, the groups' children after them. */
function nodesOf({ pack, options, theme, fill }: StillRequest): FrameNode[] {
  const { manifest } = pack;
  const program = compilePack(manifest);
  const scope = new FrameScope(program.vars);
  scope.params = paramValues(manifest, options, theme);
  scope.theme = themeValues(theme);
  scope.box = { width: manifest.box.width, height: manifest.box.height };
  scope.beginFrame();
  fill(scope);
  const flat = (nodes: readonly FrameNode[]): FrameNode[] =>
    nodes.flatMap((node) => [node, ...(node.type === 'group' ? flat(node.children) : [])]);
  return flat(
    evaluateFrame(program, scope, ESTIMATED_MEASURER, {
      colour: colourOfHex(theme.colours.text)!,
      font: 'body',
      size: 16,
      weight: 400,
    }),
  );
}

const textsOf = (request: StillRequest) => {
  const nodes = nodesOf(request);
  return (id: string): string[] =>
    nodes.flatMap((node) => (node.type === 'text' && node.id === id ? [node.text] : []));
};

const current = (root: FakeElement): (string | null)[] =>
  allOf(root, '[data-key-step]')
    .filter((button) => button.getAttribute('aria-current') === 'step')
    .map((button) => button.getAttribute('data-key-step'));

describe('the first step of the osu! API wizard', () => {
  it('asks for no callback address', () => {
    const { root, one } = open();
    expect(allOf(root, '.setting-wizard__list li')).toHaveLength(3);
    expect(root.textContent).not.toMatch(/localhost|https?:/);
    expect(allOf(root, '[data-action="api-copy-callback"]')).toEqual([]);
    expect(one('[data-action="api-open-site"]').textContent).toBe('Open the osu! account settings');
    expect(one('[data-action="api-next"]').textContent).toBe('I’ve created it — next');
    expect(one('.settings__lead').textContent).toBe(
      'Optional and free. You make a key on the osu! website and paste it here.',
    );
  });

  it('plays, pauses and goes to a step with named buttons', () => {
    const { frames, root, one } = open();
    const play = one('[data-action="key-steps-play"]');
    expect(play.getAttribute('aria-label')).toBe('Pause');
    frames.frame(0);
    frames.frame(3500);
    expect(one('.key-steps__caption').textContent).toBe(
      '2. Under OAuth, press New OAuth Application',
    );
    expect(current(root)).toEqual(['2']);
    play.click();
    expect(play.getAttribute('aria-label')).toBe('Play');
    expect(frames.waiting()).toBe(0);
    const fifth = one('[data-key-step="5"]');
    expect(fifth.getAttribute('aria-label')).toBe('Step 5: Paste the id and the secret here');
    fifth.click();
    expect(one('.key-steps__picture').innerHTML).toContain('>Connected<');
    expect(current(root)).toEqual(['5']);
  });

  it('is a still picture until played with reduced motion', () => {
    const { frames, one } = open(NOT_CONNECTED, { reducedMotion: true });
    expect(frames.waiting()).toBe(0);
    expect(one('[data-action="key-steps-play"]').getAttribute('aria-label')).toBe('Play');
  });

  it('goes on where it was when the row is drawn again', () => {
    const { frames, page, one } = open();
    one('[data-key-step="3"]').click();
    one('[data-action="key-steps-play"]').click();
    page.refreshRow('api');
    expect(one('[data-action="key-steps-play"]').getAttribute('aria-label')).toBe('Play');
    expect(one('.key-steps__caption').textContent).toMatch(/^3\. /);
    frames.frame(0);
    expect(frames.waiting()).toBe(0);
  });

  it('lets go of the row it replaces', () => {
    const { page, one, closed } = open();
    const listening = (): number =>
      documentListeners.filter(
        ({ type, signal }) => type === 'visibilitychange' && signal?.aborted !== true,
      ).length;
    for (let i = 0; i < 5; i++) page.refreshRow('api');
    expect(listening()).toBe(1);
    one('[data-action="api-next"]').click();
    expect(listening()).toBe(0);
    one('[data-action="api-back"]').click();
    expect(listening()).toBe(1);
    closed.abort();
    expect(listening()).toBe(0);
  });

  it('stops when the step is left, the category is left or the settings close', () => {
    for (const leave of ['step', 'category', 'close'] as const) {
      const { frames, one, page, closed } = open();
      frames.frame(0);
      expect(frames.waiting()).toBe(1);
      if (leave === 'step') one('[data-action="api-next"]').click();
      else if (leave === 'category') page.show('performance');
      else closed.abort();
      frames.frame(100);
      expect(frames.waiting(), leave).toBe(0);
    }
  });

  it('starts over when the step is opened again', () => {
    const { frames, one } = open();
    one('[data-key-step="4"]').click();
    one('[data-action="api-next"]').click();
    one('[data-action="api-back"]').click();
    frames.frame(0);
    expect(one('.key-steps__caption').textContent).toMatch(/^1\. /);
  });
});

describe('the pictures of what the osu! API adds', () => {
  it('stand under the lead while it is not connected', () => {
    const { root } = open();
    expect(allOf(root, '.api-adds figcaption').map((text) => text.textContent)).toEqual([
      'Avatars, ranks and play history on the cards',
      'The osu! website’s leaderboard',
      'Replays from a score link',
    ]);
  });

  it('come with the answer that it is not connected, and go once it is', () => {
    const { root, ctx, page } = open(null);
    const pictures = (): number => allOf(root, '.api-adds').length;
    expect(pictures()).toBe(0);
    ctx.data.api = NOT_CONNECTED as never;
    page.refreshRow('api');
    expect(pictures()).toBe(1);
    const [first] = allOf(root, '.api-adds');
    page.refreshRow('api');
    expect(allOf(root, '.api-adds')[0]).toBe(first);
    ctx.data.api = CONNECTED as never;
    page.refreshRow('api');
    expect(pictures()).toBe(0);
  });

  it('are not made for another category, nor while the API cannot be set up', () => {
    const { root, page } = open();
    page.show('performance');
    page.refreshRow('api');
    expect(allOf(root, '.api-adds')).toEqual([]);
    expect(allOf(open({ state: 'keychainUnavailable' }).root, '.api-adds')).toEqual([]);
    expect(allOf(open(CONNECTED).root, '.api-adds')).toEqual([]);
  });

  it('draw the play among four other rows, with the leaderboard’s own pack', () => {
    expect(boardRequest()!.pack).toEqual(packSourceOf('builtin:leaderboard.classic'));
    const texts = textsOf(boardRequest()!);
    expect(texts('rank')).toEqual(['#1', '#2', '#3', '#4', '#5']);
    expect(texts('name')).toEqual(['Maya R.', 'Oliver K.', 'Hana S.', 'x81u', 'Lucas B.']);
    expect(texts('value')).toEqual(['642pp', '611pp', '599pp', '584pp', '571pp']);
    expect(texts('mods')).toEqual(['HDDT', 'DT', 'HDDT', 'HDDT', 'HR']);
  });

  it('draw the player with the card a video draws, here and in the studio’s explanation', () => {
    const connected = sampleCardRequest(true)!;
    expect(connected.pack).toEqual(scenePackOf(defaultStyleId('playerCard')));
    const texts = (request: StillRequest) => nodesOf(request).filter(({ type }) => type === 'text');
    const written = (request: StillRequest) =>
      texts(request).map((node) => (node.type === 'text' ? node.text : ''));
    expect(written(connected)).toContain('x81u');
    expect(written(connected)).toContain('#20,177');
    // The monthly plays from July 2021 on, the highest in the month after.
    expect(written(connected).join(' ')).toContain('peak 4,026 · Aug 2021');
    expect(written(connected)).toContain('Taiwan');
    const without = written(sampleCardRequest(false)!);
    expect(without).toContain('x81u');
    expect(without).not.toContain('#20,177');
  });

  it('show the dialog of a score link with the card it shows of a score', () => {
    const shown = scoreLinkWindow() as unknown as FakeElement;
    const card = scoreLinkCard(sampleScoreLink()) as unknown as FakeElement;
    const inPicture = shown.querySelector('.score-link__card')!;
    expect(inPicture.textContent).toBe(card.textContent);
    expect(inPicture.textContent).toContain('Lumen Drift - Velvet Horizon [Crimson Insane]');
    expect(inPicture.textContent).toContain('2026-12-20');
    expect(allOf(shown, 'button').map((button) => button.textContent)).toEqual([
      'Look up',
      'Close',
      'Download replay',
    ]);
  });
});
