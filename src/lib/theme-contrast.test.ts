import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEMES } from './themes';

/*
 * Side-menu contrast for every theme (#270). Reads the real tokens from globals.css:
 * @theme (the defaults), then [data-theme="x"], then [data-theme="x"] [data-side-menu], the same order the
 * browser applies them inside the menu. Checks the text the menu actually shows against WCAG AA
 * (4.5:1): page links, section headings, the current page, hover, the "Edit menu order" and
 * "Reset to default order" controls, and the "Save order" button.
 */
const root = process.cwd();
const css = readFileSync(join(root, 'src/app/globals.css'), 'utf8');
const menu = readFileSync(join(root, 'src/app/app/side-menu.tsx'), 'utf8');

type Rgba = [number, number, number, number];
const vars = (body: string) => Object.fromEntries([...body.matchAll(/--color-([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const block = (selector: string) => {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...css.matchAll(new RegExp(`(?:^|\\n)${esc}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]).join('\n');
};

function parse(c: string): Rgba {
  const hex = c.match(/^#([0-9a-f]{6})$/i);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)).concat(1) as Rgba;
  const rgba = c.match(/^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/);
  if (rgba) return [+rgba[1], +rgba[2], +rgba[3], +rgba[4]];
  throw new Error(`unparsed colour ${c}`);
}
const over = (top: Rgba, under: Rgba): Rgba => {
  const a = top[3];
  return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1) as Rgba;
};
const lum = ([r, g, b]: Rgba) => {
  const ch = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
};
const ratio = (fg: Rgba, bg: Rgba) => {
  const [a, b] = [lum(over(fg, bg)), lum(bg)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
};

/** Themes whose menu chrome ([data-side-edit]) is switched to ink, per globals.css. */
const inkChrome = (() => {
  const m = css.match(/:is\(([^)]*)\)\s*\[data-side-menu\]\s*\[data-side-edit\]\s*\{\s*color:\s*var\(--color-ink\)/);
  return new Set(m ? [...m[1].matchAll(/data-theme="(\w+)"/g)].map((x) => x[1]) : []);
})();

/** The menu's backgrounds: its card colour, plus any gradient stops painted over it. */
function backgrounds(id: string, card: string): Rgba[] {
  const side = block(`[data-theme="${id}"] [data-side-menu]`);
  const grad = side.match(/background-image:\s*linear-gradient\(([^;]*)\);/);
  const stops = grad ? [...grad[1].matchAll(/#[0-9a-f]{6}/gi)].map((m) => parse(m[0])) : [];
  return [parse(card), ...stops];
}

/*
 * Gaps that are already on main in the original themes and are app-wide, not side-menu only
 * (the accent button colour is used by every primary button). Listed so they stay visible;
 * this list only shrinks; the test fails if one of them is fixed and still listed.
 */
const PRE_EXISTING: Record<string, string[]> = {
  sky: ['current page', 'Save order'],
  sand: ['Save order'],
  mint: ['Save order'],
};

describe('side-menu contrast in every theme (#270)', () => {
  const base = vars(block('@theme'));
  it('reads the tokens it checks', () => {
    expect(base.ink).toBeTruthy();
    expect(inkChrome.size).toBeGreaterThan(0);
  });

  for (const th of THEMES) {
    it(`${th.name}: menu text meets AA (4.5:1)`, () => {
      const t = { ...base, ...vars(block(`[data-theme="${th.id}"]`)), ...vars(block(`[data-theme="${th.id}"] [data-side-menu]`)) };
      const chrome = inkChrome.has(th.id) ? t.ink : t['accent-strong'];
      const fails: string[] = [];
      for (const bg of backgrounds(th.id, t.card)) {
        const hover = over(parse(t.soft), bg);
        const pairs: [string, string, Rgba][] = [
          ['page link', t.ink, bg],
          ['page link (hover)', t.ink, hover],
          ['section heading', t.muted, bg],
          ['Edit / Reset menu order', chrome, bg],
          ['Edit / Reset menu order (hover)', chrome, hover],
        ];
        for (const [what, fg, on] of pairs) {
          const r = ratio(parse(fg), on);
          if (r < 4.5) fails.push(`${what}: ${fg} → ${r.toFixed(2)}:1`);
        }
      }
      const known = PRE_EXISTING[th.id] ?? [];
      const check = (what: string, r: number) => {
        if (known.includes(what)) expect(r, `${what} now passes: remove it from PRE_EXISTING`).toBeLessThan(4.5);
        else if (r < 4.5) fails.push(`${what}: ${r.toFixed(2)}:1`);
      };
      check('current page', ratio(parse(t['accent-strong']), parse(t['accent-soft'])));
      check('Save order', ratio(parse(t['on-accent']), parse(t.accent)));
      expect(fails).toEqual([]);
    });
  }

  it('the current page keeps its own background on hover (no hover:bg-soft under accent-strong text)', () => {
    const link = menu.slice(menu.indexOf('aria-current={on(p.href)'));
    const cls = link.slice(0, link.indexOf('>'));
    expect(cls).toContain("on(p.href) ? 'bg-accent-soft font-bold text-accent-strong' : 'hover:bg-soft'");
    expect(cls.replace("'hover:bg-soft'", '')).not.toContain('hover:bg-soft');
  });

  it('Reset to default order uses the same menu-chrome hook as Edit menu order', () => {
    const reset = menu.slice(0, menu.indexOf("t('Reset to default order')"));
    const btn = reset.slice(reset.lastIndexOf('<button'));
    expect(btn).toContain('data-side-edit');
  });
});
