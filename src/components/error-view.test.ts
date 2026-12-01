import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ErrorView, NotFoundView } from './error-view';

describe('error pages (launch checklist)', () => {
  it('never shows the error message, only the reference, with a retry and a way home', () => {
    const error = Object.assign(new Error('relation "private.secret" does not exist'), { digest: 'd1g3st' });
    const html = renderToStaticMarkup(createElement(ErrorView, { error, reset: () => {}, home: '/app' }));
    expect(html).not.toContain('private.secret');
    expect(html).toContain('d1g3st');
    expect(html).toContain('Try again');
    expect(html).toContain('href="/app"');
    expect(html).toContain('role="alert"');
    // The page has no other heading, so the title is its h1 (screen readers jump to it).
    expect(html).toMatch(/<h1[^>]*>Something went wrong<\/h1>/);
  });
  it('not-found links back to the section start', () => {
    const html = renderToStaticMarkup(createElement(NotFoundView, { home: '/partner' }));
    expect(html).toContain('Page not found');
    expect(html).toContain('href="/partner"');
    expect(html).toMatch(/<h1[^>]*>Page not found<\/h1>/);
  });
});
