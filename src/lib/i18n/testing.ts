import { FSI, PDI, type T } from './config';

const OPENERS = new Set(['⁦', '⁧', FSI]); // LRI, RLI, FSI

/** Removes the FSI…PDI pairs t() puts around filled-in values; other isolates (ltr()'s LRI…PDI) stay. */
export function dropFsi(s: string): string {
  const open: string[] = [];
  let out = '';
  for (const ch of s) {
    if (OPENERS.has(ch)) { open.push(ch); if (ch !== FSI) out += ch; continue; }
    if (ch === PDI) { if (open.pop() !== FSI) out += ch; continue; }
    out += ch;
  }
  return out;
}

/** For tests: the same t(), with the isolation t() adds around filled-in values removed. */
export const plainT = (t: T): T => (text, vars) => dropFsi(t(text, vars));
