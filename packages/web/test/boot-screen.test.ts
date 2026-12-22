import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  BOOT_FADE_MS,
  BOOT_ID,
  BOOT_LEAVING_CLASS,
  BOOT_STEPS,
  BOOT_STEP_ID,
  finishBoot,
  finishBootAfterFirstFrame,
  libraryStep,
  setBootStep,
} from '../src/boot-screen.ts';
import type { BootDocument, BootElement } from '../src/boot-screen.ts';

/** The loading page of the document, as `finishBoot` and the others see it. */
function fakePage(text: string = BOOT_STEPS.interface) {
  const classes = new Set<string>();
  const listeners: (() => void)[] = [];
  let removed = 0;
  const boot: BootElement = {
    textContent: null,
    classList: { add: (name) => void classes.add(name), contains: (name) => classes.has(name) },
    remove: () => {
      removed += 1;
    },
    addEventListener: (_type, listener) => void listeners.push(listener),
  };
  const line: BootElement = { ...boot, textContent: text };
  let present = true;
  const doc: BootDocument = {
    getElementById: (id) => {
      if (!present) return null;
      if (id === BOOT_ID) return boot;
      return id === BOOT_STEP_ID ? line : null;
    },
  };
  return {
    doc,
    line,
    classes,
    removed: () => removed,
    endAnimation: () => {
      for (const listener of listeners) listener();
    },
    listeners: () => listeners.length,
    leave: () => {
      present = false;
    },
  };
}

describe('setBootStep', () => {
  it('changes the line of text', () => {
    const page = fakePage();
    setBootStep(page.doc, BOOT_STEPS.library);
    expect(page.line.textContent).toBe('Opening the library…');
  });

  it('does nothing once the loading page is gone', () => {
    const page = fakePage();
    page.leave();
    expect(() => setBootStep(page.doc, BOOT_STEPS.library)).not.toThrow();
    expect(page.line.textContent).toBe('Loading the interface…');
  });
});

describe('libraryStep', () => {
  it('names the linked folder that is waited for, where it leads and for how long', () => {
    const line = libraryStep({ name: 'songs', place: 'E:\\Beatmaps' });
    expect(line).toBe(
      'Waiting for “songs” in your library, which leads to E:\\Beatmaps. This takes up to 30 seconds…',
    );
  });

  it('is the usual line again after the wait', () => {
    expect(libraryStep(null)).toBe(BOOT_STEPS.library);
  });
});

describe('finishBoot', () => {
  it('starts the fade, and removes the page when the fade ends', () => {
    const page = fakePage();
    const timers: { ms: number }[] = [];
    finishBoot(page.doc, {
      reducedMotion: false,
      later: (_action, ms) => void timers.push({ ms }),
    });
    expect(page.classes.has(BOOT_LEAVING_CLASS)).toBe(true);
    expect(page.removed()).toBe(0);
    page.endAnimation();
    expect(page.removed()).toBe(1);
    // The fallback is there too, a little after the fade.
    expect(timers).toHaveLength(1);
    expect(timers[0]?.ms).toBeGreaterThan(BOOT_FADE_MS);
  });

  it('removes the page after the fade even when the animation never reports its end', () => {
    const page = fakePage();
    const later: (() => void)[] = [];
    finishBoot(page.doc, { reducedMotion: false, later: (action) => void later.push(action) });
    expect(page.removed()).toBe(0);
    later[0]?.();
    expect(page.removed()).toBe(1);
  });

  it('removes the page at once, without a fade, for a person who asked for no motion', () => {
    const page = fakePage();
    finishBoot(page.doc, { reducedMotion: true });
    expect(page.removed()).toBe(1);
    expect(page.classes.has(BOOT_LEAVING_CLASS)).toBe(false);
    expect(page.listeners()).toBe(0);
  });

  it('does nothing a second time while it fades, or when the page is gone', () => {
    const page = fakePage();
    finishBoot(page.doc, { reducedMotion: false, later: () => {} });
    finishBoot(page.doc, { reducedMotion: false, later: () => {} });
    expect(page.listeners()).toBe(1);
    page.leave();
    expect(() => finishBoot(page.doc, { reducedMotion: true })).not.toThrow();
  });
});

describe('finishBootAfterFirstFrame', () => {
  function fakeWindow(reducedMotion: boolean) {
    const frames: (() => void)[] = [];
    const queries: string[] = [];
    return {
      frames,
      queries,
      requestAnimationFrame: (callback: () => void) => frames.push(callback),
      matchMedia: (query: string) => {
        queries.push(query);
        return { matches: reducedMotion };
      },
    };
  }

  it('waits for the second animation frame, which comes after the first one was drawn', () => {
    const page = fakePage();
    const win = fakeWindow(false);
    finishBootAfterFirstFrame(page.doc, win);
    expect(win.frames).toHaveLength(1);
    win.frames[0]?.();
    expect(page.classes.has(BOOT_LEAVING_CLASS)).toBe(false);
    expect(win.frames).toHaveLength(2);
    win.frames[1]?.();
    expect(page.classes.has(BOOT_LEAVING_CLASS)).toBe(true);
  });

  it('removes the page without a fade when the user prefers reduced motion', () => {
    const page = fakePage();
    const win = fakeWindow(true);
    finishBootAfterFirstFrame(page.doc, win);
    win.frames[0]?.();
    win.frames[1]?.();
    expect(win.queries).toEqual(['(prefers-reduced-motion: reduce)']);
    expect(page.removed()).toBe(1);
  });
});

/** How long the loading page stays without its line of text, ms: the product's rule, written out here to pin the page's style to it. */
const BOOT_STEP_DELAY_MS = 500;

describe('the loading page of index.html', () => {
  const html = readFileSync(fileURLToPath(new URL('../index.html', import.meta.url)), 'utf8');

  it('is a status region that announces its line politely', () => {
    expect(html).toMatch(new RegExp(`<div id="${BOOT_ID}" role="status" aria-live="polite">`));
  });

  it('starts with the first line, in the element the script changes', () => {
    expect(html).toContain(`id="${BOOT_STEP_ID}"`);
    expect(html).toContain(`>${BOOT_STEPS.interface}</p>`);
  });

  it('says nothing for the first half second: the line is clear until its animation shows it', () => {
    const rule = /\.boot__step\s*{([^}]*)}/.exec(html)?.[1] ?? '';
    expect(rule).toMatch(/opacity:\s*0\s*;/);
    expect(rule).toContain(`animation: boot-step-show 0s linear ${BOOT_STEP_DELAY_MS}ms forwards`);
  });

  it('fades out in the time the script allows for it, and not at all for reduced motion', () => {
    expect(html).toMatch(
      new RegExp(
        `#boot\\.${BOOT_LEAVING_CLASS}\\s*{[^}]*animation: boot-leave ${BOOT_FADE_MS}ms linear forwards`,
      ),
    );
    const reduced =
      /@media \(prefers-reduced-motion: reduce\)\s*{([\s\S]*?)}\s*}/.exec(html)?.[1] ?? '';
    expect(reduced).toContain(`#boot.${BOOT_LEAVING_CLASS}`);
    expect(reduced).toMatch(/animation:\s*none/);
  });

  it('takes its colour from the one the main process keeps, with the default as the fallback', () => {
    expect(html).toContain('href="ord://app/boot-theme.css"');
    expect(html).toContain('background: var(--boot-bg, #15151c)');
  });

  it('draws with no inline style attribute and no inline script, which the page’s policy refuses', () => {
    expect(html).not.toMatch(/\sstyle="/);
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)/);
    expect(html).not.toMatch(/\son[a-z]+="/);
  });
});
