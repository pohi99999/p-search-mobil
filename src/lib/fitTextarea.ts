/** What is needed of a browser's <textarea>. */
export interface TextareaLike {
  style: { height: string };
  scrollHeight: number;
}

/**
 * A browser's textarea keeps its two lines whatever is written in it (on a phone app it grows by itself): make it as
 * tall as its text, up to `max`; over that it scrolls. A field that is not laid out (a hidden column) has no height to
 * read and is left as it is.
 */
export function fitTextarea(field: TextareaLike | null | undefined, max: number): void {
  if (!field) return;
  field.style.height = 'auto';
  if (field.scrollHeight > 0) field.style.height = `${Math.min(field.scrollHeight, max)}px`;
}
