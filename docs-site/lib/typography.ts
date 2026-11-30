/**
 * French punctuation stays with its word. The space before « : ; ? ! » and the
 * one after « are no-break spaces, so a line never starts with a colon or a
 * closing guillemet — the guides are written with plain spaces, and this
 * puts the right ones in.
 */
export function frenchSpacing(text: string): string {
  return text.replace(/ ([:;?!»])/g, ' $1').replace(/« /g, '« ');
}

/** The same on rendered HTML: in the text, never inside a tag. */
export function frenchSpacingHtml(html: string): string {
  return html
    .split(/(<[^>]+>)/)
    .map((part) => (part.startsWith('<') ? part : frenchSpacing(part)))
    .join('');
}
