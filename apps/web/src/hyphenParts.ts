/**
 * A hint's words, cut into the parts the toast draws: each hyphenated word ("mid-back", "mid-front") a part of its
 * own, to be kept on one line, and the words between them as they are.
 *
 * Level 29 names its toadstools by four rows, two of them hyphenated. Where the toast's line ran out inside such a
 * word, the browser broke it at its hyphen ("from mid-" on one line, "back left" on the next), and the row's name
 * fell apart on small iPhones. Drawn whole (`whitespace-nowrap`), the word goes to the next line as one. The text
 * itself is not touched: no other hyphen character, so the game's font draws it as before and VoiceOver reads the
 * same words. Joined again, the parts are the text.
 */
export interface HyphenPart {
  text: string;
  /** A hyphenated word: drawn on one line. */
  whole: boolean;
}

const HYPHENATED = /[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)+/gu;

export function hyphenParts(text: string): HyphenPart[] {
  const parts: HyphenPart[] = [];
  let at = 0;
  for (const m of text.matchAll(HYPHENATED)) {
    if (m.index! > at) parts.push({ text: text.slice(at, m.index), whole: false });
    parts.push({ text: m[0], whole: true });
    at = m.index! + m[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at), whole: false });
  return parts;
}
