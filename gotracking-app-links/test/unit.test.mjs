import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAmazonUrl, toCartUrl, buildAppLinks, detectClient, validSlug, slugify, openPage, verifyStripeSignature, marketplaceOf } from '../worker.js';
import { afterLogin, senderFor, usageNotices, verifyResendSignature } from '../worker.js';
import * as emails from '../emails.js';
import { EMAIL_FLOW, EMAIL_TYPES, emailLog, trackLinks, upgradeState } from '../owner-stats.js';

const ATTR = 'maas=maas_adg_api_123_static_9_99&ref_=aa_maas&tag=maas&aa_campaignid=c1&aa_adgroupid=g1&aa_creativeid=cr1';

test('product link keeps every Attribution parameter and is normalized', () => {
  const p = parseAmazonUrl(`https://www.amazon.com/Some-Product-Name/dp/B0ABCDEF12/ref=sr_1_3?${ATTR}&th=1`);
  assert.equal(p.kind, 'product');
  assert.equal(p.asin, 'B0ABCDEF12');
  assert.equal(p.market, 'amazon.com');
  assert.ok(p.hasAttribution);
  const u = new URL(p.url);
  assert.equal(u.pathname, '/dp/B0ABCDEF12');
  for (const k of ['maas', 'ref_', 'tag', 'aa_campaignid', 'aa_adgroupid', 'aa_creativeid', 'th']) assert.ok(u.searchParams.has(k), k);
  assert.equal(u.searchParams.get('maas'), 'maas_adg_api_123_static_9_99');
});

test('other marketplaces, missing scheme and gp/product', () => {
  const p = parseAmazonUrl('amazon.de/gp/product/b0abcdef12?maas=x');
  assert.equal(p.url, 'https://www.amazon.de/dp/B0ABCDEF12?maas=x');
  assert.equal(parseAmazonUrl('https://smile.amazon.co.uk/dp/B0ABCDEF12').market, 'amazon.co.uk');
  assert.equal(marketplaceOf('www.amazon.com.au'), 'amazon.com.au');
  assert.equal(marketplaceOf('amazon.fake.com'), null);
});

test('store, search and cart kinds', () => {
  assert.equal(parseAmazonUrl('https://www.amazon.com/stores/Brand/page/1234-ABCD?' + ATTR).kind, 'store');
  assert.equal(parseAmazonUrl('https://www.amazon.com/s?k=garlic+press&' + ATTR).kind, 'search');
  const c = parseAmazonUrl('https://www.amazon.com/gp/aws/cart/add.html?ASIN.1=B0ABCDEF12&Quantity.1=1&maas=x');
  assert.equal(c.kind, 'cart');
  assert.equal(c.asin, 'B0ABCDEF12');
});

test('product to add-to-cart keeps Attribution', () => {
  const c = toCartUrl(parseAmazonUrl(`https://www.amazon.com/dp/B0ABCDEF12?${ATTR}`));
  const u = new URL(c.url);
  assert.equal(u.pathname, '/gp/aws/cart/add.html');
  assert.equal(u.searchParams.get('ASIN.1'), 'B0ABCDEF12');
  assert.equal(u.searchParams.get('aa_campaignid'), 'c1');
  assert.throws(() => toCartUrl(parseAmazonUrl('https://www.amazon.com/s?k=x')));
});

test('rejects non-Amazon and flags short links', () => {
  assert.throws(() => parseAmazonUrl('https://evil.example.com/dp/B0ABCDEF12'), /Only Amazon/);
  assert.throws(() => parseAmazonUrl('https://amzn.to/3abc'), /SHORT_LINK/);
  assert.throws(() => parseAmazonUrl('javascript:alert(1)'));
});

test('app links carry the full destination', () => {
  const dest = `https://www.amazon.com/dp/B0ABCDEF12?${ATTR}`;
  const l = buildAppLinks(dest);
  assert.equal(l.ios, `com.amazon.mobile.shopping.web://www.amazon.com/dp/B0ABCDEF12?${ATTR}`);
  assert.ok(l.android.startsWith(`intent://www.amazon.com/dp/B0ABCDEF12?${ATTR}#Intent;scheme=com.amazon.mobile.shopping.web;package=com.amazon.mShop.android.shopping;`));
  assert.ok(l.android.includes('S.browser_fallback_url=' + encodeURIComponent(dest)));
  assert.equal(l.web, dest);
});

test('client detection', () => {
  const ig = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.0';
  assert.deepEqual(detectClient(ig), { os: 'ios', app: 'instagram', bot: false, inApp: true });
  assert.equal(detectClient('Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36').inApp, false);
  assert.equal(detectClient('Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36').inApp, true);
  const tt = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Mobile Safari/537.36 trill_340 BytedanceWebview/d8a21c6';
  assert.equal(detectClient(tt).app, 'tiktok');
  assert.equal(detectClient(tt).os, 'android');
  const fb = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Mobile/15E148 [FBAN/FBIOS;FBAV/460.0]';
  assert.equal(detectClient(fb).app, 'facebook');
  assert.equal(detectClient('facebookexternalhit/1.1').bot, true);
  assert.equal(detectClient('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15').os, 'desktop');
});

test('slugs', () => {
  assert.equal(slugify('Acme Kitchen!'), 'acme-kitchen');
  assert.ok(validSlug('acme'));
  assert.ok(!validSlug('app'));
  assert.ok(!validSlug('ab'));
  assert.ok(!validSlug('-acme'));
});

test('open page escapes the destination safely', () => {
  const dest = 'https://www.amazon.com/dp/B0ABCDEF12?maas=</script><script>alert(1)</script>';
  const page = openPage({}, new URL(dest).toString(), { os: 'ios' });
  assert.ok(!page.includes('<script>alert(1)'));
});

test('Stripe signature check', async () => {
  const secret = 'whsec_abc';
  const body = '{"id":"evt_1"}';
  const t = Math.floor(Date.now() / 1000);
  const { createHmac } = await import('node:crypto');
  const sig = createHmac('sha256', secret).update(`${t}.${body}`).digest('hex');
  assert.equal(await verifyStripeSignature(body, `t=${t},v1=${sig}`, secret), true);
  assert.equal(await verifyStripeSignature(body, `t=${t},v1=${'0'.repeat(64)}`, secret), false);
  assert.equal(await verifyStripeSignature(body, `t=${t - 10000},v1=${sig}`, secret), false);
});

test('all emails use the EMAIL_FROM address, with an optional personal name', () => {
  const env = { EMAIL_FROM: 'GoTracking <support@gotracking.cc>', BRAND_NAME: 'GoTracking' };
  assert.equal(senderFor(env), 'GoTracking <support@gotracking.cc>');
  assert.equal(senderFor(env, 'Victoria from GoTracking'), 'Victoria from GoTracking <support@gotracking.cc>');
  assert.equal(senderFor({ EMAIL_FROM: 'support@gotracking.cc' }, 'Victoria'), 'Victoria <support@gotracking.cc>');
});

test('every client email: sender, button target, escaped name, no long dash', () => {
  const env = { BRAND_NAME: 'GoTracking' }; const base = 'https://go.gotracking.cc'; const name = '<b>X</b>';
  const cases = [
    [emails.welcomeEmail(env, base, name), '/app/links'], [emails.firstLinkReminderEmail(env, base, name), '/app/links'],
    [emails.nearLimitEmail(env, base, name, 800), '/app/billing'], [emails.overLimitEmail(env, base, name), '/app/billing'],
    [emails.doubleLimitEmail(env, base, name), '/app/billing'], [emails.proStartedEmail(env, base, name), '/app'],
    [emails.proEndedEmail(env, base, name), '/app/billing'],
  ];
  for (const [m, path] of cases) {
    assert.equal(m.from, 'Victoria from GoTracking');
    assert.deepEqual([...m.html.matchAll(/href="([^"]+)"/g)].map((x) => x[1]), [base + path], m.subject);
    assert.ok(m.html.includes('Hi &lt;b&gt;X&lt;/b&gt;,') && m.html.endsWith('<p>Victoria</p>'), m.subject);
    assert.ok(!/\u2014|undefined|null/.test(m.subject + m.html), m.subject);
  }
  assert.ok(emails.resetEmail(env, `${base}/reset?token=abc`, 'Ann', 2).html.includes(`href="${base}/reset?token=abc"`));
  const video = emails.firstLinkReminderEmail({ ...env, FIRST_LINK_VIDEO_URL: 'https://youtu.be/abc' }, base, name);
  assert.ok(video.html.includes('<a href="https://youtu.be/abc">how to create your first deep link</a>'));
});

test('a Free client gets one email at 800, 1,000 and 2,000 clicks, from support@', async () => {
  const seen = new Set(); const sent = []; const realFetch = globalThis.fetch;
  const DB = { prepare: (sql) => ({ bind: (...a) => ({ run: async () => {
    if (!/INTO notices/.test(sql)) return { meta: { changes: 1 } };
    const k = a.join('|'); const isNew = !seen.has(k); seen.add(k); return { meta: { changes: isNew ? 1 : 0 } };
  } }) }) };
  globalThis.fetch = async (url, o) => { sent.push(JSON.parse(o.body)); return new Response('{}'); };
  try {
    const env = { DB, RESEND_API_KEY: 'x', EMAIL_FROM: 'GoTracking <support@gotracking.cc>', BRAND_NAME: 'GoTracking' };
    const free = { id: 1, plan: 'free', email: 'a@example.com', name: 'Ann', slug: 'ann' };
    for (let c = 798; c <= 2005; c++) await usageNotices(env, free, c, 'https://go.gotracking.cc');
    assert.deepEqual(sent.map((m) => m.subject), ['Your links got 800 clicks, nice!', 'Your links passed 1,000 clicks', 'You\u2019re at double the Free limit']);
    assert.ok(sent.every((m) => m.from === 'Victoria from GoTracking <support@gotracking.cc>'));
  } finally { globalThis.fetch = realFetch; }
});

test('after login only our own workspace pages are opened', () => {
  assert.equal(afterLogin('/app/billing'), '/app/billing');
  for (const bad of [undefined, '', '/owner', '//evil.com', 'https://evil.com', '/app/../owner', '/app//evil.com', '/application']) assert.equal(afterLogin(bad), '/app');
});

test('owner page email log: results, old notices without a time, no doubles', () => {
  const t = Date.UTC(2026, 11, 10);
  const log = emailLog([
    { account_id: 1, ts: t, type: 'signup', detail: 'chose Pro on the signup page, welcome email NOT sent' },
    { account_id: 1, ts: t + 1, type: 'email', detail: 'over limit email sent' },
    { account_id: 1, ts: t + 2, type: 'forgot', detail: '' },
    { account_id: 1, ts: t + 3, type: 'forgot', detail: 'password reset email sent' },
    { account_id: 1, ts: t + 4, type: 'email', detail: 'first link reminder sent' },
    { account_id: 2, ts: t, type: 'signup', detail: '' },
  ], [
    { account_id: 1, month: '2026-12', kind: 'over' }, { account_id: 1, month: '2026-11', kind: 'over' },
    { account_id: 1, month: 'once', kind: 'first_link_reminder' }, { account_id: 1, month: '2026-12', kind: 'fairuse' },
  ]);
  assert.deepEqual(log.map((m) => [m.name, m.ok, m.ts ? m.ts - t : m.month]), [
    ['First link reminder', true, 4], ['Password reset', true, 3], ['Password reset', null, 2], ['1,000 clicks', true, 1], ['Welcome', false, 0], ['1,000 clicks', null, '2026-11'],
  ]);
});

test('every email the worker logs is known to the owner page', async () => {
  const { readFile } = await import('node:fs/promises');
  const src = await readFile(new URL('../worker.js', import.meta.url), 'utf8');
  const names = [...src.matchAll(/sendClientEmail\(env, \w+, '([^']+)'/g)].map((m) => m[1]);
  assert.ok(names.length >= 6);
  for (const n of names) assert.equal(emailLog([{ account_id: 1, ts: 1, type: 'email', detail: `${n} sent` }], []).length, 1, n);
});

test('upgrade state: looking is not trying', () => {
  const s = (a) => { const u = upgradeState({ plan: 'free', ...a }); return [u.label, u.looked, u.tried, u.paid]; };
  assert.deepEqual(s({}), ['No attempt recorded', false, false, false]);
  assert.deepEqual(s({ plan_views: 2 }), ['Only looked at the plan page', true, false, false]);
  assert.deepEqual(s({ checkouts: 1 }), ['Tried, did not pay', true, true, false]);
  assert.deepEqual(s({ checkout_errors: 1 }), ['Tried, payment page failed', true, true, false]);
  assert.deepEqual(s({ plan: 'pro' }), ['Pro given by you', false, false, false]);
  assert.deepEqual(s({ checkouts: 1, paid_events: 1 }), ['Was on Pro, stopped', true, true, true]);
  assert.deepEqual(s({ plan: 'pro', paying: true, paid_events: 1 }), ['Paying', true, true, true]);
});

test('a stored email replaces its activity entry and its notice', () => {
  const t = Date.UTC(2026, 11, 29);
  const row = { account_id: 1, ts: t, name: 'over limit email', ok: 1, opened_at: t + 5, clicked_at: null };
  const log = emailLog([{ account_id: 1, ts: t + 40, type: 'email', detail: 'over limit email sent' }], [{ account_id: 1, month: '2026-12', kind: 'over' }], [row]);
  assert.equal(log.length, 1);
  assert.deepEqual([log[0].name, log[0].ok, log[0].tracked, log[0].opened_at], ['1,000 clicks', true, true, t + 5]);
  const old = emailLog([{ account_id: 1, ts: t - 86400000, type: 'email', detail: 'over limit email sent' }], [], [row]);
  assert.deepEqual(old.map((m) => m.tracked), [true, false]);
});

test('every email type is a step of the flow, once', () => {
  assert.deepEqual(EMAIL_FLOW.flatMap((s) => s.names).sort(), [...EMAIL_TYPES].sort());
});

test('email tracking touches only our workspace links', () => {
  const base = 'https://go.gotracking.cc';
  const out = trackLinks(`<a href="${base}/app/billing">a</a><a href="${base}/app">b</a><a href="${base}/reset?token=x">c</a><a href="${base}/stop-reminders?a=1">d</a><a href="https://youtu.be/abc">e</a>`, base, 'TOK');
  assert.deepEqual([...out.matchAll(/href="([^"]+)"/g)].map((m) => m[1]),
    [`${base}/app/billing?e=TOK`, `${base}/app?e=TOK`, `${base}/reset?token=x`, `${base}/stop-reminders?a=1`, 'https://youtu.be/abc']);
  assert.ok(out.includes(`src="${base}/e/TOK.gif"`));
});

test('Resend webhook signature check', async () => {
  const { createHmac, randomBytes } = await import('node:crypto');
  const key = randomBytes(24); const secret = 'whsec_' + key.toString('base64');
  const body = '{"type":"email.delivered"}'; const t = Math.floor(Date.now() / 1000);
  const sign = (ts) => createHmac('sha256', key).update(`msg_1.${ts}.${body}`).digest('base64');
  const h = (ts, sig) => new Headers({ 'svix-id': 'msg_1', 'svix-timestamp': String(ts), 'svix-signature': sig });
  assert.equal(await verifyResendSignature(body, h(t, `v1,AAAA v1,${sign(t)}`), secret), true);
  assert.equal(await verifyResendSignature(body + ' ', h(t, `v1,${sign(t)}`), secret), false);
  assert.equal(await verifyResendSignature(body, h(t - 9999, `v1,${sign(t - 9999)}`), secret), false);
  assert.equal(await verifyResendSignature(body, h(t, `v1,${sign(t)}`), undefined), false);
});
