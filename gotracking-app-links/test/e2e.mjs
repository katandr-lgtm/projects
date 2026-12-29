// End-to-end check against a running `npx wrangler dev --local` (http://localhost:8787).
// Run: node test/e2e.mjs
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';

const BASE = process.env.BASE || 'http://localhost:8787';
const WHSEC = process.env.STRIPE_WEBHOOK_SECRET || 'whsec_test_local';
const IG = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 330.0.0.0';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Mobile Safari/537.36 trill_340 BytedanceWebview/d8a21c6';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 Version/17.5 Safari/605.1.15';
const ATTR = 'maas=maas_adg_api_5551_static_9_99&ref_=aa_maas&tag=maas&aa_campaignid=cmp1&aa_adgroupid=adg1&aa_creativeid=cr1';
const slug = 'e2e' + Date.now().toString(36);
let jar = '';

async function req(path, { method = 'GET', body, ua, headers = {} } = {}) {
  const h = { 'User-Agent': ua || MAC, Cookie: jar, ...headers };
  if (body && !(typeof body === 'string')) { h['Content-Type'] = 'application/x-www-form-urlencoded'; body = new URLSearchParams(body).toString(); }
  const r = await fetch(BASE + path, { method, body, headers: h, redirect: 'manual' });
  const sc = r.headers.get('set-cookie');
  if (sc) jar = sc.split(';')[0];
  return { status: r.status, loc: r.headers.get('location'), text: await r.text() };
}

// Sign up
let r = await req('/signup', { method: 'POST', body: { name: 'E2E Brand', slug, email: `${slug}@example.com`, password: 'password123' } });
assert.equal(r.status, 303, 'signup redirects');
assert.ok(jar.startsWith('gt_s='), 'session cookie');
r = await req('/app');
assert.equal(r.status, 200);
assert.ok(r.text.includes('Free plan'));

// Duplicate slug is refused
const saved = jar; jar = '';
r = await req('/signup', { method: 'POST', body: { name: 'X', slug, email: `other${slug}@example.com`, password: 'password123' } });
assert.equal(r.status, 400); assert.ok(r.text.includes('taken'));

// The upgrade link from an email opens the billing page, also after login (and after a wrong password)
r = await req('/app/billing');
assert.equal(r.loc, '/login?next=%2Fapp%2Fbilling');
r = await req(r.loc);
assert.ok(r.text.includes('name="next" value="/app/billing"'), 'login keeps the page');
r = await req('/login', { method: 'POST', body: { email: `${slug}@example.com`, password: 'wrong-one', next: '/app/billing' } });
assert.ok(r.loc.includes('next=%2Fapp%2Fbilling') && r.loc.includes('err='));
r = await req('/login', { method: 'POST', body: { email: `${slug}@example.com`, password: 'password123', next: '/app/billing' } });
assert.equal(r.loc, '/app/billing');
r = await req(r.loc);
assert.equal(r.status, 200); assert.ok(r.text.includes('Plan and billing'));
jar = saved;

// Create links
r = await req('/app/links', { method: 'POST', body: { url: `https://www.amazon.com/Garlic-Press/dp/B0ABCDEF12/ref=sr_1_1?${ATTR}`, label: 'IG ads', code: 'summer' } });
assert.ok(r.loc.includes('ok='), 'link created: ' + r.loc);
r = await req('/app/links', { method: 'POST', body: { url: `https://www.amazon.de/dp/B0ABCDEF12?${ATTR}`, cart: '1', code: 'cart' } });
assert.ok(r.loc.includes('ok='));
r = await req('/app/links', { method: 'POST', body: { url: 'https://www.amazon.com/stores/page/ABC' } });
assert.ok(new URL(r.loc, BASE).searchParams.get('ok').includes('no Amazon Attribution tag'), 'warns about missing tag');
r = await req('/app/links', { method: 'POST', body: { url: 'https://example.com/x' } });
assert.ok(r.loc.includes('err='), 'rejects non-Amazon');
r = await req('/app/links', { method: 'POST', body: { url: 'https://www.amazon.com/dp/B0ABCDEF12', code: 'summer' } });
assert.ok(r.loc.includes('err='), 'duplicate ending refused');

r = await req('/app/links');
assert.ok(r.text.includes(`/${slug}/summer`));
assert.ok(r.text.includes('Attribution ✓'));
assert.ok(r.text.includes('No Attribution tag'));

// The redirect
const dest = `https://www.amazon.com/dp/B0ABCDEF12?${ATTR}`;
r = await req(`/${slug}/summer`, { ua: IG });
assert.equal(r.status, 200);
assert.ok(r.text.includes(JSON.stringify(`com.amazon.mobile.shopping.web://www.amazon.com/dp/B0ABCDEF12?${ATTR}`).replace(/&/g, '\\u0026')), 'iOS app link with every tag');
assert.ok(r.text.includes(JSON.stringify(dest).replace(/&/g, '\\u0026')), 'web fallback with every tag');

r = await req(`/${slug}/summer`, { ua: ANDROID });
assert.ok(r.text.includes('intent://www.amazon.com/dp/B0ABCDEF12?'), 'android intent');
assert.ok(r.text.includes('package=com.amazon.mShop.android.shopping'));

r = await req(`/${slug}/summer`, { ua: MAC });
assert.equal(r.status, 302); assert.equal(r.loc, dest, 'desktop goes straight to Amazon with tags');

r = await req(`/${slug}/cart`, { ua: MAC });
assert.ok(r.loc.startsWith('https://www.amazon.de/gp/aws/cart/add.html?ASIN.1=B0ABCDEF12&Quantity.1=1&maas='), r.loc);

r = await req(`/${slug}/summer`, { ua: 'facebookexternalhit/1.1' });
assert.equal(r.status, 302); assert.equal(r.loc, dest, 'bots go straight to Amazon');
r = await req(`/${slug}/summer`, { ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36' });
assert.equal(r.status, 302); assert.ok(r.loc.startsWith('intent://www.amazon.com/dp/B0ABCDEF12?'), 'Android Chrome gets the intent link directly');

r = await req(`/${slug}/nope`);
assert.equal(r.status, 404);

// Clicks are counted (bots are not): 5 human clicks so far (4 on summer, 1 on cart)
await new Promise((s) => setTimeout(s, 500));
r = await req('/app/links');
const linkId = r.text.match(new RegExp(`/${slug}/summer"[\\s\\S]*?/app/links/(\\d+)"`))[1];
r = await req('/app');
assert.match(r.text, /<b>5 <span class="muted"[^>]*>of 1,000/, "usage shows 5 of 1,000");

// Over the Free limit links keep working
const N = 1000;
for (let i = 0; i < N; i += 50) {
  await Promise.all(Array.from({ length: 50 }, () => fetch(`${BASE}/${slug}/summer`, { headers: { 'User-Agent': MAC }, redirect: 'manual' }).then((x) => x.text())));
}
await new Promise((s) => setTimeout(s, 1000));
r = await req(`/${slug}/summer`, { ua: MAC });
assert.equal(r.status, 302, 'still redirects over the limit');
r = await req('/app');
assert.ok(r.text.includes('You passed the Free limit'), 'dashboard asks to upgrade');

// Stats page
r = await req(`/app/links/${linkId}`);
assert.equal(r.status, 200);
assert.ok(r.text.includes('Instagram') && r.text.includes('TikTok'), 'stats by app');
assert.ok(r.text.includes('<svg') && r.text.includes('Download QR code'), 'QR code on link page');
r = await req(`/app/links/${linkId}/qr.svg`);
assert.equal(r.status, 200); assert.ok(r.text.startsWith('<svg'), 'QR download');

// Workspace pages
r = await req('/app');
assert.ok(r.text.includes('Clicks per day') && r.text.includes('Top links this month'), 'overview');
for (const p of ['/app/billing', '/app/settings', '/app/help']) {
  r = await req(p); assert.equal(r.status, 200, p);
}
r = await req('/app/links.csv');
assert.equal(r.status, 200); assert.ok(r.text.startsWith('short_link,') && r.text.includes(`/${slug}/summer`), 'CSV export');
r = await req('/app/settings/profile', { method: 'POST', body: { name: 'E2E Brand Renamed', email: `${slug}@example.com` } });
assert.ok(r.loc.includes('ok='), 'profile saved');
r = await req('/app/settings/password', { method: 'POST', body: { current: 'wrong-pass', password: 'newpassword1' } });
assert.ok(r.loc.includes('err='), 'wrong current password refused');
r = await req('/app/settings/password', { method: 'POST', body: { current: 'password123', password: 'newpassword1' } });
assert.ok(r.loc.includes('ok='), 'password changed');
r = await req('/app');
assert.equal(r.status, 200, 'still logged in after password change');
assert.ok(r.text.includes('E2E Brand Renamed'));

// Edit destination
r = await req(`/app/links/${linkId}/update`, { method: 'POST', body: { url: `https://www.amazon.com/s?k=garlic+press&${ATTR}`, label: 'Search now' } });
assert.ok(r.loc.includes('ok='));

// Stripe webhook: upgrade, then cancel
const accountRow = await (async () => {
  // find our account id via owner page
  const keep = jar; jar = '';
  await req('/owner/login', { method: 'POST', body: { password: 'owner-test' } });
  const o = await req('/owner');
  const id = o.text.match(new RegExp(`<b>${slug}</b>[\\s\\S]*?/owner/accounts/(\\d+)`))[1];
  const ownerJar = jar; jar = keep;
  return { id, ownerJar };
})();
function signed(event) {
  const body = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', WHSEC).update(`${t}.${body}`).digest('hex');
  return { body, headers: { 'Stripe-Signature': `t=${t},v1=${sig}`, 'Content-Type': 'application/json' } };
}
r = await req('/stripe/webhook', { method: 'POST', body: '{}', headers: { 'Stripe-Signature': 't=1,v1=00' } });
assert.equal(r.status, 400, 'bad signature refused');
let ev = signed({ type: 'checkout.session.completed', data: { object: { mode: 'subscription', client_reference_id: accountRow.id, customer: 'cus_1', subscription: 'sub_1' } } });
r = await req('/stripe/webhook', { method: 'POST', ...ev });
assert.equal(r.status, 200);
r = await req('/app');
assert.ok(r.text.includes('Pro plan'), 'upgraded to Pro');
ev = signed({ type: 'customer.subscription.deleted', data: { object: { id: 'sub_1', customer: 'cus_1', status: 'canceled', metadata: { account_id: String(accountRow.id) } } } });
r = await req('/stripe/webhook', { method: 'POST', ...ev });
r = await req('/app');
assert.ok(r.text.includes('Free plan'), 'back to Free after cancel');

// Owner can pause; the link then shows Link paused
const userJar = jar; jar = accountRow.ownerJar;
r = await req(`/owner/accounts/${accountRow.id}`, { method: 'POST', body: { action: 'pause' } });
r = await req(`/${slug}/summer`, { ua: IG });
assert.ok(r.text.includes('Link paused'));
await req(`/owner/accounts/${accountRow.id}`, { method: 'POST', body: { action: 'activate' } });
r = await req('/owner');
assert.ok(r.text.includes('MRR'));
assert.ok(r.text.includes('Upgrade attempts') && r.text.includes('Emails by type') && r.text.includes('Latest emails'));
assert.ok(r.text.includes('Was on Pro, stopped'));
r = await req(`/owner/accounts/${accountRow.id}`);
for (const t of ['Emails to this customer', 'Clicks per day, last 30 days', 'clicks in total, all time', 'First link reminder', 'not sent', 'Welcome', '1,000 clicks', 'Pro started', 'Pro ended', 'Was on Pro, stopped']) assert.ok(r.text.includes(t), t);
jar = userJar;

// Cross-site POST is refused
r = await req('/app/links', { method: 'POST', body: { url: dest }, headers: { Origin: 'https://evil.example' } });
assert.equal(r.status, 403);

// Email tracking: the open picture always answers, an unsigned Resend report is refused
r = await req('/e/unknowntoken.gif'); assert.equal(r.status, 200);
r = await req('/app/billing?e=unknowntoken'); assert.equal(r.status, 200);
r = await req('/resend/webhook', { method: 'POST', body: '{}' }); assert.equal(r.status, 400);

// Public website
for (const p of ['/', '/pricing', '/brand-referral-bonus', '/terms', '/privacy']) {
  r = await req(p); assert.equal(r.status, 200, p);
}
r = await req('/');
assert.ok(r.text.includes('Create free account') || r.text.includes('Open your workspace'), 'home CTA');
r = await req('/sitemap.xml'); assert.ok(r.text.includes('<urlset'));

// Delete account
r = await req('/app/settings/delete', { method: 'POST', body: { password: 'newpassword1' } });
assert.equal(r.status, 303); assert.equal(r.loc, '/?deleted=1');
r = await req(`/${slug}/summer`, { ua: MAC });
assert.equal(r.status, 404, 'links gone after delete');

// Logged-out user cannot see the dashboard
jar = '';
r = await req('/app');
assert.equal(r.status, 303); assert.equal(r.loc, '/login');

console.log('E2E OK');
