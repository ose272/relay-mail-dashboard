// One lane per mailbox, up to the requested 250+ account fan-out. The worker
// still enforces a per-mailbox lock, so increasing this cannot double-send
// through a single account.
export const SEND_CONCURRENCY = 256;
export const SENDS_PER_INVOCATION = 2250;
export const MAX_SEND_ATTEMPTS = 4500;
