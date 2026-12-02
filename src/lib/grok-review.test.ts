import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOT_LOGIN, MARKER, findOwnComment, keyCheck } from '../../scripts/grok-review-lib.mjs';

const root = join(__dirname, '..', '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');

const bot = { login: BOT_LOGIN, type: 'Bot' };
const stranger = { login: 'someone', type: 'User' };

describe('Grok review: which comment is ours (#20)', () => {
  it('ignores a marker comment from anyone but the workflow bot', () => {
    const comments = [{ id: 1, user: stranger, body: `${MARKER} hi` }];
    expect(findOwnComment(comments)).toBeNull();
  });

  it('picks the bot comment even when a stranger posted a marker first', () => {
    const comments = [
      { id: 1, user: stranger, body: `${MARKER} hi` },
      { id: 2, user: bot, body: 'unrelated bot comment' },
      { id: 3, user: bot, body: `${MARKER}\n## Grok review` },
    ];
    expect(findOwnComment(comments)?.id).toBe(3);
  });

  it('does not trust a user account that only copies the bot login text', () => {
    const comments = [{ id: 4, user: { login: BOT_LOGIN, type: 'User' }, body: MARKER }];
    expect(findOwnComment(comments)).toBeNull();
  });

  it('needs the marker at the start of the body', () => {
    expect(findOwnComment([{ id: 5, user: bot, body: `quote: ${MARKER}` }])).toBeNull();
    expect(findOwnComment([{ id: 6, user: bot, body: null }])).toBeNull();
  });

  it('handles an error response instead of a list', () => {
    expect(findOwnComment({ message: 'Bad credentials' })).toBeNull();
    expect(findOwnComment([null, 'x'])).toBeNull();
  });
});

describe('Grok review: missing key is never a silent pass (#20)', () => {
  it('fails with a visible error when the key is missing', () => {
    const r = keyCheck({});
    expect(r.run).toBe(false);
    if (!r.run) {
      expect(r.exitCode).not.toBe(0);
      expect(r.message).toMatch(/^::error /);
      expect(r.message).toContain('XAI_API_KEY');
    }
  });

  it('runs with a key, or as a dry run without one', () => {
    expect(keyCheck({ XAI_API_KEY: 'k' }).run).toBe(true);
    expect(keyCheck({ DRY_RUN: '1' }).run).toBe(true);
    expect(keyCheck({ XAI_API_KEY: '' }).run).toBe(false);
  });

  it('the script no longer exits 0 when the key is missing', () => {
    const script = read('scripts/grok-review.mjs');
    expect(script).toContain('keyCheck(process.env)');
    expect(script).toContain('findOwnComment(comments)');
    expect(script).not.toMatch(/c\.body\?\.startsWith\(MARKER\)/);
  });

  it('the workflow skips the review job (not passes it) when the key is missing', () => {
    const wf = read('.github/workflows/grok-review.yml');
    expect(wf).toMatch(/review-config:[\s\S]*XAI_API_KEY: \$\{\{ secrets\.XAI_API_KEY \}\}[\s\S]*configured=false[\s\S]*::warning/);
    expect(wf).toMatch(/review:\n\s+needs: review-config\n\s+if: \$\{\{ needs\.review-config\.outputs\.configured == 'true' \}\}/);
    // Never pull_request_target: forks must not see the key.
    expect(wf).not.toContain('pull_request_target:');
    expect(wf).toMatch(/permissions:\n\s+contents: read\n\s+pull-requests: write\n/);
  });
});
