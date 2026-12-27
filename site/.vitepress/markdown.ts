/** Markdown of the manual: `::: steps` around an ordered list, and tables that scroll sideways. */

import type { MarkdownOptions } from 'vitepress';

type Markdown = Parameters<NonNullable<MarkdownOptions['config']>>[0];
type BlockRule = Parameters<Markdown['block']['ruler']['before']>[2];

const OPENS_STEPS = /^:{3,}[ \t]*steps[ \t]*$/;
const OPENS_CONTAINER = /^:{3,}[ \t]*\S/;
const CLOSES_CONTAINER = /^:{3,}$/;
const FENCE = /^(```|~~~)/;

const steps: BlockRule = (state, startLine, endLine, silent) => {
  const line = (at: number) =>
    state.src.slice(state.bMarks[at]! + state.tShift[at]!, state.eMarks[at]!).trimEnd();
  if (state.sCount[startLine]! - state.blkIndent >= 4) return false;
  if (!OPENS_STEPS.test(line(startLine))) return false;
  if (silent) return true;

  // `::: details` inside a step closes with the same colons, so the nesting is counted.
  let depth = 1;
  let fenced = false;
  let end = startLine + 1;
  for (; end < endLine; end++) {
    const text = line(end);
    if (FENCE.test(text)) fenced = !fenced;
    if (fenced) continue;
    if (OPENS_CONTAINER.test(text)) depth++;
    else if (CLOSES_CONTAINER.test(text) && --depth === 0) break;
  }

  const { parentType, lineMax } = state;
  state.parentType = 'container' as typeof parentType;
  state.lineMax = end;
  const open = state.push('steps_open', 'div', 1);
  open.attrSet('class', 'steps');
  open.map = [startLine, end];
  state.md.block.tokenize(state, startLine + 1, end);
  state.push('steps_close', 'div', -1);
  state.parentType = parentType;
  state.lineMax = lineMax;
  state.line = end + (depth === 0 ? 1 : 0);
  return true;
};

export function manualMarkdown(md: Markdown): void {
  md.block.ruler.before('fence', 'steps', steps, { alt: ['paragraph', 'reference', 'blockquote'] });
  const { table_open: tableOpen, table_close: tableClose } = md.renderer.rules;
  md.renderer.rules.table_open = (tokens, index, options, env, self) =>
    `<div class="table-wrap">${tableOpen?.(tokens, index, options, env, self) ?? self.renderToken(tokens, index, options)}`;
  md.renderer.rules.table_close = (tokens, index, options, env, self) =>
    `${tableClose?.(tokens, index, options, env, self) ?? self.renderToken(tokens, index, options)}</div>`;
}
