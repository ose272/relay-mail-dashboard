# Remove redundant campaign-day waiting

Migration 0056 removes the campaign-created-at plus allocation-day delay from the legacy sender readiness view. Allocation days remain stored as queue ordering/history; they no longer prevent an otherwise eligible account from sending. The legacy API no longer recreates a future campaign-day hold when no sender is ready.

The existing rolling 10-hour quota, configured account caps (currently default 20), account/message provider retry timestamps, explicit pauses, uncertain-send protection, in-flight exclusion and application usage budget remain enforced. This change does not reset quota counters or allow a quota-blocked sender to send again. It does not alter Sendar customer OAuth or customer sending.

Readiness caches are updated only for active/preparing campaigns. Wakeup times are recalculated for Sending/Scheduled campaigns without changing their status, never reviving cancelled/manual-paused campaigns or clearing an application-budget hold. The normal once-per-minute scheduler remains responsible for dispatch; no new polling or automatic campaigns are introduced.

Tests cover immediate future-day claims, atomic caps after a confirmed send, uncertain history retaining capacity, provider/message retries, manual pauses and migration preservation of cached usage and cancelled campaigns. Existing quota, scheduler and customer isolation regression tests also remain in the suite.
