// GoTracking App Links
// Multi-client deep link service for Amazon sellers.
// One Cloudflare Worker + one D1 database (binding DB). Stripe for billing, Resend for email.
//
// Addresses:
//   /                     landing and pricing
//   /signup /login /logout /forgot /reset
//   /app                  client dashboard
//   /owner                owner page (OWNER_PASSWORD)
//   /stripe/webhook       Stripe events
//   /<client>/<code>      client links (the redirect)

// ---------------------------------------------------------------------------
// Settings you may want to change
// ---------------------------------------------------------------------------

export const PLANS = {
  free: { key: 'free', name: 'Free', price: 0, clickLimit: 1000, label: '1,000 clicks per month' },
  // Sold as "unlimited". clickLimit is the fair-use cap: crossing it only emails the owner.
  pro: { key: 'pro', name: 'Pro', price: 10, clickLimit: 200000, label: 'Unlimited clicks' },
};

const CONFIG = {
  warnShare: 0.8, // email a Free client at 80% of the monthly clicks
  sessionDays: 30,
  resetHours: 2,
  pbkdf2Iterations: 100000, // the Workers runtime maximum
  keepClicksDays: 400,
};

// Amazon marketplaces the service accepts as destinations.
export const MARKETPLACES = {
  'amazon.com': 'United States',
  'amazon.ca': 'Canada',
  'amazon.com.mx': 'Mexico',
  'amazon.com.br': 'Brazil',
  'amazon.co.uk': 'United Kingdom',
  'amazon.de': 'Germany',
  'amazon.fr': 'France',
  'amazon.it': 'Italy',
  'amazon.es': 'Spain',
  'amazon.nl': 'Netherlands',
  'amazon.se': 'Sweden',
  'amazon.pl': 'Poland',
  'amazon.com.be': 'Belgium',
  'amazon.com.tr': 'Turkey',
  'amazon.ie': 'Ireland',
  'amazon.ae': 'United Arab Emirates',
  'amazon.sa': 'Saudi Arabia',
  'amazon.eg': 'Egypt',
  'amazon.in': 'India',
  'amazon.co.jp': 'Japan',
  'amazon.sg': 'Singapore',
  'amazon.com.au': 'Australia',
};

const SHORT_HOSTS = ['amzn.to', 'amzn.eu', 'amzn.asia', 'a.co'];

// Query parameters Amazon Attribution and the Brand Referral Bonus rely on.
const ATTRIBUTION_PARAMS = ['maas', 'aa_campaignid', 'aa_adgroupid', 'aa_creativeid', 'ref_', 'tag'];

const IOS_SCHEME = 'com.amazon.mobile.shopping.web://';
const ANDROID_PACKAGE = 'com.amazon.mShop.android.shopping';

const RESERVED = new Set([
  'app', 'owner', 'login', 'logout', 'signup', 'forgot', 'reset', 'stripe', 'api', 'static', 'assets',
  'www', 'admin', 'pricing', 'terms', 'privacy', 'help', 'support', 'billing', 'about', 'blog', 'docs',
  'favicon.ico', 'robots.txt', 'l', 'go', 'link', 'links',
]);

// ---------------------------------------------------------------------------
// Amazon URL handling (pure functions, covered by tests)
// ---------------------------------------------------------------------------

export function marketplaceOf(host) {
  let h = String(host || '').toLowerCase().replace(/\.$/, '');
  h = h.replace(/^(www|smile|m)\./, '');
  return MARKETPLACES[h] ? h : null;
}

export function isShortHost(host) {
  return SHORT_HOSTS.includes(String(host || '').toLowerCase().replace(/^www\./, ''));
}

function toUrl(input) {
  let s = String(input || '').trim();
  if (!s) throw new Error('Paste an Amazon link.');
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { throw new Error('This does not look like a link.'); }
  return u;
}

// Parse and normalize an Amazon destination. Every query parameter is kept as it is,
// so Amazon Attribution tags (maas, aa_*, ref_, tag) survive untouched.
export function parseAmazonUrl(input) {
  const u = toUrl(input);
  const market = marketplaceOf(u.hostname);
  if (!market) {
    if (isShortHost(u.hostname)) throw new Error('SHORT_LINK');
    throw new Error('Only Amazon links are supported (for example amazon.com, amazon.de, amazon.co.uk).');
  }
  u.protocol = 'https:';
  u.hostname = 'www.' + market;
  u.port = '';
  u.hash = '';

  const path = u.pathname;
  let kind = 'page';
  let asin = null;
  const m = path.match(/\/(?:dp|gp\/product|gp\/aw\/d|exec\/obidos\/asin|o\/ASIN)\/([A-Z0-9]{10})(?=[/?]|$)/i);
  if (m) {
    asin = m[1].toUpperCase();
    kind = 'product';
    u.pathname = '/dp/' + asin;
  } else if (/^\/stores\//i.test(path)) {
    kind = 'store';
  } else if (/^\/s\/?$/i.test(path) && (u.searchParams.get('k') || u.searchParams.get('field-keywords'))) {
    kind = 'search';
  } else if (/^\/gp\/aws\/cart\/add\.html$/i.test(path)) {
    kind = 'cart';
    asin = (u.searchParams.get('ASIN.1') || '').toUpperCase() || null;
  }

  const attribution = {};
  for (const p of ATTRIBUTION_PARAMS) {
    const v = u.searchParams.get(p);
    if (v) attribution[p] = v;
  }
  return {
    url: u.toString(),
    market,
    country: MARKETPLACES[market],
    kind,
    asin,
    attribution,
    hasAttribution: Boolean(attribution.maas || attribution.aa_campaignid),
  };
}

// Turn a product link into an add-to-cart link, keeping every other parameter.
export function toCartUrl(parsed, quantity = 1) {
  if (parsed.kind === 'cart') return parsed;
  if (parsed.kind !== 'product' || !parsed.asin) {
    throw new Error('Add to cart works only with a product link (one that has /dp/ and the ASIN).');
  }
  const src = new URL(parsed.url);
  const u = new URL('https://www.' + parsed.market + '/gp/aws/cart/add.html');
  u.searchParams.set('ASIN.1', parsed.asin);
  u.searchParams.set('Quantity.1', String(Math.max(1, Math.min(99, Number(quantity) || 1))));
  for (const [k, v] of src.searchParams) u.searchParams.append(k, v);
  return parseAmazonUrl(u.toString());
}

// Build the three ways of opening a destination.
export function buildAppLinks(destUrl) {
  const u = new URL(destUrl);
  const rest = u.host + u.pathname + u.search;
  return {
    ios: IOS_SCHEME + rest,
    android:
      'intent://' + rest +
      '#Intent;scheme=com.amazon.mobile.shopping.web;package=' + ANDROID_PACKAGE +
      ';S.browser_fallback_url=' + encodeURIComponent(destUrl) + ';end',
    web: destUrl,
  };
}

export function detectClient(ua) {
  const s = String(ua || '');
  const bot = /facebookexternalhit|facebot|meta-externalagent|twitterbot|slackbot|telegrambot|discordbot|linkedinbot|pinterestbot|whatsapp\/|skypeuripreview|googlebot|adsbot|bingbot|applebot|yandex|baiduspider|duckduckbot|embedly|quora link preview|redditbot|vkshare|bot\b|crawler|spider|preview|headless|curl\/|wget\//i.test(s);
  let os = 'desktop';
  if (/iphone|ipad|ipod/i.test(s) || (/macintosh/i.test(s) && /mobile/i.test(s))) os = 'ios';
  else if (/android/i.test(s)) os = 'android';
  let app = 'browser';
  if (/instagram/i.test(s)) app = 'instagram';
  else if (/barcelona|threads/i.test(s)) app = 'threads';
  else if (/fban|fbav|fb_iab|fbios|fb4a/i.test(s)) app = /messenger|orca/i.test(s) ? 'messenger' : 'facebook';
  else if (/musical_ly|bytedancewebview|tiktok|trill/i.test(s)) app = 'tiktok';
  else if (/snapchat/i.test(s)) app = 'snapchat';
  else if (/pinterest/i.test(s)) app = 'pinterest';
  else if (/linkedinapp/i.test(s)) app = 'linkedin';
  else if (/twitter/i.test(s)) app = 'x';
  else if (/telegram/i.test(s)) app = 'telegram';
  else if (/whatsapp/i.test(s)) app = 'whatsapp';
  else if (/gsa\//i.test(s)) app = 'google';
  else if (/youtube/i.test(s)) app = 'youtube';
  else if (/crios/i.test(s)) app = 'chrome';
  else if (/edg/i.test(s)) app = 'edge';
  else if (/fxios|firefox/i.test(s)) app = 'firefox';
  else if (os === 'ios' && /safari/i.test(s)) app = 'safari';
  else if (/chrome/i.test(s)) app = 'chrome';
  else if (/safari/i.test(s)) app = 'safari';
  // In-app browsers (social apps, Android WebViews) need the open-app page.
  const inApp = !['browser', 'chrome', 'edge', 'firefox', 'safari'].includes(app) || (os === 'android' && /; wv\)/.test(s));
  return { os, app, bot, inApp };
}

export function slugify(s) {
  return String(s || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
}

export function validSlug(s) {
  return /^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$/.test(s) && !RESERVED.has(s);
}

export function validCode(s) {
  return /^[A-Za-z0-9_-]{2,40}$/.test(s);
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const enc = new TextEncoder();

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function jsString(s) {
  return JSON.stringify(String(s)).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function b64(bytes) {
  let s = '';
  const a = new Uint8Array(bytes);
  for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i]);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function unb64(s) {
  const t = atob(String(s).replace(/-/g, '+').replace(/_/g, '/'));
  const a = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) a[i] = t.charCodeAt(i);
  return a;
}

function hex(bytes) {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function randomString(len, alphabet = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789') {
  const out = [];
  const buf = crypto.getRandomValues(new Uint8Array(len * 2));
  for (let i = 0; i < buf.length && out.length < len; i++) {
    if (buf[i] < 256 - (256 % alphabet.length)) out.push(alphabet[buf[i] % alphabet.length]);
  }
  while (out.length < len) out.push(alphabet[0]);
  return out.join('');
}

function safeEqual(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', key, enc.encode(data));
}

async function sha256Hex(s) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

async function hashPassword(password, saltB64) {
  const salt = saltB64 ? unb64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: CONFIG.pbkdf2Iterations }, key, 256);
  return `pbkdf2$${CONFIG.pbkdf2Iterations}$${b64(salt)}$${b64(bits)}`;
}

async function checkPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 4) return false;
  const again = await hashPassword(password, parts[2]);
  return safeEqual(again, stored);
}

function monthKey(d = new Date()) {
  return d.toISOString().slice(0, 7);
}

function now() {
  return Date.now();
}

function fmt(n) {
  return Number(n || 0).toLocaleString('en-US');
}

function fmtDate(ms) {
  return new Date(Number(ms)).toISOString().slice(0, 10);
}

function origin(env, request) {
  return (env.PUBLIC_ORIGIN || new URL(request.url).origin).replace(/\/+$/, '');
}

function brand(env) {
  return env.BRAND_NAME || 'GoTracking';
}

function getCookie(request, name) {
  const h = request.headers.get('Cookie') || '';
  for (const part of h.split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}

function cookie(name, value, maxAgeSec) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

function redirect(location, headers = {}) {
  return new Response(null, { status: 303, headers: { Location: location, ...headers } });
}

function html(body, status = 200, headers = {}) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY',
      ...headers,
    },
  });
}

async function form(request) {
  const ct = request.headers.get('Content-Type') || '';
  if (ct.includes('application/x-www-form-urlencoded') || ct.includes('multipart/form-data')) {
    const f = await request.formData();
    const o = {};
    for (const [k, v] of f) o[k] = typeof v === 'string' ? v : '';
    return o;
  }
  return {};
}

// ---------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    pass_hash TEXT NOT NULL,
    plan TEXT NOT NULL DEFAULT 'free',
    status TEXT NOT NULL DEFAULT 'active',
    stripe_customer_id TEXT,
    stripe_subscription_id TEXT,
    sub_status TEXT,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    code TEXT NOT NULL,
    dest_url TEXT NOT NULL,
    kind TEXT NOT NULL,
    market TEXT NOT NULL,
    label TEXT,
    disabled INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    UNIQUE(account_id, code)
  )`,
  `CREATE TABLE IF NOT EXISTS clicks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    link_id INTEGER NOT NULL,
    account_id INTEGER NOT NULL,
    ts INTEGER NOT NULL,
    os TEXT,
    app TEXT,
    country TEXT,
    referrer TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS clicks_link_ts ON clicks(link_id, ts)`,
  `CREATE INDEX IF NOT EXISTS clicks_account_ts ON clicks(account_id, ts)`,
  `CREATE TABLE IF NOT EXISTS usage (
    account_id INTEGER NOT NULL,
    month TEXT NOT NULL,
    clicks INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(account_id, month)
  )`,
  `CREATE TABLE IF NOT EXISTS link_usage (
    link_id INTEGER NOT NULL,
    month TEXT NOT NULL,
    clicks INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(link_id, month)
  )`,
  `CREATE TABLE IF NOT EXISTS notices (
    account_id INTEGER NOT NULL,
    month TEXT NOT NULL,
    kind TEXT NOT NULL,
    PRIMARY KEY(account_id, month, kind)
  )`,
  `CREATE TABLE IF NOT EXISTS resets (
    token_hash TEXT PRIMARY KEY,
    account_id INTEGER NOT NULL,
    expires INTEGER NOT NULL
  )`,
];

let schemaReady = false;

async function ensureSchema(env) {
  if (schemaReady) return;
  if (!env.DB) throw new Error('The D1 database is not connected (binding DB).');
  await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
  schemaReady = true;
}

async function accountById(env, id) {
  return env.DB.prepare('SELECT * FROM accounts WHERE id = ?').bind(id).first();
}

async function monthClicks(env, accountId) {
  const r = await env.DB.prepare('SELECT clicks FROM usage WHERE account_id = ? AND month = ?')
    .bind(accountId, monthKey()).first();
  return r ? r.clicks : 0;
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

async function makeSession(env, account) {
  const exp = now() + CONFIG.sessionDays * 86400000;
  const payload = `${account.id}.${exp}.${account.pass_hash.slice(-10)}`;
  const sig = b64(await hmac(env.APP_SECRET, 'user:' + payload));
  return cookie('gt_s', `${account.id}.${exp}.${sig}`, CONFIG.sessionDays * 86400);
}

async function currentAccount(env, request) {
  const c = getCookie(request, 'gt_s');
  if (!c || !env.APP_SECRET) return null;
  const [id, exp, sig] = c.split('.');
  if (!id || !exp || !sig || Number(exp) < now()) return null;
  const account = await accountById(env, Number(id));
  if (!account) return null;
  const payload = `${account.id}.${exp}.${account.pass_hash.slice(-10)}`;
  const good = b64(await hmac(env.APP_SECRET, 'user:' + payload));
  return safeEqual(good, sig) ? account : null;
}

async function makeOwnerSession(env) {
  const exp = now() + 7 * 86400000;
  const sig = b64(await hmac(env.APP_SECRET, `owner.${exp}.${await sha256Hex(env.OWNER_PASSWORD)}`));
  return cookie('gt_o', `${exp}.${sig}`, 7 * 86400);
}

async function isOwner(env, request) {
  const c = getCookie(request, 'gt_o');
  if (!c || !env.APP_SECRET || !env.OWNER_PASSWORD) return false;
  const [exp, sig] = c.split('.');
  if (!exp || !sig || Number(exp) < now()) return false;
  const good = b64(await hmac(env.APP_SECRET, `owner.${exp}.${await sha256Hex(env.OWNER_PASSWORD)}`));
  return safeEqual(good, sig);
}

// ---------------------------------------------------------------------------
// Email (Resend)
// ---------------------------------------------------------------------------

async function sendEmail(env, to, subject, bodyHtml) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM || !to) {
    console.log('email skipped (Resend not configured):', subject, '->', to);
    return false;
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.EMAIL_FROM,
      to: [to],
      subject,
      html: `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;max-width:560px">${bodyHtml}<p style="color:#777;font-size:13px;margin-top:24px">${esc(brand(env))}</p></div>`,
    }),
  });
  if (!res.ok) console.log('Resend error', res.status, await res.text());
  return res.ok;
}

// Send each notice at most once per account per month.
async function noticeOnce(env, accountId, kind) {
  const r = await env.DB.prepare('INSERT OR IGNORE INTO notices (account_id, month, kind) VALUES (?, ?, ?)')
    .bind(accountId, monthKey(), kind).run();
  return (r.meta && r.meta.changes) > 0;
}

async function usageNotices(env, account, clicks, base) {
  const plan = PLANS[account.plan] || PLANS.free;
  if (plan.key === 'free') {
    const warnAt = Math.floor(plan.clickLimit * CONFIG.warnShare);
    if (clicks >= warnAt && clicks < plan.clickLimit && (await noticeOnce(env, account.id, 'warn'))) {
      await sendEmail(env, account.email, `You have used ${fmt(clicks)} of ${fmt(plan.clickLimit)} free clicks this month`,
        `<p>Hi ${esc(account.name)},</p><p>Your links got <b>${fmt(clicks)}</b> clicks this month. The Free plan includes ${fmt(plan.clickLimit)} clicks per month.</p><p>Upgrade to Pro for unlimited clicks for $${PLANS.pro.price} per month:</p><p><a href="${base}/app">Open your dashboard</a></p>`);
    }
    if (clicks >= plan.clickLimit && (await noticeOnce(env, account.id, 'over'))) {
      await sendEmail(env, account.email, `Your links passed ${fmt(plan.clickLimit)} free clicks this month`,
        `<p>Hi ${esc(account.name)},</p><p>Great news: your links passed <b>${fmt(plan.clickLimit)}</b> clicks this month, the Free plan limit. Your links keep working.</p><p>Please upgrade to Pro ($${PLANS.pro.price} per month, unlimited clicks) to keep using the service at this volume:</p><p><a href="${base}/app">Upgrade in your dashboard</a></p>`);
      if (env.OWNER_EMAIL) {
        await sendEmail(env, env.OWNER_EMAIL, `Free client over limit: ${account.slug}`,
          `<p>${esc(account.slug)} (${esc(account.email)}) passed ${fmt(plan.clickLimit)} clicks this month on the Free plan.</p><p><a href="${base}/owner">Owner page</a></p>`);
      }
    }
  } else if (clicks >= plan.clickLimit && (await noticeOnce(env, account.id, 'fairuse'))) {
    if (env.OWNER_EMAIL) {
      await sendEmail(env, env.OWNER_EMAIL, `Pro client over fair use: ${account.slug}`,
        `<p>${esc(account.slug)} (${esc(account.email)}) passed ${fmt(plan.clickLimit)} clicks this month on Pro. Links keep working.</p><p><a href="${base}/owner">Owner page</a></p>`);
    }
  }
}

// ---------------------------------------------------------------------------
// The redirect (hot path)
// ---------------------------------------------------------------------------

async function handleLink(request, env, ctx, slug, code) {
  const row = await env.DB.prepare(
    `SELECT l.id AS link_id, l.dest_url, l.disabled, l.label, a.id AS account_id, a.status, a.plan, a.email, a.name, a.slug
     FROM links l JOIN accounts a ON a.id = l.account_id WHERE a.slug = ? AND l.code = ?`)
    .bind(slug, code).first();

  if (!row || row.disabled) return html(messagePage(env, 'Link not found', 'This link does not exist or was turned off by its owner.'), 404);
  if (row.status !== 'active') return html(messagePage(env, 'Link paused', 'This link is paused. Please check back later.'), 200);

  const ua = request.headers.get('User-Agent') || '';
  const client = detectClient(ua);
  const dest = row.dest_url;

  if (!client.bot && request.method === 'GET') {
    const base = origin(env, request);
    let ref = '';
    try { ref = new URL(request.headers.get('Referer') || '').hostname; } catch { /* none */ }
    const country = (request.cf && request.cf.country) || '';
    const month = monthKey();
    ctx.waitUntil((async () => {
      try {
        const [, , usage] = await env.DB.batch([
          env.DB.prepare('INSERT INTO clicks (link_id, account_id, ts, os, app, country, referrer) VALUES (?, ?, ?, ?, ?, ?, ?)')
            .bind(row.link_id, row.account_id, now(), client.os, client.app, country, ref.slice(0, 120)),
          env.DB.prepare('INSERT INTO link_usage (link_id, month, clicks) VALUES (?, ?, 1) ON CONFLICT(link_id, month) DO UPDATE SET clicks = clicks + 1')
            .bind(row.link_id, month),
          env.DB.prepare('INSERT INTO usage (account_id, month, clicks) VALUES (?, ?, 1) ON CONFLICT(account_id, month) DO UPDATE SET clicks = clicks + 1 RETURNING clicks')
            .bind(row.account_id, month),
        ]);
        const clicks = usage.results && usage.results[0] ? usage.results[0].clicks : 0;
        const plan = PLANS[row.plan] || PLANS.free;
        if (clicks >= Math.floor(plan.clickLimit * (plan.key === 'free' ? CONFIG.warnShare : 1))) {
          await usageNotices(env, { id: row.account_id, plan: row.plan, email: row.email, name: row.name, slug: row.slug }, clicks, base);
        }
      } catch (e) {
        console.log('click log failed', e && e.message);
      }
    })());
  }

  // Bots and ad reviewers see Amazon itself; computers go straight to Amazon.
  if (client.bot || client.os === 'desktop') {
    return new Response(null, { status: 302, headers: { Location: dest, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  }
  // Android Chrome and other real browsers handle the intent link themselves.
  if (client.os === 'android' && !client.inApp) {
    return new Response(null, { status: 302, headers: { Location: buildAppLinks(dest).android, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
  }
  return html(openPage(env, dest, client), 200, { 'Referrer-Policy': 'no-referrer' });
}

// Tries the Amazon app first, then falls back to the same URL in the browser.
// The destination URL is passed whole, so Attribution parameters reach Amazon either way.
export function openPage(env, dest, client) {
  const links = buildAppLinks(dest);
  const app = client.os === 'android' ? links.android : links.ios;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Opening Amazon</title>
<style>
body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#fff;color:#111;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center}
.box{padding:24px;max-width:340px}.spin{width:34px;height:34px;border:3px solid #eee;border-top-color:#ff9900;border-radius:50%;margin:0 auto 18px;animation:s 0.9s linear infinite}
@keyframes s{to{transform:rotate(360deg)}}a.btn{display:block;margin:12px 0;padding:14px;border-radius:10px;text-decoration:none;font-weight:600}
.p{background:#ff9900;color:#111}.s{background:#f2f2f2;color:#111}p{color:#555;font-size:15px}
@media (prefers-color-scheme:dark){body{background:#111;color:#eee}.s{background:#222;color:#eee}p{color:#aaa}.spin{border-color:#333;border-top-color:#ff9900}}
</style></head><body><div class="box"><div class="spin"></div><p>Opening the Amazon app...</p>
<a class="btn p" id="app" href="${esc(app)}">Open in the Amazon app</a>
<a class="btn s" id="web" href="${esc(links.web)}">Continue in the browser</a></div>
<script>
(function(){
  var app=${jsString(app)}, web=${jsString(links.web)}, left=false;
  function gone(){left=true;}
  document.addEventListener('visibilitychange',function(){if(document.hidden)gone();});
  window.addEventListener('pagehide',gone);window.addEventListener('blur',gone);
  try{window.location.href=app;}catch(e){}
  setTimeout(function(){if(!left&&!document.hidden){window.location.replace(web);}},2500);
})();
</script></body></html>`;
}

// ---------------------------------------------------------------------------
// Page layout
// ---------------------------------------------------------------------------

const CSS = `
:root{--bg:#f7f7f5;--card:#fff;--ink:#16181d;--muted:#5e6470;--line:#e4e4e0;--accent:#ff9900;--accent-ink:#16181d;--good:#18794e;--warn:#b25000;--bad:#c62828;--soft:#fff4e0}
@media (prefers-color-scheme:dark){:root{--bg:#121316;--card:#1b1d21;--ink:#ecedef;--muted:#9aa0aa;--line:#2c2f35;--soft:#2b2214;--good:#4cc38a;--warn:#ffb347;--bad:#ff6b6b}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
a{color:inherit}header.top{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 20px;border-bottom:1px solid var(--line);background:var(--card)}
.logo{font-weight:700;text-decoration:none;font-size:17px}.logo span{color:var(--accent)}nav a{margin-left:14px;text-decoration:none;color:var(--muted)}nav a:hover{color:var(--ink)}
main{max-width:1040px;margin:0 auto;padding:24px 16px 60px}.card{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:20px;margin-bottom:18px}
h1{font-size:26px;margin:0 0 8px}h2{font-size:18px;margin:0 0 12px}h3{font-size:15px;margin:0 0 8px}.muted{color:var(--muted)}.small{font-size:13px}
label{display:block;font-weight:600;font-size:14px;margin:12px 0 4px}input,select,textarea{width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--ink);font:inherit}
.btn{display:inline-block;border:0;border-radius:8px;padding:10px 16px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none;background:var(--accent);color:var(--accent-ink)}
.btn.ghost{background:transparent;border:1px solid var(--line);color:var(--ink)}.btn.small{padding:6px 10px;font-size:13px}.btn.danger{background:transparent;border:1px solid var(--line);color:var(--bad)}
.row{display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end}.row>*{flex:1 1 200px}.inline{display:inline}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:9px 8px;border-bottom:1px solid var(--line);vertical-align:top}th{color:var(--muted);font-weight:600;font-size:13px}
.scroll{overflow-x:auto}.badge{display:inline-block;padding:2px 8px;border-radius:99px;font-size:12px;font-weight:600;background:var(--bg);border:1px solid var(--line)}
.ok{color:var(--good)}.warn{color:var(--warn)}.bad{color:var(--bad)}.note{background:var(--soft);border-radius:8px;padding:10px 12px;margin:10px 0}
.bar{height:10px;background:var(--bg);border:1px solid var(--line);border-radius:99px;overflow:hidden}.bar i{display:block;height:100%;background:var(--accent)}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;word-break:break-all}.trunc{max-width:340px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px}.stat b{display:block;font-size:24px}
.chart{display:flex;align-items:flex-end;gap:3px;height:120px}.chart div{flex:1;background:var(--accent);border-radius:3px 3px 0 0;min-height:1px}
.flash{padding:10px 14px;border-radius:8px;margin-bottom:16px;background:var(--soft)}.flash.err{color:var(--bad)}
footer{max-width:1040px;margin:0 auto;padding:20px 16px 40px;color:var(--muted);font-size:13px}footer a{margin-right:14px}
.hero{padding:40px 0 20px}.hero h1{font-size:36px;line-height:1.15;max-width:720px}.hero p{font-size:18px;max-width:640px;color:var(--muted)}
.price{font-size:34px;font-weight:700}.plans{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px}.plans ul{padding-left:18px}
.steps{counter-reset:s;list-style:none;padding:0}.steps li{counter-increment:s;margin:10px 0;padding-left:36px;position:relative}.steps li:before{content:counter(s);position:absolute;left:0;top:0;width:26px;height:26px;border-radius:50%;background:var(--accent);color:var(--accent-ink);font-weight:700;text-align:center;line-height:26px}
@media (max-width:640px){.hero h1{font-size:28px}nav a{margin-left:10px}.trunc{max-width:160px}}
`;

function layout(env, title, body, { nav = '' } = {}) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} | ${esc(brand(env))}</title><style>${CSS}</style></head><body>
<header class="top"><a class="logo" href="/">${esc(brand(env))}<span>.</span></a><nav>${nav}</nav></header>
<main>${body}</main>
<footer>${env.TERMS_URL ? `<a href="${esc(env.TERMS_URL)}">Terms</a>` : ''}${env.PRIVACY_URL ? `<a href="${esc(env.PRIVACY_URL)}">Privacy</a>` : ''}${env.SUPPORT_EMAIL ? `<a href="mailto:${esc(env.SUPPORT_EMAIL)}">${esc(env.SUPPORT_EMAIL)}</a>` : ''}
<div style="margin-top:8px">${esc(brand(env))} is not affiliated with Amazon. Amazon and the Amazon logo are trademarks of Amazon.com, Inc. or its affiliates.</div></footer>
<script>document.addEventListener('click',function(e){var b=e.target.closest('[data-copy]');if(!b)return;navigator.clipboard.writeText(b.getAttribute('data-copy')).then(function(){var t=b.textContent;b.textContent='Copied';setTimeout(function(){b.textContent=t},1200)})});
document.addEventListener('submit',function(e){var m=e.target.getAttribute('data-confirm');if(m&&!confirm(m))e.preventDefault();});</script>
</body></html>`;
}

function messagePage(env, title, text) {
  return layout(env, title, `<div class="card" style="max-width:520px;margin:40px auto;text-align:center"><h1>${esc(title)}</h1><p class="muted">${esc(text)}</p></div>`);
}

function flash(url) {
  const ok = url.searchParams.get('ok');
  const err = url.searchParams.get('err');
  if (err) return `<div class="flash err">${esc(err)}</div>`;
  if (ok) return `<div class="flash">${esc(ok)}</div>`;
  return '';
}

function back(path, params) {
  const q = new URLSearchParams(params).toString();
  return redirect(path + (q ? '?' + q : ''));
}

const guestNav = '<a href="/#pricing">Pricing</a><a href="/login">Log in</a><a href="/signup">Start free</a>';
const userNav = '<a href="/app">Links</a><form class="inline" method="post" action="/logout"><button class="btn ghost small" style="margin-left:14px">Log out</button></form>';

// ---------------------------------------------------------------------------
// Public pages
// ---------------------------------------------------------------------------

function landing(env) {
  const b = esc(brand(env));
  const body = `
<section class="hero">
  <h1>Deep links that open the Amazon app and keep your Brand Referral Bonus</h1>
  <p>Ads and posts on Instagram, TikTok and Facebook open Amazon inside the app's browser, where shoppers are logged out and rarely buy. ${b} links open the Amazon app instead, with your Amazon Attribution tags intact, so the sale counts toward your 10% bonus.</p>
  <p><a class="btn" href="/signup">Start free</a> <a class="btn ghost" href="#how">How it works</a></p>
</section>
<section id="how" class="card"><h2>How it works</h2><ol class="steps">
  <li><b>Paste your Amazon Attribution link</b> for a product, your Brand Store, a search or an add-to-cart page, on any Amazon marketplace.</li>
  <li><b>Get a short link</b> like <span class="mono">${esc((env.PUBLIC_ORIGIN || 'https://go.example.com').replace(/^https?:\/\//, ''))}/yourbrand/summer</span>.</li>
  <li><b>Use it in ads, bios, stories, emails and influencer posts.</b> On phones it opens the Amazon app, on computers the Amazon website. Every Attribution parameter is passed through.</li>
</ol></section>
<section class="grid">
  <div class="card"><h3>Built for the Brand Referral Bonus</h3><p class="muted">Every <span class="mono">maas</span>, <span class="mono">aa_campaignid</span>, <span class="mono">aa_adgroupid</span>, <span class="mono">aa_creativeid</span> and <span class="mono">ref_</span> parameter reaches Amazon untouched. The dashboard warns you when a link has no Attribution tag.</p></div>
  <div class="card"><h3>Any destination</h3><p class="muted">Product pages, Brand Store pages, search results and add-to-cart links. US, UK, EU, Canada, Mexico, Japan, India, Australia and more marketplaces.</p></div>
  <div class="card"><h3>Click stats</h3><p class="muted">See clicks by day, by app (Instagram, TikTok, Facebook...), by device and by country, next to your Amazon Attribution reports.</p></div>
  <div class="card"><h3>Simple pricing</h3><p class="muted">Free forever up to ${fmt(PLANS.free.clickLimit)} clicks per month. Unlimited clicks for $${PLANS.pro.price} per month. Unlimited links on both.</p></div>
</section>
<section id="pricing" class="card"><h2>Pricing</h2><div class="plans">
  <div class="card"><h3>Free</h3><div class="price">$0</div><p class="muted">forever</p><ul><li>Unlimited links</li><li>${fmt(PLANS.free.clickLimit)} clicks per month</li><li>App opening on iOS and Android</li><li>Attribution tags kept</li><li>Click stats</li></ul><a class="btn ghost" href="/signup">Start free</a></div>
  <div class="card" style="border-color:var(--accent)"><h3>Pro</h3><div class="price">$${PLANS.pro.price}<span class="muted" style="font-size:16px;font-weight:400"> / month</span></div><p class="muted">cancel any time</p><ul><li>Everything in Free</li><li><b>Unlimited clicks</b></li><li>Priority email support</li></ul><a class="btn" href="/signup?plan=pro">Start with Pro</a></div>
</div><p class="small muted">Over ${fmt(PLANS.free.clickLimit)} clicks on Free? Your links keep working; we email you to upgrade. Pro is subject to fair use.</p></section>
<section class="card"><h2>Questions</h2>
  <h3>Does this replace Amazon Attribution?</h3><p class="muted">No. You still create the Attribution tag in Amazon Ads. ${b} makes the tagged link open the Amazon app, and passes the tag through so Amazon can credit the sale.</p>
  <h3>What if the shopper does not have the Amazon app?</h3><p class="muted">The same link opens in their browser, with the same tags.</p>
  <h3>Can I change where a link goes?</h3><p class="muted">Yes. Edit the destination at any time; the short link stays the same.</p>
</section>`;
  return layout(env, 'Amazon app deep links for sellers', body, { nav: guestNav });
}

function signupPage(env, url, values = {}) {
  const body = `<div class="card" style="max-width:460px;margin:20px auto">
<h1>Create your free account</h1><p class="muted">Free forever up to ${fmt(PLANS.free.clickLimit)} clicks per month. No card needed.</p>${flash(url)}
<form method="post" action="/signup">
<label>Brand or workspace name</label><input name="name" required maxlength="60" value="${esc(values.name || '')}" placeholder="Acme Kitchen">
<label>Link name (appears in every link)</label><input name="slug" maxlength="30" value="${esc(values.slug || '')}" placeholder="acme" pattern="[a-z0-9-]{3,30}">
<p class="small muted">Lowercase letters, numbers and dashes. Your links will look like ${esc(origin(env, { url: url.toString() }))}/<b>acme</b>/abc123</p>
<label>Email</label><input name="email" type="email" required value="${esc(values.email || '')}">
<label>Password</label><input name="password" type="password" required minlength="8">
<input type="hidden" name="plan" value="${esc(url.searchParams.get('plan') || values.plan || '')}">
<p><button class="btn" style="width:100%">Create account</button></p></form>
<p class="small muted">Already have an account? <a href="/login">Log in</a></p></div>`;
  return layout(env, 'Sign up', body, { nav: guestNav });
}

function loginPage(env, url) {
  const body = `<div class="card" style="max-width:420px;margin:20px auto"><h1>Log in</h1>${flash(url)}
<form method="post" action="/login"><label>Email</label><input name="email" type="email" required>
<label>Password</label><input name="password" type="password" required>
<p><button class="btn" style="width:100%">Log in</button></p></form>
<p class="small"><a href="/forgot">Forgot your password?</a> &nbsp; <a href="/signup">Create an account</a></p></div>`;
  return layout(env, 'Log in', body, { nav: guestNav });
}

function forgotPage(env, url) {
  const body = `<div class="card" style="max-width:420px;margin:20px auto"><h1>Reset your password</h1>${flash(url)}
<form method="post" action="/forgot"><label>Email</label><input name="email" type="email" required>
<p><button class="btn" style="width:100%">Send reset link</button></p></form></div>`;
  return layout(env, 'Reset password', body, { nav: guestNav });
}

function resetPage(env, url) {
  const token = url.searchParams.get('token') || '';
  const body = `<div class="card" style="max-width:420px;margin:20px auto"><h1>Choose a new password</h1>${flash(url)}
<form method="post" action="/reset"><input type="hidden" name="token" value="${esc(token)}">
<label>New password</label><input name="password" type="password" required minlength="8">
<p><button class="btn" style="width:100%">Save password</button></p></form></div>`;
  return layout(env, 'New password', body, { nav: guestNav });
}

async function handleSignup(request, env, url) {
  const f = await form(request);
  const name = String(f.name || '').trim().slice(0, 60);
  const email = String(f.email || '').trim().toLowerCase();
  const password = String(f.password || '');
  const slug = slugify(f.slug || f.name);
  const again = (err) => html(signupPage(env, new URL('/signup?err=' + encodeURIComponent(err), url), { name, email, slug, plan: f.plan }), 400);

  if (!name) return again('Enter your brand name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return again('Enter a valid email.');
  if (password.length < 8) return again('Use a password with at least 8 characters.');
  if (!validSlug(slug)) return again('Choose another link name: 3 to 30 lowercase letters, numbers or dashes.');

  const taken = await env.DB.prepare('SELECT slug, email FROM accounts WHERE slug = ? OR email = ?').bind(slug, email).first();
  if (taken) return again(taken.email === email ? 'This email already has an account. Log in instead.' : 'This link name is taken. Try another one.');

  const passHash = await hashPassword(password);
  const r = await env.DB.prepare('INSERT INTO accounts (slug, name, email, pass_hash, created_at) VALUES (?, ?, ?, ?, ?) RETURNING *')
    .bind(slug, name, email, passHash, now()).first();

  const base = origin(env, request);
  await sendEmail(env, email, `Welcome to ${brand(env)}`,
    `<p>Hi ${esc(name)},</p><p>Your account is ready. Create your first link in the dashboard: paste your Amazon Attribution link and share the short link in your ads and posts.</p><p><a href="${base}/app">Open your dashboard</a></p><p>Your links look like ${esc(base)}/${esc(slug)}/abc123. The Free plan includes ${fmt(PLANS.free.clickLimit)} clicks per month.</p>`);
  if (env.OWNER_EMAIL) await sendEmail(env, env.OWNER_EMAIL, `New signup: ${slug}`, `<p>${esc(name)} (${esc(email)}) signed up.</p>`);

  const next = f.plan === 'pro' ? '/app?upgrade=1' : '/app?ok=' + encodeURIComponent('Welcome! Create your first link below.');
  return redirect(next, { 'Set-Cookie': await makeSession(env, r) });
}

async function handleLogin(request, env) {
  const f = await form(request);
  const email = String(f.email || '').trim().toLowerCase();
  const account = await env.DB.prepare('SELECT * FROM accounts WHERE email = ?').bind(email).first();
  if (!account || !(await checkPassword(String(f.password || ''), account.pass_hash))) {
    return back('/login', { err: 'Wrong email or password.' });
  }
  return redirect('/app', { 'Set-Cookie': await makeSession(env, account) });
}

async function handleForgot(request, env) {
  const f = await form(request);
  const email = String(f.email || '').trim().toLowerCase();
  const account = await env.DB.prepare('SELECT * FROM accounts WHERE email = ?').bind(email).first();
  if (account) {
    const token = randomString(40);
    await env.DB.prepare('INSERT INTO resets (token_hash, account_id, expires) VALUES (?, ?, ?)')
      .bind(await sha256Hex(token), account.id, now() + CONFIG.resetHours * 3600000).run();
    const link = `${origin(env, request)}/reset?token=${token}`;
    await sendEmail(env, account.email, 'Reset your password',
      `<p>Hi ${esc(account.name)},</p><p>Use this link to choose a new password. It works for ${CONFIG.resetHours} hours.</p><p><a href="${link}">Choose a new password</a></p><p>If you did not ask for this, ignore this email.</p>`);
  }
  return back('/forgot', { ok: 'If this email has an account, a reset link is on its way.' });
}

async function handleReset(request, env) {
  const f = await form(request);
  const token = String(f.token || '');
  const password = String(f.password || '');
  if (password.length < 8) return back('/reset', { token, err: 'Use a password with at least 8 characters.' });
  const th = await sha256Hex(token);
  const r = await env.DB.prepare('SELECT * FROM resets WHERE token_hash = ?').bind(th).first();
  if (!r || r.expires < now()) return back('/forgot', { err: 'This reset link has expired. Ask for a new one.' });
  const passHash = await hashPassword(password);
  await env.DB.batch([
    env.DB.prepare('UPDATE accounts SET pass_hash = ? WHERE id = ?').bind(passHash, r.account_id),
    env.DB.prepare('DELETE FROM resets WHERE account_id = ?').bind(r.account_id),
  ]);
  const account = await accountById(env, r.account_id);
  return redirect('/app?ok=' + encodeURIComponent('Password changed.'), { 'Set-Cookie': await makeSession(env, account) });
}

// ---------------------------------------------------------------------------
// Client dashboard
// ---------------------------------------------------------------------------

async function resolveShortLink(input) {
  let current = toUrl(input).toString();
  for (let i = 0; i < 5; i++) {
    const res = await fetch(current, { method: 'GET', redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (link check)' } });
    const loc = res.headers.get('Location');
    if (!loc) break;
    current = new URL(loc, current).toString();
    if (marketplaceOf(new URL(current).hostname)) return current;
  }
  throw new Error('Could not open this short link. Paste the full Amazon link instead.');
}

async function parseDestination(input, asCart) {
  let parsed;
  try {
    parsed = parseAmazonUrl(input);
  } catch (e) {
    if (e.message !== 'SHORT_LINK') throw e;
    parsed = parseAmazonUrl(await resolveShortLink(input));
  }
  if (asCart) parsed = toCartUrl(parsed, 1);
  if (parsed.url.length > 2000) throw new Error('This link is too long.');
  return parsed;
}

const KIND_LABEL = { product: 'Product', store: 'Brand Store', search: 'Search', cart: 'Add to cart', page: 'Page' };

function attributionBadge(destUrl) {
  try {
    const p = parseAmazonUrl(destUrl);
    return p.hasAttribution
      ? '<span class="badge ok" title="Amazon Attribution tag found">Attribution ✓</span>'
      : '<span class="badge warn" title="No maas or aa_ parameters: sales from this link will not count toward the Brand Referral Bonus">No Attribution tag</span>';
  } catch { return ''; }
}

function usageBlock(account, clicks) {
  const plan = PLANS[account.plan] || PLANS.free;
  if (plan.key === 'pro') {
    return `<div class="stat"><span class="muted small">Clicks this month</span><b>${fmt(clicks)}</b><span class="small muted">Pro plan, unlimited clicks</span></div>`;
  }
  const pct = Math.min(100, Math.round((clicks / plan.clickLimit) * 100));
  const over = clicks >= plan.clickLimit;
  return `<div class="stat"><span class="muted small">Clicks this month</span><b>${fmt(clicks)} <span class="muted" style="font-size:15px;font-weight:400">of ${fmt(plan.clickLimit)}</span></b>
<div class="bar"><i style="width:${pct}%"></i></div>
<p class="small ${over ? 'warn' : 'muted'}">${over ? 'You passed the Free limit. Your links keep working, please upgrade to Pro.' : 'Free plan. Clicks reset on the 1st of each month.'}</p></div>`;
}

async function dashboard(env, request, url, account) {
  const base = origin(env, request);
  const month = monthKey();
  const [clicks, linksRes, totalsRes] = await Promise.all([
    monthClicks(env, account.id),
    env.DB.prepare(`SELECT l.*, COALESCE(u.clicks, 0) AS month_clicks FROM links l
      LEFT JOIN link_usage u ON u.link_id = l.id AND u.month = ? WHERE l.account_id = ? ORDER BY l.id DESC LIMIT 1000`)
      .bind(month, account.id).all(),
    env.DB.prepare('SELECT link_id, SUM(clicks) AS total FROM link_usage WHERE link_id IN (SELECT id FROM links WHERE account_id = ?) GROUP BY link_id')
      .bind(account.id).all(),
  ]);
  const totals = new Map((totalsRes.results || []).map((r) => [r.link_id, r.total]));
  const links = linksRes.results || [];
  const isPro = account.plan === 'pro';
  const billingConfigured = Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_PRICE_PRO);

  const planCard = isPro
    ? `<span class="badge">Pro plan</span>${account.sub_status && account.sub_status !== 'active' ? ` <span class="badge warn">${esc(account.sub_status)}</span>` : ''}
       ${account.stripe_customer_id ? `<form class="inline" method="post" action="/app/billing/portal"><button class="btn ghost small" style="margin-left:8px">Manage billing</button></form>` : ''}`
    : `<span class="badge">Free plan</span> ${billingConfigured ? `<form class="inline" method="post" action="/app/billing/checkout"><button class="btn small" style="margin-left:8px">Upgrade to Pro, $${PLANS.pro.price}/month</button></form>` : ''}`;

  const upgradeNote = url.searchParams.get('upgrade') && !isPro && billingConfigured
    ? `<div class="note">You chose Pro. <form class="inline" method="post" action="/app/billing/checkout"><button class="btn small">Continue to payment</button></form></div>` : '';

  const rows = links.map((l) => {
    const short = `${base}/${account.slug}/${l.code}`;
    return `<tr${l.disabled ? ' style="opacity:.55"' : ''}>
<td><div class="mono">${esc(short.replace(/^https?:\/\//, ''))}</div><button class="btn ghost small" data-copy="${esc(short)}">Copy</button>${l.label ? `<div class="small muted">${esc(l.label)}</div>` : ''}</td>
<td><span class="badge">${esc(KIND_LABEL[l.kind] || l.kind)}</span> <span class="small muted">${esc(l.market)}</span><div class="trunc small muted" title="${esc(l.dest_url)}">${esc(l.dest_url)}</div>${attributionBadge(l.dest_url)}${l.disabled ? ' <span class="badge bad">Off</span>' : ''}</td>
<td><b>${fmt(l.month_clicks)}</b><div class="small muted">${fmt(totals.get(l.id) || 0)} total</div></td>
<td><a class="btn ghost small" href="/app/links/${l.id}">Stats and edit</a></td></tr>`;
  }).join('');

  const body = `${flash(url)}${upgradeNote}
<div class="card"><div class="row" style="align-items:center"><div><h1>${esc(account.name)}</h1><div>${planCard}</div></div><div>${usageBlock(account, clicks)}</div></div></div>
<div class="card"><h2>Create a link</h2>
<form method="post" action="/app/links">
<label>Amazon link</label><input name="url" required placeholder="Paste your Amazon Attribution link, for example https://www.amazon.com/dp/B0XXXXXXXX?maas=...&amp;ref_=aa_maas">
<p class="small muted">Product, Brand Store, search or cart link from any Amazon marketplace. Paste the full link from Amazon Attribution so the sale counts toward your Brand Referral Bonus.</p>
<div class="row"><div><label>Name (optional, only you see it)</label><input name="label" maxlength="80" placeholder="TikTok ads, summer sale"></div>
<div><label>Custom ending (optional)</label><input name="code" maxlength="40" placeholder="summer" pattern="[A-Za-z0-9_-]{2,40}"></div></div>
<label style="font-weight:400"><input type="checkbox" name="cart" value="1" style="width:auto"> Open as add to cart (product links only)</label>
<p><button class="btn">Create link</button></p></form></div>
<div class="card"><h2>Your links</h2>${links.length ? `<div class="scroll"><table><tr><th>Short link</th><th>Goes to</th><th>Clicks this month</th><th></th></tr>${rows}</table></div>` : '<p class="muted">No links yet.</p>'}</div>`;
  return layout(env, 'Your links', body, { nav: userNav });
}

async function createLink(request, env, account) {
  const f = await form(request);
  let parsed;
  try {
    parsed = await parseDestination(f.url, f.cart === '1');
  } catch (e) {
    return back('/app', { err: e.message });
  }
  const label = String(f.label || '').trim().slice(0, 80) || null;
  let code = String(f.code || '').trim();
  if (code && !validCode(code)) return back('/app', { err: 'The custom ending can use letters, numbers, dashes and underscores (2 to 40).' });
  if (code) {
    const exists = await env.DB.prepare('SELECT id FROM links WHERE account_id = ? AND code = ?').bind(account.id, code).first();
    if (exists) return back('/app', { err: `You already have a link ending with "${code}".` });
  }
  for (let i = 0; i < 5; i++) {
    const c = code || randomString(6);
    try {
      await env.DB.prepare('INSERT INTO links (account_id, code, dest_url, kind, market, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .bind(account.id, c, parsed.url, parsed.kind, parsed.market, label, now()).run();
      const msg = parsed.hasAttribution ? 'Link created.' : 'Link created. Note: it has no Amazon Attribution tag, so sales will not count toward the Brand Referral Bonus.';
      return back('/app', { ok: msg });
    } catch (e) {
      if (code) return back('/app', { err: 'This ending is taken.' });
    }
  }
  return back('/app', { err: 'Could not create the link, please try again.' });
}

async function linkPage(env, request, url, account, linkId) {
  const link = await env.DB.prepare('SELECT * FROM links WHERE id = ? AND account_id = ?').bind(linkId, account.id).first();
  if (!link) return html(messagePage(env, 'Not found', 'This link does not exist.'), 404);
  const since = now() - 30 * 86400000;
  const q = (col) => env.DB.prepare(`SELECT ${col} AS k, COUNT(*) AS n FROM clicks WHERE link_id = ? AND ts >= ? GROUP BY ${col} ORDER BY n DESC LIMIT 12`).bind(link.id, since).all();
  const [daily, byOs, byApp, byCountry, byRef] = await Promise.all([
    env.DB.prepare(`SELECT CAST((ts / 86400000) AS INTEGER) AS d, COUNT(*) AS n FROM clicks WHERE link_id = ? AND ts >= ? GROUP BY d ORDER BY d`).bind(link.id, since).all(),
    q('os'), q('app'), q('country'), q('referrer'),
  ]);
  const dayMap = new Map((daily.results || []).map((r) => [r.d, r.n]));
  const today = Math.floor(now() / 86400000);
  const days = [];
  for (let d = today - 29; d <= today; d++) days.push({ d, n: dayMap.get(d) || 0 });
  const max = Math.max(1, ...days.map((x) => x.n));
  const total30 = days.reduce((s, x) => s + x.n, 0);
  const chart = `<div class="chart">${days.map((x) => `<div title="${fmtDate(x.d * 86400000)}: ${x.n}" style="height:${Math.round((x.n / max) * 100)}%"></div>`).join('')}</div>
<div class="row small muted" style="justify-content:space-between"><span>${fmtDate((today - 29) * 86400000)}</span><span style="text-align:right">today</span></div>`;
  const list = (res, title) => `<div class="card"><h3>${title}</h3>${(res.results || []).length ? `<table>${res.results.map((r) => `<tr><td>${esc(r.k || 'unknown')}</td><td style="text-align:right">${fmt(r.n)}</td></tr>`).join('')}</table>` : '<p class="small muted">No clicks yet.</p>'}</div>`;
  const short = `${origin(env, request)}/${account.slug}/${link.code}`;
  const app = buildAppLinks(link.dest_url);

  const body = `${flash(url)}<p><a href="/app">&larr; All links</a></p>
<div class="card"><h1 class="mono" style="font-size:18px">${esc(short.replace(/^https?:\/\//, ''))}</h1>
<p><button class="btn ghost small" data-copy="${esc(short)}">Copy link</button> ${attributionBadge(link.dest_url)}</p>
<div class="stat"><span class="small muted">Clicks, last 30 days</span><b>${fmt(total30)}</b></div>${chart}</div>
<div class="grid">${list(byApp, 'By app')}${list(byOs, 'By device')}${list(byCountry, 'By country')}${list(byRef, 'By referring site')}</div>
<div class="card"><h2>Edit</h2><form method="post" action="/app/links/${link.id}/update">
<label>Amazon link</label><input name="url" required value="${esc(link.dest_url)}">
<label>Name</label><input name="label" maxlength="80" value="${esc(link.label || '')}">
<p><button class="btn">Save</button></p></form>
<details><summary class="small muted">What opens on each device</summary>
<p class="small">iPhone: <span class="mono">${esc(app.ios)}</span></p><p class="small">Android: <span class="mono">${esc(app.android)}</span></p><p class="small">Computer and fallback: <span class="mono">${esc(app.web)}</span></p></details></div>
<div class="card row" style="align-items:center">
<form method="post" action="/app/links/${link.id}/toggle"><button class="btn ghost">${link.disabled ? 'Turn link on' : 'Turn link off'}</button></form>
<form method="post" action="/app/links/${link.id}/delete" data-confirm="Delete this link and its stats? People who click it will see Link not found."><button class="btn danger">Delete link</button></form></div>`;
  return html(layout(env, 'Link stats', body, { nav: userNav }));
}

async function updateLink(request, env, account, linkId) {
  const f = await form(request);
  const link = await env.DB.prepare('SELECT * FROM links WHERE id = ? AND account_id = ?').bind(linkId, account.id).first();
  if (!link) return back('/app', { err: 'Link not found.' });
  let parsed;
  try { parsed = await parseDestination(f.url, false); } catch (e) { return back(`/app/links/${linkId}`, { err: e.message }); }
  await env.DB.prepare('UPDATE links SET dest_url = ?, kind = ?, market = ?, label = ? WHERE id = ?')
    .bind(parsed.url, parsed.kind, parsed.market, String(f.label || '').trim().slice(0, 80) || null, link.id).run();
  return back(`/app/links/${linkId}`, { ok: 'Saved. The short link now goes to the new destination.' });
}

// ---------------------------------------------------------------------------
// Stripe
// ---------------------------------------------------------------------------

async function stripe(env, path, params) {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) body.append(k, String(v));
  const res = await fetch('https://api.stripe.com/v1/' + path, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data = await res.json();
  if (!res.ok) throw new Error((data.error && data.error.message) || 'Stripe error');
  return data;
}

async function checkout(request, env, account) {
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_PRICE_PRO) return back('/app', { err: 'Payments are not set up yet.' });
  if (account.plan === 'pro' && account.stripe_subscription_id) return back('/app', { ok: 'You are already on Pro.' });
  const base = origin(env, request);
  try {
    const s = await stripe(env, 'checkout/sessions', {
      mode: 'subscription',
      'line_items[0][price]': env.STRIPE_PRICE_PRO,
      'line_items[0][quantity]': 1,
      success_url: `${base}/app?ok=${encodeURIComponent('Thank you! You are on Pro now.')}`,
      cancel_url: `${base}/app`,
      client_reference_id: account.id,
      customer: account.stripe_customer_id || undefined,
      customer_email: account.stripe_customer_id ? undefined : account.email,
      allow_promotion_codes: 'true',
      'subscription_data[metadata][account_id]': account.id,
      'metadata[account_id]': account.id,
    });
    return redirect(s.url);
  } catch (e) {
    return back('/app', { err: 'Payment page could not open: ' + e.message });
  }
}

async function portal(request, env, account) {
  if (!account.stripe_customer_id) return back('/app', { err: 'No billing account yet.' });
  try {
    const s = await stripe(env, 'billing_portal/sessions', { customer: account.stripe_customer_id, return_url: `${origin(env, request)}/app` });
    return redirect(s.url);
  } catch (e) {
    return back('/app', { err: 'Billing page could not open: ' + e.message });
  }
}

export async function verifyStripeSignature(payload, header, secret, toleranceSec = 300) {
  if (!header || !secret) return false;
  const parts = {};
  const sigs = [];
  for (const kv of header.split(',')) {
    const [k, v] = kv.split('=');
    if (k === 't') parts.t = v;
    if (k === 'v1') sigs.push(v);
  }
  if (!parts.t || !sigs.length) return false;
  if (Math.abs(Math.floor(now() / 1000) - Number(parts.t)) > toleranceSec) return false;
  const expected = hex(await hmac(secret, `${parts.t}.${payload}`));
  return sigs.some((s) => safeEqual(s, expected));
}

const ACTIVE_STATUSES = new Set(['active', 'trialing', 'past_due']);

async function stripeWebhook(request, env) {
  const payload = await request.text();
  if (!(await verifyStripeSignature(payload, request.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET))) {
    return new Response('bad signature', { status: 400 });
  }
  const event = JSON.parse(payload);
  const obj = event.data && event.data.object;
  const base = origin(env, request);

  if (event.type === 'checkout.session.completed' && obj.mode === 'subscription') {
    const id = Number(obj.client_reference_id || (obj.metadata && obj.metadata.account_id));
    if (id) {
      await env.DB.prepare(`UPDATE accounts SET plan = 'pro', sub_status = 'active', stripe_customer_id = ?, stripe_subscription_id = ? WHERE id = ?`)
        .bind(obj.customer, obj.subscription, id).run();
      const a = await accountById(env, id);
      if (a) {
        await sendEmail(env, a.email, `You are on ${brand(env)} Pro`, `<p>Hi ${esc(a.name)},</p><p>Thank you! Your Pro plan is active: unlimited clicks on all your links.</p><p><a href="${base}/app">Open your dashboard</a></p>`);
        if (env.OWNER_EMAIL) await sendEmail(env, env.OWNER_EMAIL, `New Pro client: ${a.slug}`, `<p>${esc(a.slug)} (${esc(a.email)}) started paying.</p>`);
      }
    }
  } else if (event.type && event.type.startsWith('customer.subscription.')) {
    const metaId = Number(obj.metadata && obj.metadata.account_id);
    let a = metaId ? await accountById(env, metaId) : null;
    if (!a) a = await env.DB.prepare('SELECT * FROM accounts WHERE stripe_customer_id = ?').bind(obj.customer).first();
    if (a) {
      const deleted = event.type === 'customer.subscription.deleted';
      const active = !deleted && ACTIVE_STATUSES.has(obj.status);
      await env.DB.prepare('UPDATE accounts SET plan = ?, sub_status = ?, stripe_customer_id = ?, stripe_subscription_id = ? WHERE id = ?')
        .bind(active ? 'pro' : 'free', deleted ? 'canceled' : obj.status, obj.customer, active ? obj.id : null, a.id).run();
      if (a.plan === 'pro' && !active) {
        await sendEmail(env, a.email, 'Your account is back on the Free plan',
          `<p>Hi ${esc(a.name)},</p><p>Your Pro subscription ended, so your account is on the Free plan now. Your links keep working, with ${fmt(PLANS.free.clickLimit)} clicks per month included.</p><p><a href="${base}/app">Upgrade again any time</a></p>`);
      }
    }
  }
  return new Response('ok');
}

// ---------------------------------------------------------------------------
// Owner page
// ---------------------------------------------------------------------------

async function ownerPage(env, request, url) {
  if (!(await isOwner(env, request))) {
    const body = `<div class="card" style="max-width:380px;margin:20px auto"><h1>Owner</h1>${flash(url)}
${env.OWNER_PASSWORD ? '' : '<p class="bad">Set the OWNER_PASSWORD secret first.</p>'}
<form method="post" action="/owner/login"><label>Password</label><input name="password" type="password" required><p><button class="btn">Log in</button></p></form></div>`;
    return layout(env, 'Owner', body);
  }
  const month = monthKey();
  const res = await env.DB.prepare(`SELECT a.*, COALESCE(u.clicks, 0) AS month_clicks,
      (SELECT COUNT(*) FROM links l WHERE l.account_id = a.id) AS link_count
    FROM accounts a LEFT JOIN usage u ON u.account_id = a.id AND u.month = ? ORDER BY a.id DESC LIMIT 2000`).bind(month).all();
  const accounts = res.results || [];
  const paying = accounts.filter((a) => a.plan === 'pro' && a.stripe_subscription_id && ACTIVE_STATUSES.has(a.sub_status || ''));
  const totalClicks = accounts.reduce((s, a) => s + a.month_clicks, 0);
  const overFree = accounts.filter((a) => a.plan === 'free' && a.month_clicks >= PLANS.free.clickLimit);

  const warnings = [];
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) warnings.push('Emails are off: set RESEND_API_KEY and EMAIL_FROM.');
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_PRICE_PRO || !env.STRIPE_WEBHOOK_SECRET) warnings.push('Payments are off: set STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and STRIPE_PRICE_PRO.');
  if (!env.PUBLIC_ORIGIN) warnings.push('Set PUBLIC_ORIGIN, for example https://go.gotracking.cc.');
  if (!env.OWNER_EMAIL) warnings.push('Set OWNER_EMAIL to get signup and limit emails.');

  const rows = accounts.map((a) => {
    const plan = PLANS[a.plan] || PLANS.free;
    const over = a.month_clicks >= plan.clickLimit;
    return `<tr><td><b>${esc(a.slug)}</b><div class="small muted">${esc(a.name)}</div></td><td class="small">${esc(a.email)}</td>
<td><span class="badge">${esc(plan.name)}</span>${a.sub_status ? `<div class="small muted">${esc(a.sub_status)}</div>` : ''}</td>
<td class="${over ? 'warn' : ''}">${fmt(a.month_clicks)}</td><td>${fmt(a.link_count)}</td><td class="small">${fmtDate(a.created_at)}</td>
<td>${a.status === 'active' ? '<span class="ok">Active</span>' : '<span class="bad">Paused</span>'}</td>
<td><form class="inline" method="post" action="/owner/accounts/${a.id}"><input type="hidden" name="action" value="${a.status === 'active' ? 'pause' : 'activate'}"><button class="btn ghost small">${a.status === 'active' ? 'Pause' : 'Activate'}</button></form>
<form class="inline" method="post" action="/owner/accounts/${a.id}"><input type="hidden" name="action" value="${a.plan === 'pro' ? 'free' : 'pro'}"><button class="btn ghost small">${a.plan === 'pro' ? 'Set Free' : 'Give Pro'}</button></form></td></tr>`;
  }).join('');

  const body = `${flash(url)}${warnings.map((w) => `<div class="note warn">${esc(w)}</div>`).join('')}
<div class="grid"><div class="card stat"><span class="small muted">Accounts</span><b>${fmt(accounts.length)}</b></div>
<div class="card stat"><span class="small muted">Paying</span><b>${fmt(paying.length)}</b></div>
<div class="card stat"><span class="small muted">MRR</span><b>$${fmt(paying.length * PLANS.pro.price)}</b></div>
<div class="card stat"><span class="small muted">Clicks this month</span><b>${fmt(totalClicks)}</b><span class="small muted">${fmt(overFree.length)} Free accounts over the limit</span></div></div>
<div class="card"><h2>Accounts</h2><div class="scroll"><table><tr><th>Client</th><th>Email</th><th>Plan</th><th>Clicks this month</th><th>Links</th><th>Joined</th><th>Status</th><th></th></tr>${rows}</table></div>
<p class="small muted">Pause stops all of a client's links (they show "Link paused"). Give Pro sets the plan by hand, without Stripe, for example for a partner.</p></div>
<form method="post" action="/owner/logout"><button class="btn ghost small">Log out of owner page</button></form>`;
  return layout(env, 'Owner', body, { nav: '<a href="/owner">Owner</a>' });
}

async function ownerAction(request, env, id) {
  const f = await form(request);
  const a = await accountById(env, id);
  if (!a) return back('/owner', { err: 'No such account.' });
  const map = {
    pause: ['UPDATE accounts SET status = ? WHERE id = ?', 'paused'],
    activate: ['UPDATE accounts SET status = ? WHERE id = ?', 'active'],
    pro: ['UPDATE accounts SET plan = ? WHERE id = ?', 'pro'],
    free: ['UPDATE accounts SET plan = ? WHERE id = ?', 'free'],
  };
  const m = map[f.action];
  if (!m) return back('/owner', { err: 'Unknown action.' });
  await env.DB.prepare(m[0]).bind(m[1], a.id).run();
  return back('/owner', { ok: `${a.slug}: done.` });
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

async function route(request, env, ctx) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method;

  // Basic CSRF protection: a POST must come from our own pages.
  if (method === 'POST' && path !== '/stripe/webhook') {
    const o = request.headers.get('Origin');
    if (o && o !== url.origin && o !== (env.PUBLIC_ORIGIN || '').replace(/\/+$/, '')) {
      return new Response('Forbidden', { status: 403 });
    }
  }

  if (path === '/robots.txt') return new Response('User-agent: *\nDisallow: /app\nDisallow: /owner\n', { headers: { 'Content-Type': 'text/plain' } });
  if (path === '/favicon.ico') return new Response(null, { status: 204 });

  await ensureSchema(env);

  if (path === '/stripe/webhook' && method === 'POST') return stripeWebhook(request, env);

  if (path === '/') return html(landing(env));
  if (path === '/signup') {
    if (method === 'POST') return handleSignup(request, env, url);
    return html(signupPage(env, url));
  }
  if (path === '/login') return method === 'POST' ? handleLogin(request, env) : html(loginPage(env, url));
  if (path === '/logout') return redirect('/', { 'Set-Cookie': cookie('gt_s', '', 0) });
  if (path === '/forgot') return method === 'POST' ? handleForgot(request, env) : html(forgotPage(env, url));
  if (path === '/reset') return method === 'POST' ? handleReset(request, env) : html(resetPage(env, url));

  if (path === '/owner') return html(await ownerPage(env, request, url));
  if (path === '/owner/login' && method === 'POST') {
    const f = await form(request);
    if (env.OWNER_PASSWORD && env.APP_SECRET && safeEqual(String(f.password || ''), env.OWNER_PASSWORD)) {
      return redirect('/owner', { 'Set-Cookie': await makeOwnerSession(env) });
    }
    return back('/owner', { err: 'Wrong password.' });
  }
  if (path === '/owner/logout') return redirect('/', { 'Set-Cookie': cookie('gt_o', '', 0) });
  const oa = path.match(/^\/owner\/accounts\/(\d+)$/);
  if (oa && method === 'POST') {
    if (!(await isOwner(env, request))) return redirect('/owner');
    return ownerAction(request, env, Number(oa[1]));
  }

  if (path === '/app' || path.startsWith('/app/')) {
    if (!env.APP_SECRET) return html(messagePage(env, 'Not set up', 'Set the APP_SECRET secret first.'), 500);
    const account = await currentAccount(env, request);
    if (!account) return redirect('/login');
    if (path === '/app') return html(await dashboard(env, request, url, account));
    if (method === 'POST') {
      if (path === '/app/links') return createLink(request, env, account);
      if (path === '/app/billing/checkout') return checkout(request, env, account);
      if (path === '/app/billing/portal') return portal(request, env, account);
      const m = path.match(/^\/app\/links\/(\d+)\/(update|toggle|delete)$/);
      if (m) {
        const id = Number(m[1]);
        if (m[2] === 'update') return updateLink(request, env, account, id);
        const link = await env.DB.prepare('SELECT * FROM links WHERE id = ? AND account_id = ?').bind(id, account.id).first();
        if (!link) return back('/app', { err: 'Link not found.' });
        if (m[2] === 'toggle') {
          await env.DB.prepare('UPDATE links SET disabled = ? WHERE id = ?').bind(link.disabled ? 0 : 1, id).run();
          return back(`/app/links/${id}`, { ok: link.disabled ? 'Link is on.' : 'Link is off.' });
        }
        await env.DB.batch([
          env.DB.prepare('DELETE FROM clicks WHERE link_id = ?').bind(id),
          env.DB.prepare('DELETE FROM link_usage WHERE link_id = ?').bind(id),
          env.DB.prepare('DELETE FROM links WHERE id = ?').bind(id),
        ]);
        return back('/app', { ok: 'Link deleted.' });
      }
    }
    const lp = path.match(/^\/app\/links\/(\d+)$/);
    if (lp) return linkPage(env, request, url, account, Number(lp[1]));
    return html(messagePage(env, 'Not found', 'This page does not exist.'), 404);
  }

  const parts = path.split('/').filter(Boolean);
  if (parts.length === 2 && (method === 'GET' || method === 'HEAD')) {
    return handleLink(request, env, ctx, decodeURIComponent(parts[0]).toLowerCase(), decodeURIComponent(parts[1]));
  }
  return html(messagePage(env, 'Not found', 'This page does not exist.'), 404);
}

export default {
  async fetch(request, env, ctx) {
    try {
      return await route(request, env, ctx);
    } catch (e) {
      console.log('error', e && e.stack);
      return html(messagePage(env, 'Something went wrong', 'Please try again in a minute.'), 500);
    }
  },

  // Daily cleanup (Cron Trigger, for example 0 9 * * *).
  async scheduled(event, env) {
    await ensureSchema(env);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM clicks WHERE ts < ?').bind(now() - CONFIG.keepClicksDays * 86400000),
      env.DB.prepare('DELETE FROM resets WHERE expires < ?').bind(now()),
    ]);
  },
};
