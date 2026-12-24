/// <reference types="node" />
/**
 * The `hidden` attribute hides an element whatever its classes say: one rule in `ui/base.css`
 * does that for every element, and no other rule repeats it.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const BASE = 'ui/base.css';
const SHARED = '[hidden] { display: none !important }';

interface Rule {
  readonly file: string;
  readonly selector: string;
  readonly declarations: readonly string[];
}

function rulesOf(file: string): Rule[] {
  const css = readFileSync(SRC + file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  return [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].map((match) => ({
    file,
    selector: match[1]!.trim().replace(/\s+/g, ' '),
    declarations: match[2]!
      .split(';')
      .map((declaration) => declaration.trim().replace(/\s+/g, ' '))
      .filter((declaration) => declaration !== ''),
  }));
}

const written = (rule: Rule): string => `${rule.selector} { ${rule.declarations.join('; ')} }`;

/** The rules for elements that are marked hidden (`:not([hidden])` is for those that are not). */
const hiddenRules = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => file.endsWith('.css'))
  .map((file) => file.replaceAll('\\', '/'))
  .flatMap(rulesOf)
  .filter((rule) => rule.selector.replaceAll(':not([hidden])', '').includes('[hidden]'));

describe('an element marked hidden', () => {
  it('is not displayed, by one rule of the shared stylesheet', () => {
    expect(rulesOf(BASE).map(written)).toContain(SHARED);
  });

  it('has no other rule that only says so', () => {
    const repeats = hiddenRules
      .filter((rule) => !(rule.file === BASE && written(rule) === SHARED))
      .filter((rule) => rule.declarations.every((one) => /^display: ?none\b/.test(one)));
    expect(repeats.map((rule) => `${rule.file}: ${rule.selector}`)).toEqual([]);
  });

  it('is displayed by another rule only where that rule overrides the shared one', () => {
    const lost = hiddenRules
      .filter((rule) => written(rule) !== SHARED)
      .filter((rule) =>
        rule.declarations.some((one) => one.startsWith('display:') && !one.endsWith('!important')),
      );
    expect(lost.map((rule) => `${rule.file}: ${rule.selector}`)).toEqual([]);
  });
});
