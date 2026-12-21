/**
 * Days an expired share link (and its files) is kept before being purged from
 * disk and from the owner's "My files" page. EXPIRED_RETENTION_DAYS, default 30;
 * 0 purges at the next cleanup run.
 */
export function expiredRetentionDays() {
  const raw = process.env.EXPIRED_RETENTION_DAYS;
  if (raw === undefined || raw.trim() === "") return 30;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 30;
}
