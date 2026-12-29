// The daily follow-ups against a real SQLite database, one simulated day at a time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { followUpEmail, FOLLOW_UPS } from '../emails.js';

const BASE = 'https://go.gotracking.cc';

function d1() {
  const db = new DatabaseSync(':memory:');
  const prepare = (sql) => {
    let args = [];
    const st = {
      bind: (...a) => { args = a; return st; },
      run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
      first: async () => db.prepare(sql).get(...args) || null,
      all: async () => ({ results: db.prepare(sql).all(...args) }),
    };
    return st;
  };
  return { raw: db, prepare, batch: async (list) => { const out = []; for (const s of list) out.push(await s.run()); return out; } };
}

let copy = 0;
async function world(t, start) {
  // A fresh copy of the module, because it remembers that the tables exist.
  const { default: worker, sendFollowUps, usageNotices } = await import(`../worker.js?copy=${++copy}`);
  const DB = d1(); const sent = [];
  const env = { DB, RESEND_API_KEY: 'x', APP_SECRET: 's'.repeat(40), EMAIL_FROM: 'GoTracking <support@gotracking.cc>', BRAND_NAME: 'GoTracking', PUBLIC_ORIGIN: BASE };
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(start) });
  t.mock.method(globalThis, 'fetch', async (u, o) => { sent.push({ day: new Date().toISOString().slice(0, 10), ...JSON.parse(o.body) }); return new Response('{}'); });
  const ctx = { waitUntil() {}, passThroughOnException() {} };
  await worker.scheduled({}, env); // creates the tables
  DB.raw.prepare(`INSERT INTO accounts (id, slug, name, email, pass_hash, plan, status, created_at) VALUES (1, 'ann', 'Ann', 'ann@example.com', 'x', 'free', 'active', 1)`).run();
  let total = 0;
  const click = async (n) => {
    total += n;
    const month = new Date().toISOString().slice(0, 7);
    DB.raw.prepare('INSERT INTO usage (account_id, month, clicks) VALUES (1, ?, ?) ON CONFLICT(account_id, month) DO UPDATE SET clicks = excluded.clicks').run(month, total);
    DB.raw.prepare('INSERT INTO clicks (link_id, account_id, ts) VALUES (1, 1, ?)').run(Date.now());
    await usageNotices(env, { id: 1, plan: 'free', slug: 'ann', name: 'Ann', email: 'ann@example.com' }, total, BASE);
  };
  return { sent, click, DB, open: (u, o) => worker.fetch(new Request(u, o), env, ctx), cron: () => sendFollowUps(env), wait: (hours) => t.mock.timers.tick(hours * 3600000) };
}

test('active client over the limit: one email a day at most, a new text every second day', async (t) => {
  const w = await world(t, '2026-12-01T09:00:00Z');
  for (let i = 0; i < 20; i++) { await w.cron(); w.wait(3); await w.click(i === 0 ? 1050 : 10); await w.click(5); w.wait(21); }
  const days = w.sent.map((m) => m.day);
  assert.equal(new Set(days).size, days.length, 'never two on one day');
  assert.deepEqual(days, ['01', '03', '05', '07', '09', '11', '13', '15', '17', '19'].map((d) => `2026-12-${d}`));
  assert.equal(w.sent[0].subject, 'Your links passed 1,000 clicks');
  const follow = w.sent.slice(1).map((m) => m.subject);
  assert.equal(new Set(follow.slice(0, FOLLOW_UPS)).size, FOLLOW_UPS, 'all texts differ');
  assert.equal(follow[FOLLOW_UPS].replace(/[\d,]+/, ''), follow[0].replace(/[\d,]+/, ''), 'then the texts start again');
});

test('slow growth: one email each at 800, 1,000 and 2,000 clicks, from support@', async (t) => {
  const w = await world(t, '2026-12-01T10:00:00Z');
  for (const n of [799, 1, 5, 200, 500, 495, 5]) { await w.click(n); w.wait(24); }
  assert.deepEqual(w.sent.map((m) => m.subject), ['Your links got 800 clicks, nice!', 'Your links passed 1,000 clicks', 'You’re at double the Free limit']);
  assert.ok(w.sent.every((m) => m.from === 'Victoria from GoTracking <support@gotracking.cc>'));
});

test('800, 1,000 and 2,000 on one day: the client gets one email that day and the next one a day later', async (t) => {
  const w = await world(t, '2026-12-01T10:00:00Z');
  await w.click(810); await w.click(400); await w.click(900);
  assert.deepEqual(w.sent.map((m) => m.subject), ['Your links got 810 clicks, nice!']);
  w.wait(23); await w.cron(); await w.click(1); await w.cron();
  assert.deepEqual(w.sent.map((m) => m.subject).slice(1), ['You’re at double the Free limit']);
});

test('no follow-up without clicks, on Pro, or after the client stopped them', async (t) => {
  const w = await world(t, '2026-12-01T09:00:00Z');
  await w.click(1100); for (let i = 0; i < 5; i++) w.wait(24);
  await w.cron(); assert.equal(w.sent.length, 1, 'no clicks, no email');
  await w.click(1); w.DB.raw.exec(`UPDATE accounts SET plan = 'pro'`);
  await w.cron(); assert.equal(w.sent.length, 1, 'Pro, no email');
  w.DB.raw.exec(`UPDATE accounts SET plan = 'free'`);
  await w.cron(); assert.equal(w.sent.length, 2);
  const stop = /href="([^"]*unsubscribe[^"]*)"/.exec(w.sent[1].html)[1].replace(/&amp;/g, '&');
  const off = () => w.DB.raw.prepare(`SELECT COUNT(*) AS n FROM notices WHERE kind = 'no_followups'`).get().n;
  assert.equal((await w.open(stop.replace(/.$/, (c) => (c === '0' ? '1' : '0')), { method: 'POST' })).status, 404);
  assert.equal((await w.open(stop)).status, 200); assert.equal(off(), 0, 'opening the link changes nothing');
  assert.equal((await w.open(stop, { method: 'POST' })).status, 200); assert.equal(off(), 1);
  for (let i = 0; i < 4; i++) w.wait(24);
  await w.click(1); await w.cron(); assert.equal(w.sent.length, 2, 'stopped');
});

test('an unsubscribed client gets no 800, 1,000 or 2,000 clicks email, also in later months', async (t) => {
  const w = await world(t, '2026-12-01T09:00:00Z');
  await w.click(800); assert.equal(w.sent.length, 1);
  const link = /href="([^"]*unsubscribe[^"]*)"/.exec(w.sent[0].html)[1].replace(/&amp;/g, '&');
  assert.equal(w.sent[0].headers['List-Unsubscribe'], `<${link}>`);
  await w.open(link, { method: 'POST' });
  for (const n of [1, 300, 1000]) { w.wait(24); await w.click(n); await w.cron(); }
  w.wait(24 * 31); await w.click(1); await w.cron();
  assert.equal(w.sent.length, 1);
});

test('every follow-up: Upgrade to Pro opens the billing page, name is escaped, no long dash', () => {
  for (let n = 1; n <= FOLLOW_UPS; n++) {
    const m = followUpEmail({ BRAND_NAME: 'GoTracking' }, BASE, '<b>X</b>', 1234, n, `${BASE}/unsubscribe?a=1&s=ab`);
    assert.deepEqual([...m.html.matchAll(/href="([^"]+)"/g)].map((x) => x[1]), [`${BASE}/app/billing`, `${BASE}/unsubscribe?a=1&amp;s=ab`]);
    assert.ok(m.html.includes('Hi &lt;b&gt;X&lt;/b&gt;,') && m.html.includes('<p>Victoria</p>'));
    assert.ok(!/\u2014|undefined/.test(m.subject + m.html));
  }
});
