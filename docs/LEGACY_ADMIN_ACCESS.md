# Private Relay Mail access

The exact production host `relay-mail-dashboard-9uo.pages.dev` serves the legacy administrator dashboard and its original app-password account APIs. Sign in at `/login` with the existing dashboard password. Never enter a Google password here.

Sendar remains on `sendar.com.de`, using its existing customer workspace and Google OAuth flows. `ADMIN_LOGIN_DISABLED=1` remains configured: the legacy exception is enforced in code for the exact hostname only, never preview hosts or Sendar. Owner cookies are host-only; customer cookies cannot authorize legacy data. Customer auth and OAuth endpoints are unavailable on the legacy host. The legacy HTML is protected and marked no-store/noindex; only compiled assets are public.

`npm run frontend:build` builds Sendar, then stages the original Mail Dash interface under `/relay-admin/` with its own asset paths and admin login. Run the normal Pages deployment after the backend tests. The deployment contains both host-specific frontends; the data and authorization routes remain separate. This is logical host separation within the existing Pages project and database, not a newly provisioned infrastructure boundary.

Restoration does not resume campaigns, remove review holds, reset sending usage, check mailboxes or migrate credentials. The November 30 restoration verified 443 legacy accounts with saved credentials using aggregate-only queries. Credential validity and provider health were not retested.

Regression coverage is in `src/legacy-admin.test.mjs`: exact-host access, customer-cookie rejection, Sendar/preview blocking, same-origin rate-limited login, host-only cookies and authenticated cron access. All 190 prior backend tests and 5 restoration tests passed before deployment. Deployment: `4140c1a6`.
