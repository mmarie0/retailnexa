# Security rules

These rules are binding for every change, human or AI. A PR that breaks one is not mergeable.

## Tenant isolation
1. Every table holding tenant data has `organization_id`, **RLS enabled**, and policies that call `private.is_org_member()` / `private.has_permission()`. `tests/db` fails if any public table lacks RLS.
2. Supabase grants ALL on new public tables and functions to `anon`/`authenticated` by default. Every migration that adds a table or function must explicitly `revoke` and re-`grant` the minimum. `tests/db` fails if `anon` holds any table privilege or can execute any function.
3. Server code reads tenant data with the **user-scoped** Supabase client (RLS applies). Never accept an `organization_id` from a form, URL or body as authority; use `getOrgContext().org.id`.
4. Privileged multi-row writes go through `SECURITY DEFINER` functions with `set search_path = ''`, that re-check `auth.uid()` and permissions and write the audit log. `tests/db` fails on any SECURITY DEFINER function without a pinned search_path.

5b. **Store restrictions are enforced in Postgres.** A member with `member_locations` rows can read and write only records of those locations (`private.can_access_location`); owners, admins and unrestricted members see every location; org-wide records (no location) are hidden from restricted members. Reads use RLS; writes use a BEFORE trigger on the table so no SECURITY DEFINER RPC can skip the check. Every new location-scoped table needs both.
5a. **Billing state is enforced in Postgres, not only in the app.** `private.org_is_writable()` requires the org to be active *and* the subscription trialing/active (or past_due for ≤7 days from the first failed payment). Every write policy and RPC uses it, so a member calling the API directly with their JWT cannot write while the account is unpaid. Store count is capped by a trigger at 1 + purchased extra locations.
5b. Location restrictions and per-member permission overrides change only through rank-checked RPCs. Overrides are cleared when a member's role changes, when they are disabled, and when they rejoin.

## Service role
5. `SUPABASE_SECRET_KEY` (legacy name `SUPABASE_SERVICE_ROLE_KEY`) bypasses RLS. Allowed uses only: Stripe webhook and billing sync, scheduled jobs, public lead intake (after validation + rate limiting), linking a Stripe customer, creating a sales agent's login (Auth admin API, superadmin only, after the admin check), writing audit entries for actions already authorized, and the product-photo barcode record (`record_upc_lookup` / `get_upc_lookup`: UPCitemdb results keyed by barcode, no business id, called only from `lookupPhotos` after its permission check; businesses copy from it with their own session through `save_image_suggestions`). the **live demo** (`src/lib/demo/sandbox.ts`, after the per-network and app-wide start limits): creating a throwaway login flagged `demo_sandbox` in app metadata and its sandbox business (`demo_sandbox_create`), marking it filled, listing and deleting ended sandboxes with their Storage files (`demo_sandbox_files`, `demo_sandbox_delete`, `demo_sandbox_expired`) and deleting the throwaway login; the made-up records themselves are written by the visitor's own session. `demo_sandbox_delete` refuses any business not created as that login's sandbox, and the login is re-checked for the flag before it is deleted. Sales agents read their accounts only through `agent_clients()` (name, type, plan status), never business records. It is imported only via `src/lib/supabase/admin.ts` (`server-only`).
6. Never expose secrets to the client. Secret getters live in `src/lib/env.ts`, which starts with `import 'server-only'`, so importing it from client code fails the build; client code uses `src/lib/env-public.ts`. Without `SUPABASE_SECRET_KEY` the auth rate limiter logs an error on every call in production (and /admin/system shows the key as Missing) but still allows requests, so a misconfigured deploy can't lock everyone out of sign-in; Supabase Auth's own limits are the backstop. Only `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (legacy `NEXT_PUBLIC_SUPABASE_ANON_KEY`) and `NEXT_PUBLIC_SITE_URL` may be public.

5c. **Live demo sandboxes** are throwaway: a demo login can't create a business (trigger on `organizations`), invite anyone (trigger on `invitations`), reach Stripe (`billingContext`) or use the shared UPC photo quota; account pages are off (proxy). Its billing waiver lasts exactly as long as the sandbox (the only waiver not set by a superadmin). It ends when the browser session ends (`rn_demo` session cookie), on Exit/Sign out/Start over, or after 2 hours.

## Roles and permissions
7. Nobody changes their own role, status or permissions. Non-owners can only invite/assign roles strictly below their own and can only modify members below them. Every org keeps at least one active owner. Owners cannot be invited (only promoted). Permission overrides cannot grant what the granter lacks. All enforced in SQL and tested.
8. Sensitive permissions (profit, payroll, bank, vendor costs, billing changes, audit, exports) are never in employee/manager defaults.
   Store restrictions (`member_locations`) are enforced in SQL on sales days, bills, bill payments, recurring bills and cash deposits. Journal entries and lines are **not** store-scoped: they need `accounting.view`, which should only be given to unrestricted roles.

## Platform staff
9. Platform admins need a `platform_admins` row **and** an MFA-verified session (`aal2`), checked in the app and again inside Postgres (`private.is_platform_admin`).
10. Staff can see account metadata (org name, plan, team list) but **not tenant business records** unless the tenant has granted time-limited support access (`support_access_grants`, max 72h, revocable, audited). Future business tables must include `or private.has_support_access(organization_id)` in their SELECT policy rather than `is_platform_admin()`.
11. Creating the first platform admin is a manual SQL step performed by the owner (see SETUP.md). There is no UI to grant platform access, and a trigger refuses to grant it to anyone without a verified authenticator. Only a superadmin can close an account or reopen a closed one.

## Money
12. Card data never touches our servers (Stripe Checkout / Portal only).
13. Webhooks: verify the signature on the raw body; claim the event id before processing; re-fetch objects from Stripe; map customer→org through our own `billing_accounts`, never through metadata alone.
14. Production financial, billing, authentication and destructive database changes require **explicit owner approval** (spec §1). AI agents never run them unattended.
15. Financial postings (Phase 2+) are transaction-safe, idempotent (idempotency key per posting) and reversible only through reversing entries. No UPDATE/DELETE of posted ledger lines.

## Audit
16. `audit_logs` is append-only (trigger blocks UPDATE/DELETE/TRUNCATE even for superuser sessions). Configuration tables are audited by trigger; RPCs add semantic entries.

## Web
16a. CSP currently allows `'unsafe-inline'` scripts (required by Next.js without nonces). Moving to nonce-based CSP is a tracked follow-up; until then, never render user-provided HTML (`dangerouslySetInnerHTML` is banned for user content).
17. Security headers (CSP, HSTS, frame-ancestors none, nosniff, referrer policy) are set in `next.config.ts`. Redirect targets from `?next=` pass through `safeNext()`.
18. Public forms validate with zod, include a honeypot, and are rate-limited in Postgres (`check_rate_limit`). Sign-in, sign-up and password reset are limited per client IP **and** per target email in the app, because Supabase Auth only sees the server's IP. Client IPs come only from platform-set headers (`src/lib/request.ts`).
19. Email confirmation must be **enabled** in Supabase Auth (invitation acceptance relies on the verified email in the JWT).

## AI (Phase 5)
20. AI answers run with the asking user's permissions (RLS-scoped reads), cite record ids, label estimates, and never modify financial records without a separate, explicit, authorized user action.
