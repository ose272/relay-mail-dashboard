// Bulk features are retained for a future release, but disabled by default.
// Production campaign sending is on unless an explicit emergency off switch
// is configured. Pages deployments may omit optional vars at runtime.
export const campaignsEnabled=env=>env?.SENDAR_CAMPAIGNS_ENABLED!=='0';
