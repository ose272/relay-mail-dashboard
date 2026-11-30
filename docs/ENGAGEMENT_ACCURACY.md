# Engagement accuracy

Open tracking measures a request for a signed one-pixel image, not human reading. Privacy prefetching and security scanning can create requests without engagement, while blocked images can hide real reads. Historical events contain no reliable human/bot classification and cannot retrospectively establish a human open rate. The legacy dashboard labels opens and clicks as estimates and preserves all original event data.

## Matched campaign replies

After migration 0055, incoming IMAP messages are classified from their MIME headers. Auto-Submitted responses, known responder headers, mailing-list traffic, delivery/disposition reports, daemon senders and common automatic-response subjects are excluded from candidate replies. Candidate means no detected automation, not a guarantee of a human author.

An evidence record requires all of the following:

- An incoming message with a Message-ID and candidate classification.
- Its actual sender matches the campaign recipient, and it arrived in the campaign's sending account.
- Its In-Reply-To or References contains the original campaign delivery Message-ID.
- Its date is at or after the campaign send/attempt timestamp.

An explicit parent match takes precedence over older campaign IDs in References. Same subject or same conversation alone is insufficient. Outgoing dashboard/mobile replies do not count as incoming engagement. Each campaign delivery contributes at most once even if the recipient replies repeatedly or the mailbox is synced again. The rate includes only confirmed sent deliveries and excludes known bounces. Sending/uncertain evidence waits until the original send is confirmed. Per-plan and overall rates use the same evidence.

The original approximate reply counters remain available as `legacyReplies` and are clearly separated in the interface. Existing messages start unverified because automation headers were not previously stored. New manual syncs classify fetched messages. Opening an existing conversation rechecks up to its latest 100 messages once, preserving incremental checkpoints; loading older history rechecks that page as well. This avoids silently treating old unclassified data as verified and avoids a full scan of all 443 mailboxes.

Metrics query the indexed evidence table rather than all campaign deliveries or message bodies. No extra background polling, new scheduled mailbox scanning or automatic sending is introduced. Sendar customer UI/OAuth is unchanged.

## Remaining limits

Missing/rewritten reply headers or sender aliases can cause undercounting. Automation without identifying headers can still be counted. A forged header cannot establish human identity; this is campaign attribution, not cryptographic sender authentication. Reply counts cover only mail that successfully synced, including Spam only when enabled. The numerator counts unique replied deliveries, not unique people across multiple campaigns. A confirmed SMTP send is not proof of Inbox placement.

Standards: [RFC 5322 identification fields](https://www.rfc-editor.org/rfc/rfc5322.html#section-3.6.4), [RFC 3834 automatic responses](https://www.rfc-editor.org/rfc/rfc3834.html), and [Apple Mail Privacy Protection](https://www.apple.com/legal/privacy/data/en/mail-privacy-protection/).
