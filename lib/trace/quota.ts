/**
 * Daily FINRA budget for TRACE-only accounts (trace.mmglobal.us sign-ups).
 *
 * Every TRACE search is answered by FINRA's public data service from this host's
 * one IP. Outside users share that IP with the owner, so one heavy user could get
 * it throttled or blocked and break TRACE for everyone. Full members are not
 * counted. The budget is counted in CUSIP-days (one CUSIP on one business day =
 * one FINRA request), per user, per UTC day.
 *
 * In-memory: a container restart resets it. That is acceptable for a politeness
 * cap; it is not a billing control. Override with TRACE_DAILY_CUSIP_DAYS.
 */
const DEFAULT_LIMIT = 5000;

function limit(): number {
  const n = Number(process.env.TRACE_DAILY_CUSIP_DAYS);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_LIMIT;
}

const used = new Map<string, { day: string; n: number }>();

/** Reserve `n` CUSIP-days for `userId`; false (nothing reserved) if over budget. */
export function takeTraceBudget(userId: string, n: number, now = new Date()): boolean {
  const day = now.toISOString().slice(0, 10);
  const cur = used.get(userId);
  const spent = cur && cur.day === day ? cur.n : 0;
  if (spent + n > limit()) return false;
  used.set(userId, { day, n: spent + n });
  return true;
}

export function traceBudgetLimit(): number {
  return limit();
}

/** Test hook. */
export function resetTraceBudget(): void {
  used.clear();
}
