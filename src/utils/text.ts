// Cuts text for a card without breaking a word or a sentence. Prefers the last full sentence that fits in max characters. If the
// first sentence is longer than that, it ends at the last whole word before max and adds an ellipsis.
export function trimToSentence(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const ends: number[] = [];
  const re = /[.!?]["')\u2019\u201D]?(?=\s|$)/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(clean)) !== null) ends.push(match.index + match[0].length);
  const fitting = ends.filter((end) => end <= max);
  const best = fitting.length ? fitting[fitting.length - 1] : 0;
  if (best >= Math.min(60, max * 0.4)) return clean.slice(0, best).trim();
  const cut = clean.lastIndexOf(' ', max);
  const base = (cut > 0 ? clean.slice(0, cut) : clean.slice(0, max)).replace(/[\s,;:\u2013\u2014-]+$/, '');
  return base + '\u2026';
}
