type Child = Node | string | null | undefined | false;

interface ElementOptions {
  class?: string;
  text?: string;
  attrs?: Record<string, string>;
}

/** Creates an element with optional class, text, attributes and children. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: ElementOptions = {},
  children: Child[] = [],
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (options.class) element.className = options.class;
  if (options.text !== undefined) element.textContent = options.text;
  for (const [name, value] of Object.entries(options.attrs ?? {})) {
    // An inline `style` attribute is blocked by the page's Content Security
    // Policy; styles are set through `element.style` instead.
    if (name === 'style') throw new Error('Set styles through element.style, not an attribute.');
    element.setAttribute(name, value);
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    element.append(child);
  }
  return element;
}

/**
 * Makes the children of `parent` be `nodes`, in that order, moving only what is not in its
 * place (a node that stays is not taken out of the page, so it keeps its focus and its press).
 */
export function placeChildren(parent: HTMLElement, nodes: readonly Node[]): void {
  const wanted = new Set<Node>(nodes);
  for (const child of Array.from(parent.childNodes)) if (!wanted.has(child)) child.remove();
  let cursor = parent.firstChild;
  for (const node of nodes) {
    if (node === cursor) cursor = cursor.nextSibling;
    else parent.insertBefore(node, cursor);
  }
}
