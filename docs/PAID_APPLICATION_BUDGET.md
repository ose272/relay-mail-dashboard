# Paid application write budget

The owner explicitly approved 5,000,000 writes per UTC day and 40,000,000 writes over a rolling 31-day window on November 30, 2026. The read guard stays at 500,000,000 per day; Free-tier limits are unchanged. No send history, usage counters, rolling sender quotas, or provider retry timestamps are reset.

Every paid write path, including Inbox mutations, shares the exact daily ceiling. Effective write capacity for today is the smaller of 5,000,000 and 40,000,000 minus the preceding thirty UTC days' recorded writes. Today's usage is fetched fresh on each request. The prior-thirty-day aggregate uses a shared, short-lived per-binding cache (30 seconds); the cache changes at UTC midnight and failed lookups are not retained. Dashboard inspection remains possible during a hold, while sending and other mutations remain blocked.

The 31-day window avoids assuming that Cloudflare's billing cycle starts on a calendar-month boundary. This is an application guard based on tracked API usage, not a Cloudflare account-wide hard billing cap. CLI queries, migrations, other services/databases, late accounting and concurrent in-flight operations can add usage outside this accounting. Already-admitted sends must still record their outcomes, even if a threshold is crossed while they are in flight. Do not advertise the guard as a strict transactional reservation or guarantee of no overage.

The usage API reports `rolling31DayWrites` and `rolling31DayWriteLimit` in addition to the existing daily figures. A rolling-budget hold may persist across a daily reset until older usage leaves the window. Failure to check either daily or rolling usage fails closed.

At diagnosis the app recorded 1,543,845 writes today, exceeding the previous 1,500,000 daily guard. Cloudflare D1 was responding normally. The fix preserves that accounting and changes the authorized policy; it does not erase usage to make sending appear available.
