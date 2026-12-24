// The note stores bold as HTML (<strong> for emphasis, <b> for key terms).
// The edit sheets show **bold** and __key term__ instead of raw tags, and
// turn them back on save. Line breaks in a paragraph become <br>.
export function toEdit(html: string): string {
  return html
    .replace(/<strong>([\s\S]*?)<\/strong>/gi, '**$1**')
    .replace(/<b>([\s\S]*?)<\/b>/gi, '__$1__')
    .replace(/<br\s*\/?>/gi, '\n');
}

export function fromEdit(text: string, keepBreaks = true): string {
  const out = text
    .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_\n]+?)__/g, '<b>$1</b>');
  return keepBreaks ? out.replace(/\n/g, '<br>') : out;
}
