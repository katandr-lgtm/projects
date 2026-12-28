// What the owner page shows about emails and upgrade attempts, worked out from the events and notices tables.
// No database access here, so it is easy to test.

// The text logged in the events table -> the name shown on the owner page.
const EMAIL_NAMES = {
  'welcome email': 'Welcome',
  'first link reminder': 'First link reminder',
  'near limit email': '800 clicks',
  'over limit email': '1,000 clicks',
  'double limit email': '2,000 clicks',
  'Pro welcome email': 'Pro started',
  'Pro ended email': 'Pro ended',
  'password reset email': 'Password reset',
};
export const EMAIL_TYPES = Object.values(EMAIL_NAMES);

// Notices are written just before an email goes out. The limit emails were not in the events table at first,
// so for those the notice is the only trace: it gives the month, not the time or the result.
const NOTICE_NAMES = { warn: '800 clicks', over: '1,000 clicks', double: '2,000 clicks', first_link_reminder: 'First link reminder' };

const monthOf = (ts) => new Date(Number(ts)).toISOString().slice(0, 7);

function fromEvent(e) {
  const detail = String(e.detail || '');
  const m = /(?:^|, )([^,]+?) (NOT )?sent$/.exec(detail);
  if (m && EMAIL_NAMES[m[1]]) return { name: EMAIL_NAMES[m[1]], ok: !m[2] };
  // Password resets before the result was recorded.
  if (e.type === 'forgot' && !detail) return { name: 'Password reset', ok: null };
  return null;
}

// Every email to customers, newest first: { account_id, name, ts, month, ok }.
// ok is null and/or ts is 0 where that was not recorded.
export function emailLog(events, notices) {
  const out = [];
  const seen = new Set();
  for (const e of events) {
    const m = fromEvent(e);
    if (!m) continue;
    const month = monthOf(e.ts);
    out.push({ account_id: e.account_id, name: m.name, ts: Number(e.ts), month, ok: m.ok });
    seen.add(`${e.account_id}|${m.name}|${month}`).add(`${e.account_id}|${m.name}|once`);
  }
  for (const n of notices) {
    const name = NOTICE_NAMES[n.kind];
    if (!name || seen.has(`${n.account_id}|${name}|${n.month}`)) continue;
    out.push({ account_id: n.account_id, name, ts: 0, month: n.month === 'once' ? '' : n.month, ok: null });
  }
  const key = (x) => (x.ts ? new Date(x.ts).toISOString() : x.month);
  return out.sort((a, b) => (key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0));
}

// How far a customer got with Pro. "tried" means they pressed Upgrade to Pro; looking at the plan page is not a try.
// a: account row plus paying, plan_views, checkouts, checkout_errors, paid_events, chose_pro.
export function upgradeState(a) {
  const paid = Boolean(a.paying || a.paid_events || a.stripe_subscription_id || a.sub_status === 'canceled');
  const tried = Boolean(paid || a.checkouts || a.checkout_errors);
  const looked = Boolean(tried || a.plan_views || a.chose_pro);
  const s = { looked, tried, paid };
  if (a.paying) return { ...s, label: 'Paying', cls: 'ok' };
  if (paid) return { ...s, label: 'Was on Pro, stopped', cls: 'warn' };
  if (a.checkouts) return { ...s, label: 'Tried, did not pay', cls: 'warn' };
  if (a.checkout_errors) return { ...s, label: 'Tried, payment page failed', cls: 'bad' };
  if (a.plan === 'pro') return { ...s, label: 'Pro given by you', cls: 'ok' };
  if (a.chose_pro) return { ...s, label: 'Chose Pro at signup, did not continue', cls: 'warn' };
  if (a.plan_views) return { ...s, label: 'Only looked at the plan page', cls: '' };
  return { ...s, label: 'No attempt recorded', cls: 'muted' };
}
