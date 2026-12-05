import { describe, expect, it } from 'vitest';
import { exitUrl, fromOurSite, isDemoType, isSandboxUser } from './session';

describe('live demo session helpers', () => {
  it('recognises only logins flagged by the server', () => {
    expect(isSandboxUser({ app_metadata: { demo_sandbox: true } })).toBe(true);
    expect(isSandboxUser({ app_metadata: { demo_sandbox: 'true' } })).toBe(false);
    expect(isSandboxUser({ app_metadata: {} })).toBe(false);
    expect(isSandboxUser(null)).toBe(false);
  });
  it('accepts only the two demo kinds', () => {
    expect(isDemoType('retail')).toBe(true);
    expect(isDemoType('wholesale')).toBe(true);
    expect(isDemoType('both')).toBe(false);
    expect(isDemoType(null)).toBe(false);
  });
  it('exit only goes to fixed pages, never a URL from the request', () => {
    expect(exitUrl('signup', null)).toBe('/signup');
    expect(exitUrl('home', null)).toBe('/');
    expect(exitUrl(null, 'expired')).toBe('/demo?ended=expired');
    expect(exitUrl(null, 'closed')).toBe('/demo?ended=closed');
    expect(exitUrl('https://evil.example', '<script>')).toBe('/demo?ended=left');
    expect(exitUrl('__proto__', null)).toBe('/demo?ended=left');
  });
  it('ends a demo only for requests from our own site or the browser itself', () => {
    const req = (site?: string) => ({ headers: new Headers(site ? { 'sec-fetch-site': site } : {}) });
    expect(fromOurSite(req('same-origin'))).toBe(true);
    expect(fromOurSite(req('none'))).toBe(true);
    expect(fromOurSite(req())).toBe(true);
    expect(fromOurSite(req('cross-site'))).toBe(false);
    expect(fromOurSite(req('same-site'))).toBe(false);
  });
});
