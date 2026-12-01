# Controlled Google demo access

GOOGLE_MODIFY_REVIEW_EMAILS is a comma-separated list of exact approved Sendar login identities (trimmed, case-insensitive). It falls back to the original GOOGLE_MODIFY_REVIEW_EMAIL setting. Production permits support.sendar@gmail.com and stephenedeh22@gmail.com as demo workspace owners. Unverified Gmail access is not open to arbitrary registered Sendar users.

Approved owners can connect additional Gmail mailboxes through explicit Google consent. The allowlist gates the Sendar customer at OAuth start and callback; background dispatch rechecks the workspace owner's approval. The mailbox address need not match the Sendar login. Each mailbox remains bound to its owning workspace; another customer's existing connection cannot be taken over. Google's test-user/consent restrictions still apply. When the Google project is in Testing, add each demonstration Gmail identity to its Google test users. This app setting does not bypass Google restrictions.

Accounts -> Connect account starts Google consent directly, using the same validated Google authorization helper as the mailbox panel. Errors appear in the main page banner. The callback returns to Accounts. Users select From for individual contact messages; replies use the conversation mailbox. Campaigns remain disabled.

Do not commit production Wrangler credentials/configuration. Reproduce the non-secret review-access settings in hosting when provisioning a deployment. Google's reviewer access still needs an agreed identity/access method; the owner allowlist is not proof that reviewers can access the app.
