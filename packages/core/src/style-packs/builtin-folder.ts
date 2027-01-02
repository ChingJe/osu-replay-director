/** The folder that holds the pictures of a built-in style, among those of all built-in styles. */
export const builtinStyleFolder = (styleId: string): string => styleId.slice('builtin:'.length);
