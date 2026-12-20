/**
 * The JSON text of objects, made once for each object: an object made again with the same content
 * gives the same text, so comparing texts tells it from one that says something else.
 */
export class JsonTexts<T extends object> {
  private readonly texts = new WeakMap<T, string>();

  /** The JSON text of `value` (made once for each object). */
  of(value: T): string {
    let text = this.texts.get(value);
    if (text === undefined) {
      text = JSON.stringify(value);
      this.texts.set(value, text);
    }
    return text;
  }
}
