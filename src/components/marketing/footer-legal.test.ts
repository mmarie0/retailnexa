import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

let path = '/';
vi.mock('next/navigation', () => ({ usePathname: () => path }));
const { SiteFooter } = await import('./site-footer');

const LLC = 'Operated by Axis Merchant Services LLC';

describe('marketing footer legal line', () => {
  it('names the operating company only on the landing page (/)', () => {
    path = '/';
    const html = renderToStaticMarkup(createElement(SiteFooter));
    expect(html).toContain('RetailNexa · ' + LLC);
    expect(html).toContain('text-sm text-muted');
  });
  it.each(['/pricing', '/features', '/login', '/demo', '/legal/terms', '/contact'])('keeps other marketing pages clean: %s', (p) => {
    path = p;
    const html = renderToStaticMarkup(createElement(SiteFooter));
    expect(html).toContain('RetailNexa');
    expect(html).not.toContain('Axis');
  });
  it('never rebrands to Rivascale', () => {
    path = '/';
    expect(renderToStaticMarkup(createElement(SiteFooter))).not.toContain('Rivascale');
  });
});
