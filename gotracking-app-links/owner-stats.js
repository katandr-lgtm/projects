// What the owner page shows about emails and upgrade attempts, worked out from the events and notices tables.
// No database access here, so it is easy to test.

// The text logged in the events table -> the name shown on the owner page.
const EMAIL_NAMES = {
  'welcome email': 'Welcome',
  'first link reminder': 'First link reminder',
  'near limit email': '800 clicks',
  'over limit email': '1,000 clicks',
  'double limit email': '2,000 clicks',
  'pause warning 1 email': '3,000 clicks',
  'pause warning 2 email': '4,000 clicks',
  'pause warning 3 email': '4,500 clicks',
  'links paused email': '5,000 clicks, links paused',
  ...Object.fromEntries([1, 2, 3, 4].map((n) => [`after pause ${n} email`, `After the pause ${n}`])),
  'Pro welcome email': 'Pro started',
  'payment problem email': 'Payment problem',
  'Pro ended email': 'Pro ended',
  'password reset email': 'Password reset',
  ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((n) => [`follow-up ${n} email`, `Follow-up ${n}`])),
};
export const EMAIL_TYPES = Object.values(EMAIL_NAMES);
const GROUPS = { 'Follow-ups': 'Follow-up', 'After the pause': 'After the pause' };

// The steps of the email flow in the order a customer meets them, for the customer page.
export const EMAIL_FLOW = [
  ['Welcome', 'right after signup'],
  ['First link reminder', '1 to 2 days after signup, if there is no link yet'],
  ['800 clicks', 'Free plan, 800 clicks in a month'],
  ['1,000 clicks', 'Free plan, 1,000 clicks in a month'],
  ['Follow-ups', 'Free plan, 1,000 to 3,000 clicks and still getting clicks'],
  ['2,000 clicks', 'Free plan, 2,000 clicks in a month'],
  ['3,000 clicks', 'Free plan, first warning about the pause'],
  ['4,000 clicks', 'Free plan, second warning about the pause'],
  ['4,500 clicks', 'Free plan, last warning about the pause'],
  ['5,000 clicks, links paused', 'Free plan, when the links are paused'],
  ['After the pause', 'while paused: 1, 2, 3 and 10 days later'],
  ['Pro started', 'sent until 29 December 2026, now clients on Pro get no emails'],
  ['Payment problem', 'on Pro, when a payment fails'],
  ['Pro ended', 'when the Pro subscription ends'],
  ['Password reset', 'when they ask for it'],
].map(([label, when]) => ({ label, when, names: GROUPS[label] ? EMAIL_TYPES.filter((n) => n.startsWith(GROUPS[label])) : [label] }));

// Adds ?e=token to our own workspace links in an email, and the invisible picture that tells us it was opened.
// Other links (password reset, video, turning reminders off) stay as they are.
export function trackLinks(html, base, token) {
  if (!base) return html;
  const out = html.replace(/href="([^"]+)"/g, (all, href) =>
    (href === `${base}/app` || href.startsWith(`${base}/app/`)) && !/[?#]/.test(href) ? `href="${href}?e=${token}"` : all);
  return `${out}<img src="${base}/e/${token}.gif" width="1" height="1" alt="" style="display:block">`;
}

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

// Every email to customers, newest first: { account_id, name, ts, month, ok, tracked, delivered_at, opened_at, ... }.
// ok is null and/or ts is 0 where that was not recorded. rows are from the emails table; events and notices fill in
// the emails sent before that table existed, which have tracked: false.
export function emailLog(events, notices, rows = []) {
  const out = [];
  const seen = new Set();
  const stored = new Map();
  for (const x of rows) {
    const name = EMAIL_NAMES[x.name] || x.name;
    const month = monthOf(x.ts);
    out.push({ ...x, name, ts: Number(x.ts), month, ok: Boolean(x.ok), tracked: true });
    const key = `${x.account_id}|${name}`;
    stored.set(key, [...(stored.get(key) || []), Number(x.ts)]);
    seen.add(`${key}|${month}`).add(`${key}|once`);
  }
  for (const e of events) {
    const m = fromEvent(e);
    // The same email is also in the activity, written a moment later.
    if (!m || (stored.get(`${e.account_id}|${m.name}`) || []).some((ts) => Math.abs(ts - e.ts) < 120000)) continue;
    const month = monthOf(e.ts);
    out.push({ account_id: e.account_id, name: m.name, ts: Number(e.ts), month, ok: m.ok, tracked: false });
    seen.add(`${e.account_id}|${m.name}|${month}`).add(`${e.account_id}|${m.name}|once`);
  }
  for (const n of notices) {
    const name = NOTICE_NAMES[n.kind];
    if (!name || seen.has(`${n.account_id}|${name}|${n.month}`)) continue;
    out.push({ account_id: n.account_id, name, ts: 0, month: n.month === 'once' ? '' : n.month, ok: null, tracked: false });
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
