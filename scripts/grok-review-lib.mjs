// Pure helpers for scripts/grok-review.mjs, kept separate so they can be unit-tested
// (src/lib/grok-review.test.ts) without calling GitHub or xAI.

/** First line of every review comment the workflow posts. */
export const MARKER = '<!-- grok-review -->';

/** The identity GITHUB_TOKEN posts as inside GitHub Actions. */
export const BOT_LOGIN = 'github-actions[bot]';

/**
 * The workflow's own earlier review comment, or null.
 * A comment counts only if it starts with the marker AND was written by the workflow's bot.
 * Anyone can comment on a public repo, so a marker alone must never be trusted (#20):
 * a stranger's marker comment would make the script try to edit a comment it doesn't own.
 *
 * @param {unknown} comments GitHub issue comments (as returned by the REST API)
 * @param {string} [botLogin]
 * @returns {{ id: number } | null}
 */
export function findOwnComment(comments, botLogin = BOT_LOGIN) {
  if (!Array.isArray(comments)) return null;
  const mine = comments.find(
    (c) =>
      c != null &&
      typeof c === 'object' &&
      c.user?.login === botLogin &&
      c.user?.type === 'Bot' &&
      typeof c.body === 'string' &&
      c.body.startsWith(MARKER),
  );
  return mine ?? null;
}

/**
 * What to do before calling xAI.
 * Without a key a real run must not look like a review that passed (#20), so it is an error;
 * the workflow's gate job keeps it from running at all and marks the check as skipped instead.
 *
 * @param {Record<string, string | undefined>} env
 * @returns {{ run: true } | { run: false, exitCode: number, message: string }}
 */
export function keyCheck(env) {
  if (env.XAI_API_KEY || env.DRY_RUN === '1') return { run: true };
  return {
    run: false,
    exitCode: 1,
    message:
      '::error title=Grok review not configured::XAI_API_KEY is not set, so no review ran. ' +
      'Add it under Settings → Secrets and variables → Actions, or set DRY_RUN=1 to only print the prompt size.',
  };
}
