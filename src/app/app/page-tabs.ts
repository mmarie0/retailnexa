// The page tabs under the header scroll sideways when they don’t fit (phones, and long rows like Selling at desktop), with a fade at the end as a "more" cue.
// The fade is only wanted while a tab is still hidden past the end. Once the remaining scroll is no
// more than the row's end padding, the last tab is already fully on screen, and a fade would cut it
// (QA on #235: "Categories" read as "Categorie" at 390px).
// scrollLeft is 0 → negative in RTL (Chrome, Firefox, Safari), so only its size matters.
export function hasMoreAtEnd(m: { scrollWidth: number; clientWidth: number; scrollLeft: number; padEnd: number }): boolean {
  const remaining = m.scrollWidth - m.clientWidth - Math.abs(m.scrollLeft);
  return remaining > Math.max(1, m.padEnd);
}

// The start fade says "there are tabs behind you": only once the row has been scrolled past its start padding.
export function hasMoreAtStart(m: { scrollLeft: number; padStart: number }): boolean {
  return Math.abs(m.scrollLeft) > Math.max(1, m.padStart);
}
