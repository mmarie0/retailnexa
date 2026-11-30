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
  });
  it('not-found links back to the section start', () => {
    const html = renderToStaticMarkup(createElement(NotFoundView, { home: '/partner' }));
    expect(html).toContain('Page not found');
    expect(html).toContain('href="/partner"');
  });
});
