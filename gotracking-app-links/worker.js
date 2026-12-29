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

import { PLANS, MARKETPLACES } from './config.js';
import { esc, fmt, appLayout, plainLayout, ICONS, FAVICON_SVG } from './ui.js';
import {
  welcomeEmail, firstLinkReminderEmail, nearLimitEmail, overLimitEmail, doubleLimitEmail, pauseWarningEmail, linksPausedEmail, afterPauseEmail, paymentProblemEmail, proEndedEmail, resetEmail,
  FOLLOW_UPS, followUpEmail,
} from './emails.js';
import { EMAIL_FLOW, EMAIL_TYPES, emailLog, trackLinks, upgradeState } from './owner-stats.js';
import qrcode from 'qrcode-generator';
import { homePage, pricingPage, guidePage, termsPage, privacyPage, sitemapXml } from './site.js';
import { urlgeniusPage, instagramPage, tiktokPage } from './seo.js';

// ---------------------------------------------------------------------------
// Settings you may want to change
// ---------------------------------------------------------------------------

export { PLANS, MARKETPLACES };

const CONFIG = {
  warnShare: 0.8, // email a Free client at 80% of the monthly clicks
  afterPauseDays: [1, 2, 3, 10], // days from the pause to each email after it
  pausedPageButton: true, // the page of a paused link has a button to Amazon
  followUpEveryDays: 2, // days between emails to a Free client who is over the limit and still active (1 = every day)
  sessionDays: 30,
  resetHours: 2,
  pbkdf2Iterations: 100000, // the Workers runtime maximum
  keepClicksDays: 400,
};

const SHORT_HOSTS = ['amzn.to', 'amzn.eu', 'amzn.asia', 'a.co'];

// Query parameters Amazon Attribution and the Brand Referral Bonus rely on.
const ATTRIBUTION_PARAMS = ['maas', 'aa_campaignid', 'aa_adgroupid', 'aa_creativeid', 'ref_', 'tag'];

const IOS_SCHEME = 'com.amazon.mobile.shopping.web://';
const ANDROID_PACKAGE = 'com.amazon.mShop.android.shopping';

const RESERVED = new Set([
  'app', 'owner', 'login', 'logout', 'unsubscribe', 'signup', 'forgot', 'reset', 'stripe', 'api', 'static', 'assets',
  'www', 'admin', 'pricing', 'terms', 'privacy', 'help', 'support', 'billing', 'about', 'blog', 'docs',
  'favicon.ico', 'favicon.svg', 'robots.txt', 'sitemap.xml', 'brand-referral-bonus', 'features', 'contact',
  'l', 'go', 'link', 'links', 'demo', 'urlgenius-alternative', 'amazon-deep-link-instagram', 'amazon-deep-link-tiktok',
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

export { esc };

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

const EVENTS_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    ts INTEGER NOT NULL,
    type TEXT NOT NULL,
    detail TEXT,
    device TEXT,
    country TEXT
  )`,
  `CREATE INDEX IF NOT EXISTS events_account_ts ON events(account_id, ts)`,
];

// One row per email to a customer, with what happened to it. token is in the open picture and the button links.
const EMAILS_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS emails (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL,
    ts INTEGER NOT NULL,
    name TEXT NOT NULL,
    ok INTEGER NOT NULL,
    token TEXT NOT NULL UNIQUE,
    resend_id TEXT,
    delivered_at INTEGER,
    opened_at INTEGER,
    clicked_at INTEGER,
    bounced_at INTEGER,
    spam_at INTEGER
  )`,
  `CREATE INDEX IF NOT EXISTS emails_account_ts ON emails(account_id, ts)`,
  `CREATE INDEX IF NOT EXISTS emails_resend ON emails(resend_id)`,
];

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
  ...EVENTS_SCHEMA,
  ...EMAILS_SCHEMA,
];

let schemaReady = false;

async function ensureSchema(env) {
  if (schemaReady) return;
  if (!env.DB) throw new Error('The D1 database is not connected (binding DB).');
  await env.DB.batch(SCHEMA.map((s) => env.DB.prepare(s)));
  schemaReady = true;
}

// ---------------------------------------------------------------------------
// Customer activity log (for the owner dashboard only)
// ---------------------------------------------------------------------------

const EVENT_NAMES = {
  signup: 'Signed up',
  login: 'Logged in',
  login_failed: 'Wrong password at login',
  forgot: 'Asked for a password reset',
  reset: 'Reset the password',
  view: 'Opened page',
  link_created: 'Created a link',
  link_error: 'Could not create a link',
  link_updated: 'Changed a link',
  link_toggled: 'Turned a link on or off',
  link_deleted: 'Deleted a link',
  csv_export: 'Exported links (CSV)',
  qr_download: 'Downloaded a QR code',
  checkout_started: 'Opened the payment page',
  checkout_error: 'Payment page failed to open',
  portal_opened: 'Opened billing management',
  subscription: 'Subscription changed',
  profile_updated: 'Changed profile',
  password_changed: 'Changed password',
  email: 'Email to customer',
  links_paused: 'Links paused at the Free limit',
  links_unpaused: 'Links turned back on by you',
  reminders_off: 'Unsubscribed from emails about Pro',
};

function eventContext(request) {
  if (!request) return {};
  const c = detectClient(request.headers.get('User-Agent') || '');
  return { device: c.os || '', country: (request.cf && request.cf.country) || '' };
}

// Records one thing a customer did. Never breaks the page if it fails.
async function logEvent(env, accountId, type, detail = '', request = null) {
  if (!accountId || !env.DB) return;
  try {
    const cx = eventContext(request);
    await env.DB.prepare('INSERT INTO events (account_id, ts, type, detail, device, country) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(accountId, now(), type, String(detail || '').slice(0, 300), cx.device || null, cx.country || null).run();
  } catch (e) {
    console.log('event log failed', e && e.message);
  }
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
  if (!safeEqual(good, sig)) return null;
  account.free_paused = await isFreePaused(env, account);
  return account;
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

// All mail goes out from the EMAIL_FROM address. A personal email keeps that address and only changes the name shown.
export function senderFor(env, name) {
  if (!name) return env.EMAIL_FROM;
  const m = /<([^>]+)>/.exec(env.EMAIL_FROM);
  return `${name} <${m ? m[1] : env.EMAIL_FROM.trim()}>`;
}

// Returns { ok, id }. id is Resend's id of the email.
async function deliver(env, to, m) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM || !to) {
    console.log('email skipped (Resend not configured):', m.subject, '->', to);
    return { ok: false, id: null };
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: senderFor(env, m.from),
        to: [to],
        subject: m.subject,
        html: `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a;max-width:560px">${m.html}<p style="color:#777;font-size:13px;margin-top:24px">${esc(brand(env))}</p></div>`,
        ...(m.unsubscribe ? { headers: { 'List-Unsubscribe': `<${m.unsubscribe}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {}),
      }),
    });
    if (!res.ok) {
      console.log('Resend error', res.status, await res.text());
      return { ok: false, id: null };
    }
    const data = await res.json().catch(() => ({}));
    return { ok: true, id: data.id || null };
  } catch (e) {
    console.log('Resend not reachable', e && e.message);
    return { ok: false, id: null };
  }
}

async function sendEmail(env, to, subject, html, from) {
  return (await deliver(env, to, { subject, html, from })).ok;
}

// Sends one email to a customer and stores it, so that the owner page can show if it was delivered, opened and clicked.
async function sendTracked(env, account, what, m) {
  const token = randomString(24);
  const base = (env.PUBLIC_ORIGIN || '').replace(/\/+$/, '');
  const { ok, id } = await deliver(env, account.email, { ...m, html: trackLinks(m.html, base, token) });
  try {
    await env.DB.prepare('INSERT INTO emails (account_id, ts, name, ok, token, resend_id) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(account.id, now(), what, ok ? 1 : 0, token, id).run();
  } catch (e) {
    console.log('email not stored', e && e.message);
  }
  return ok;
}

// The same, and also noted in the customer's activity.
async function sendClientEmail(env, account, what, m) {
  const ok = await sendTracked(env, account, what, m);
  await logEvent(env, account.id, 'email', `${what} ${ok ? 'sent' : 'NOT sent'}`);
  return ok;
}

async function markEmail(env, token, clicked) {
  try {
    const t = now();
    // A click also counts as an open: many mail apps block pictures.
    await env.DB.prepare(`UPDATE emails SET opened_at = COALESCE(opened_at, ?1)${clicked ? ', clicked_at = COALESCE(clicked_at, ?1)' : ''} WHERE token = ?2`)
      .bind(t, String(token)).run();
  } catch (e) {
    console.log('email mark failed', e && e.message);
  }
}

const PIXEL = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), (c) => c.charCodeAt(0));

// Resend signs its webhooks the Svix way: HMAC-SHA256 over "id.timestamp.body".
export async function verifyResendSignature(payload, headers, secret, toleranceSec = 300) {
  const id = headers.get('svix-id');
  const ts = headers.get('svix-timestamp');
  if (!id || !ts || !secret) return false;
  if (!(Math.abs(Math.floor(now() / 1000) - Number(ts)) <= toleranceSec)) return false;
  const key = await crypto.subtle.importKey('raw', unb64(secret.replace(/^whsec_/, '')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const good = b64(await crypto.subtle.sign('HMAC', key, enc.encode(`${id}.${ts}.${payload}`)));
  // b64() is URL-safe without padding, so bring the header to the same form.
  return (headers.get('svix-signature') || '').split(' ').some((x) => x.startsWith('v1,')
    && safeEqual(x.slice(3).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), good));
}

const RESEND_COLUMNS = { 'email.delivered': 'delivered_at', 'email.bounced': 'bounced_at', 'email.complained': 'spam_at' };

async function resendWebhook(request, env) {
  const payload = await request.text();
  if (!(await verifyResendSignature(payload, request.headers, env.RESEND_WEBHOOK_SECRET))) return new Response('bad signature', { status: 400 });
  const event = JSON.parse(payload);
  const column = RESEND_COLUMNS[event.type];
  const id = event.data && event.data.email_id;
  if (!column || !id) return new Response('ok');
  const at = Date.parse(event.created_at) || now();
  const r = await env.DB.prepare(`UPDATE emails SET ${column} = COALESCE(${column}, ?) WHERE resend_id = ?`).bind(at, id).run();
  // The report can arrive before the email is stored: ask Resend to try again. Later on an unknown id is an email to the owner.
  if (!(r.meta && r.meta.changes) && now() - at < 60000) return new Response('try again', { status: 404 });
  return new Response('ok');
}

// Once, about a day after signup (daily cron, signups from the last 3 days), to customers who still have no link.
async function sendFirstLinkReminders(env) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return;
  const base = (env.PUBLIC_ORIGIN || '').replace(/\/+$/, '');
  if (!base) return;
  const res = await env.DB.prepare(`SELECT a.id, a.name, a.email FROM accounts a
    WHERE a.status = 'active' AND a.plan = 'free' AND a.created_at < ? AND a.created_at > ?
      AND NOT EXISTS (SELECT 1 FROM links l WHERE l.account_id = a.id)
      AND NOT EXISTS (SELECT 1 FROM notices n WHERE n.account_id = a.id AND n.kind = 'first_link_reminder')
    LIMIT 200`).bind(now() - 20 * 3600000, now() - 3 * 86400000).all();
  for (const a of res.results || []) {
    await env.DB.prepare(`INSERT OR IGNORE INTO notices (account_id, month, kind) VALUES (?, 'once', 'first_link_reminder')`).bind(a.id).run();
    await sendClientEmail(env, a, 'first link reminder', firstLinkReminderEmail(env, base, a.name));
  }
}

// Send each notice at most once per account per month.
async function noticeOnce(env, accountId, kind) {
  const r = await env.DB.prepare('INSERT OR IGNORE INTO notices (account_id, month, kind) VALUES (?, ?, ?)')
    .bind(accountId, monthKey(), kind).run();
  return (r.meta && r.meta.changes) > 0;
}

// Free links are paused when this month has a 'free_pause' notice. So a new month or Pro turns them on again by itself.
// A 'pause_off' notice means no pause this month: the owner turned the links back on, or the client was on Pro this month.
const FREE_PAUSED_SQL = `EXISTS (SELECT 1 FROM notices n WHERE n.account_id = a.id AND n.month = ? AND n.kind = 'free_pause')`;

async function isFreePaused(env, account) {
  if (account.plan !== 'free') return false;
  return Boolean(await env.DB.prepare(`SELECT 1 FROM notices WHERE account_id = ? AND month = ? AND kind = 'free_pause'`).bind(account.id, monthKey()).first());
}

async function noPauseThisMonth(env, accountId) {
  await env.DB.batch([
    env.DB.prepare(`INSERT OR IGNORE INTO notices (account_id, month, kind) VALUES (?, ?, 'pause_off')`).bind(accountId, monthKey()),
    env.DB.prepare(`DELETE FROM notices WHERE account_id = ? AND month = ? AND kind = 'free_pause'`).bind(accountId, monthKey()),
  ]);
}

// At 5,000 clicks: the email that says the links are paused, and the pause itself. Nothing is paused unless that email
// really went out (the daily cron tries again if it failed). Only unsubscribed clients are paused without an email.
async function pauseStep(env, account, base, daily = false) {
  if (!(await isUnsubscribedNow(env, account.id))) {
    if (!(await noticeOnce(env, account.id, 'pause_notice')) && !daily) return;
    await takeUpgradeDay(env, account.id);
    if (!(await sendClientEmail(env, account, 'links paused email', linksPausedEmail(env, base, account.name, await unsubscribeUrl(env, base, account.id))))) return;
  }
  if (!(await noticeOnce(env, account.id, 'free_pause'))) return;
  await logEvent(env, account.id, 'links_paused');
  if (env.OWNER_EMAIL) {
    await sendEmail(env, env.OWNER_EMAIL, `Free client paused: ${account.slug}`,
      `<p>${esc(account.slug)} (${esc(account.email)}) reached ${fmt(PLANS.free.pauseAt)} clicks this month. Their links are paused until they upgrade or the month ends.</p><p><a href="${base}/owner/accounts/${account.id}">Turn the links back on</a></p>`);
  }
}

async function isUnsubscribedNow(env, accountId) {
  return Boolean(await env.DB.prepare(`SELECT 1 FROM notices WHERE account_id = ? AND kind = 'no_followups'`).bind(accountId).first());
}

// Every day (cron): a pause that is still due, and the emails after the pause.
export async function sendPauses(env) {
  const base = (env.PUBLIC_ORIGIN || '').replace(/\/+$/, '');
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM || !base) return;
  const month = monthKey();
  const due = await env.DB.prepare(`SELECT a.id, a.name, a.email, a.slug, a.plan FROM accounts a JOIN usage u ON u.account_id = a.id AND u.month = ?
    WHERE a.status = 'active' AND a.plan = 'free' AND u.clicks >= ?
      AND NOT EXISTS (SELECT 1 FROM notices n WHERE n.account_id = a.id AND n.month = u.month AND n.kind IN ('free_pause', 'pause_off'))
    LIMIT 500`).bind(month, PLANS.free.pauseAt).all();
  for (const a of due.results || []) await pauseStep(env, a, base, true);

  // Only while the links are paused: they stop after an upgrade, on the 1st, when the owner turns the links on, or after Unsubscribe.
  const paused = await env.DB.prepare(`SELECT a.id, a.name, a.email,
      (SELECT MAX(ts) FROM emails e WHERE e.account_id = a.id AND e.name = 'links paused email' AND e.ok = 1) AS paused_at,
      (SELECT COUNT(*) FROM notices n WHERE n.account_id = a.id AND n.month = p.month AND n.kind LIKE 'after_pause_%') AS sent
    FROM accounts a JOIN notices p ON p.account_id = a.id AND p.month = ? AND p.kind = 'free_pause'
    WHERE a.status = 'active' AND a.plan = 'free'
      AND NOT EXISTS (SELECT 1 FROM notices n WHERE n.account_id = a.id AND n.kind = 'no_followups')
    LIMIT 500`).bind(month).all();
  const day = (ts) => Math.floor(ts / 86400000);
  for (const a of paused.results || []) {
    const n = a.sent + 1;
    if (!a.paused_at || n > CONFIG.afterPauseDays.length || day(now()) - day(a.paused_at) < CONFIG.afterPauseDays[n - 1]) continue;
    if (!(await takeUpgradeDay(env, a.id)) || !(await noticeOnce(env, a.id, `after_pause_${n}`))) continue;
    await sendClientEmail(env, a, `after pause ${n} email`, afterPauseEmail(env, base, a.name, n, await unsubscribeUrl(env, base, a.id)));
  }
}

// Emails that suggest Pro (800, 1,000 and 2,000 clicks, and the follow-ups): at most one per client per day.
// The day is stored in the month column of notices.
const dayKey = (ts = now()) => new Date(ts).toISOString().slice(0, 10);

async function takeUpgradeDay(env, accountId) {
  const r = await env.DB.prepare(`INSERT OR IGNORE INTO notices (account_id, month, kind) VALUES (?, ?, 'upgrade_day')`)
    .bind(accountId, dayKey()).run();
  return (r.meta && r.meta.changes) > 0;
}

export async function usageNotices(env, account, clicks, base) {
  const plan = PLANS[account.plan] || PLANS.free;
  if (plan.key === 'free') {
    if (clicks >= plan.clickLimit && env.OWNER_EMAIL && (await noticeOnce(env, account.id, 'owner_over'))) {
      await sendEmail(env, env.OWNER_EMAIL, `Free client over limit: ${account.slug}`,
        `<p>${esc(account.slug)} (${esc(account.email)}) passed ${fmt(plan.clickLimit)} clicks this month on the Free plan.</p><p><a href="${base}/owner">Owner page</a></p>`);
    }
    await clickEmail(env, account, clicks, base);
  } else if (clicks >= plan.clickLimit && (await noticeOnce(env, account.id, 'fairuse'))) {
    if (env.OWNER_EMAIL) {
      await sendEmail(env, env.OWNER_EMAIL, `Pro client over fair use: ${account.slug}`,
        `<p>${esc(account.slug)} (${esc(account.email)}) passed ${fmt(plan.clickLimit)} clicks this month on Pro. Links keep working.</p><p><a href="${base}/owner">Owner page</a></p>`);
    }
  }
}

// The email for the number of clicks, each once a month, never to an unsubscribed client. The warnings from 3,000 clicks go out at once.
// For 800 to 2,000 clicks: if another one went out today, it waits for the next day.
async function clickEmail(env, account, clicks, base) {
  const limit = PLANS.free.clickLimit;
  if (clicks < Math.floor(limit * CONFIG.warnShare)) return false;
  const warnings = PLANS.free.pauseWarnings;
  if (clicks >= warnings[0]) {
    if (await env.DB.prepare(`SELECT 1 FROM notices WHERE account_id = ? AND month = ? AND kind = 'pause_off'`).bind(account.id, monthKey()).first()) return false;
    if (clicks >= PLANS.free.pauseAt) {
      await pauseStep(env, account, base);
      return true;
    }
    const n = warnings.filter((x) => clicks >= x).length;
    if ((await isUnsubscribedNow(env, account.id)) || !(await noticeOnce(env, account.id, `pause_warning_${n}`))) return false;
    await takeUpgradeDay(env, account.id);
    await sendClientEmail(env, account, `pause warning ${n} email`, pauseWarningEmail(env, base, account.name, clicks, n, await unsubscribeUrl(env, base, account.id)));
    return true;
  }
  const kind = clicks >= limit * 2 ? 'double' : clicks >= limit ? 'over' : 'warn';
  const done = await env.DB.prepare(`SELECT 1 FROM notices WHERE account_id = ? AND ((month = ? AND kind = ?) OR (month = ? AND kind = 'upgrade_day') OR kind = 'no_followups') LIMIT 1`)
    .bind(account.id, monthKey(), kind, dayKey()).first();
  if (done || !(await takeUpgradeDay(env, account.id)) || !(await noticeOnce(env, account.id, kind))) return false;
  const stop = await unsubscribeUrl(env, base, account.id);
  if (kind === 'warn') await sendClientEmail(env, account, 'near limit email', nearLimitEmail(env, base, account.name, clicks, stop));
  else if (kind === 'over') await sendClientEmail(env, account, 'over limit email', overLimitEmail(env, base, account.name, stop));
  else await sendClientEmail(env, account, 'double limit email', doubleLimitEmail(env, base, account.name, stop));
  return true;
}

// Every day (cron): Free clients from 1,000 to 3,000 clicks whose links got a click in the last 24 hours.
// Each gets the next follow-up text when followUpEveryDays have passed since the last email about Pro.
export async function sendFollowUps(env) {
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) return;
  const base = (env.PUBLIC_ORIGIN || '').replace(/\/+$/, '');
  if (!base) return;
  const res = await env.DB.prepare(`SELECT a.id, a.name, a.email, a.slug, a.plan, u.clicks,
      (SELECT MAX(month) FROM notices n WHERE n.account_id = a.id AND n.kind = 'upgrade_day') AS last_day,
      (SELECT COUNT(*) FROM notices n WHERE n.account_id = a.id AND n.kind LIKE 'follow_up_%') AS sent
    FROM accounts a JOIN usage u ON u.account_id = a.id AND u.month = ?
    WHERE a.status = 'active' AND a.plan = 'free' AND u.clicks >= ? AND u.clicks < ?
      AND EXISTS (SELECT 1 FROM clicks c WHERE c.account_id = a.id AND c.ts > ?)
      AND NOT EXISTS (SELECT 1 FROM notices n WHERE n.account_id = a.id AND n.kind = 'no_followups')
    LIMIT 500`).bind(monthKey(), PLANS.free.clickLimit, PLANS.free.pauseWarnings[0], now() - 86400000).all();
  for (const a of res.results || []) {
    // An email for the number of clicks comes first if it is still due.
    if (await clickEmail(env, a, a.clicks, base)) continue;
    if (a.last_day && a.last_day > dayKey(now() - CONFIG.followUpEveryDays * 86400000)) continue;
    if (!(await takeUpgradeDay(env, a.id))) continue;
    await env.DB.prepare('INSERT OR IGNORE INTO notices (account_id, month, kind) VALUES (?, ?, ?)')
      .bind(a.id, monthKey(), `follow_up_${a.sent + 1}`).run();
    const n = (a.sent % FOLLOW_UPS) + 1;
    await sendClientEmail(env, a, `follow-up ${n} email`, followUpEmail(env, base, a.name, a.clicks, n, await unsubscribeUrl(env, base, a.id)));
  }
}

// The Unsubscribe link in every email that suggests Pro. Opening it only shows a button, because mail scanners open links too.
// A POST unsubscribes: from that button, or from the mail app's own unsubscribe button.
// Account emails (welcome, first link, Pro started or ended, password reset) still go out.
async function unsubscribeSignature(env, accountId) {
  return hex(await hmac(env.APP_SECRET, `unsubscribe:${accountId}`)).slice(0, 32);
}

async function unsubscribeUrl(env, base, accountId) {
  return `${base}/unsubscribe?a=${accountId}&s=${await unsubscribeSignature(env, accountId)}`;
}

async function unsubscribe(request, env, url) {
  const id = Number(url.searchParams.get('a'));
  const sig = String(url.searchParams.get('s') || '');
  if (!env.APP_SECRET || !Number.isInteger(id) || id < 1 || !safeEqual(await unsubscribeSignature(env, id), sig)) {
    return html(messagePage(env, 'Link not found', 'This link is not complete. Reply to our email and we will unsubscribe you.'), 404);
  }
  if (request.method !== 'POST') {
    return html(layout(env, 'Unsubscribe', `<div class="card center"><h1>Unsubscribe?</h1><p class="muted">We will stop writing to you about your clicks and about Pro. On the Free plan your links still pause at ${fmt(PLANS.free.pauseAt)} clicks in a month.</p><form method="post" action="/unsubscribe?a=${id}&amp;s=${esc(sig)}"><button class="btn lg block">Unsubscribe</button></form></div>`));
  }
  const r = await env.DB.prepare(`INSERT OR IGNORE INTO notices (account_id, month, kind) VALUES (?, 'once', 'no_followups')`).bind(id).run();
  if (r.meta && r.meta.changes) await logEvent(env, id, 'reminders_off', '', request);
  return html(messagePage(env, 'You are unsubscribed', `We will not write to you about your clicks or Pro any more. On the Free plan your links still pause at ${fmt(PLANS.free.pauseAt)} clicks in a month.`));
}

// ---------------------------------------------------------------------------
// The redirect (hot path)
// ---------------------------------------------------------------------------

async function handleLink(request, env, ctx, slug, code) {
  const row = await env.DB.prepare(
    `SELECT l.id AS link_id, l.dest_url, l.disabled, l.label, a.id AS account_id, a.status, a.plan, a.email, a.name, a.slug,
       ${FREE_PAUSED_SQL} AS free_paused
     FROM links l JOIN accounts a ON a.id = l.account_id WHERE a.slug = ? AND l.code = ?`)
    .bind(monthKey(), slug, code).first();

  if (!row || row.disabled) return html(messagePage(env, 'Link not found', 'This link does not exist or was turned off by its owner.'), 404);
  if (row.status !== 'active') return html(messagePage(env, 'Link paused', 'This link is paused. Please check back later.'), 200);
  if (row.plan === 'free' && row.free_paused) return html(pausedPage(env, row.dest_url), 200, { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });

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

// What a shopper sees when a Free client's links are paused. No click is counted.
export function pausedPage(env, dest) {
  if (!CONFIG.pausedPageButton) return messagePage(env, 'Link paused', 'This link is paused. Please check back later.');
  return layout(env, 'Link paused', `<div class="card center"><h1>This link is taking a break</h1><p class="muted">You can still see the product on Amazon.</p><p><a class="btn lg block" rel="noreferrer" href="${esc(dest)}">Continue to Amazon</a></p></div>`);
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

function layout(env, title, body, opts = {}) {
  return plainLayout(env, title, body, opts);
}

function messagePage(env, title, text) {
  return layout(env, title, `<div class="card center"><h1>${esc(title)}</h1><p class="muted">${esc(text)}</p><p><a class="btn ghost" href="/">Go to the home page</a></p></div>`);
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

const guestNav = '<a class="login" href="/login">Log in</a><a class="btn" href="/signup">Start free</a>';

// ---------------------------------------------------------------------------
// Sign up, log in, password reset
// ---------------------------------------------------------------------------

function signupPage(env, url, values = {}) {
  const host = esc(origin(env, { url: url.toString() }).replace(/^https?:\/\//, ''));
  const pro = (url.searchParams.get('plan') || values.plan) === 'pro';
  const body = `<div class="card">
<h1>Create your account</h1><p class="muted">${pro ? `You chose Pro. Create your account first, then pay $${PLANS.pro.price} per month.` : `Free forever up to ${fmt(PLANS.free.clickLimit)} clicks per month. No card needed.`}</p>${flash(url)}
<form method="post" action="/signup">
<label for="name">Brand name</label><input id="name" name="name" required maxlength="60" value="${esc(values.name || '')}" placeholder="Acme Kitchen" autocomplete="organization">
<label for="slug">Your link name</label><input id="slug" name="slug" maxlength="30" value="${esc(values.slug || '')}" placeholder="acme" pattern="[a-z0-9-]{3,30}" autocapitalize="none">
<p class="small muted" style="margin-top:6px">Lowercase letters, numbers and dashes. Your links will look like ${host}/<b id="slugv">${esc(values.slug || 'acme')}</b>/summer</p>
<label for="email">Work email</label><input id="email" name="email" type="email" required value="${esc(values.email || '')}" autocomplete="email">
<label for="password">Password</label><input id="password" name="password" type="password" required minlength="8" autocomplete="new-password" placeholder="At least 8 characters">
<input type="hidden" name="plan" value="${pro ? 'pro' : ''}">
<p style="margin-top:20px"><button class="btn lg block">Create account</button></p>
<p class="small muted center">By creating an account you agree to the <a href="${esc(env.TERMS_URL || '/terms')}">Terms of Service</a> and <a href="${esc(env.PRIVACY_URL || '/privacy')}">Privacy Policy</a>.</p></form>
<p class="small center" style="margin:0">Already have an account? <a href="/login"><b>Log in</b></a></p></div>
<script>(function(){var n=document.getElementById('name'),s=document.getElementById('slug'),v=document.getElementById('slugv'),touched=${values.slug ? 'true' : 'false'};
function sl(x){return x.toLowerCase().trim().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,30)}
n.addEventListener('input',function(){if(!touched){s.value=sl(n.value);v.textContent=s.value||'acme'}});
s.addEventListener('input',function(){touched=true;v.textContent=s.value||'acme'});})();</script>`;
  return layout(env, 'Create your account', body, { nav: '<a class="login" href="/login">Log in</a>' });
}

// Workspace page to open after login, so links in emails still lead there when the client is logged out.
// Only our own /app pages are allowed.
export function afterLogin(next) {
  return /^\/app(\/[a-z0-9]+)*$/.test(String(next || '')) ? String(next) : '/app';
}

function loginPage(env, url) {
  const next = afterLogin(url.searchParams.get('next'));
  const body = `<div class="card"><h1>Welcome back</h1><p class="muted">Log in to your workspace.</p>${flash(url)}
<form method="post" action="/login">${next === '/app' ? '' : `<input type="hidden" name="next" value="${esc(next)}">`}<label for="email">Email</label><input id="email" name="email" type="email" required autocomplete="email">
<label for="password">Password</label><input id="password" name="password" type="password" required autocomplete="current-password">
<p style="margin-top:20px"><button class="btn lg block">Log in</button></p></form>
<p class="small center" style="margin:0"><a href="/forgot">Forgot your password?</a> &nbsp;·&nbsp; <a href="/signup"><b>Create an account</b></a></p></div>`;
  return layout(env, 'Log in', body, { nav: '<a class="btn" href="/signup">Start free</a>' });
}

function forgotPage(env, url) {
  const body = `<div class="card"><h1>Reset your password</h1><p class="muted">We will email you a link to choose a new password.</p>${flash(url)}
<form method="post" action="/forgot"><label for="email">Email</label><input id="email" name="email" type="email" required>
<p style="margin-top:20px"><button class="btn lg block">Send reset link</button></p></form><p class="small center" style="margin:0"><a href="/login">Back to log in</a></p></div>`;
  return layout(env, 'Reset password', body, { nav: guestNav });
}

function resetPage(env, url) {
  const token = url.searchParams.get('token') || '';
  const body = `<div class="card"><h1>Choose a new password</h1>${flash(url)}
<form method="post" action="/reset"><input type="hidden" name="token" value="${esc(token)}">
<label for="password">New password</label><input id="password" name="password" type="password" required minlength="8" autocomplete="new-password">
<p style="margin-top:20px"><button class="btn lg block">Save password</button></p></form></div>`;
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
  const welcome = welcomeEmail(env, base, name);
  const welcomed = await sendTracked(env, r, 'welcome email', welcome);
  if (env.OWNER_EMAIL) await sendEmail(env, env.OWNER_EMAIL, `New signup: ${slug}`, `<p>${esc(name)} (${esc(email)}) signed up.</p>`);
  await logEvent(env, r.id, 'signup', [f.plan === 'pro' ? 'chose Pro on the signup page' : '', welcomed ? 'welcome email sent' : 'welcome email NOT sent'].filter(Boolean).join(', '), request);

  // ev=sign_up lets the page tell Google Tag Manager that a new account was created (see COMMON_JS).
  const next = f.plan === 'pro' ? '/app/billing?upgrade=1&ev=sign_up' : '/app?ev=sign_up&ok=' + encodeURIComponent('Welcome! Your workspace is ready. Start by creating your first link.');
  return redirect(next, { 'Set-Cookie': await makeSession(env, r) });
}

async function handleLogin(request, env) {
  const f = await form(request);
  const next = afterLogin(f.next);
  const email = String(f.email || '').trim().toLowerCase();
  const account = await env.DB.prepare('SELECT * FROM accounts WHERE email = ?').bind(email).first();
  if (!account || !(await checkPassword(String(f.password || ''), account.pass_hash))) {
    if (account) await logEvent(env, account.id, 'login_failed', '', request);
    return back('/login', { ...(next === '/app' ? {} : { next }), err: 'Wrong email or password.' });
  }
  await logEvent(env, account.id, 'login', '', request);
  return redirect(next, { 'Set-Cookie': await makeSession(env, account) });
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
    const m = resetEmail(env, link, account.name, CONFIG.resetHours);
    const ok = await sendTracked(env, account, 'password reset email', m);
    await logEvent(env, account.id, 'forgot', `password reset email ${ok ? 'sent' : 'NOT sent'}`, request);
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
  await logEvent(env, r.account_id, 'reset', '', request);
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

function hasTag(destUrl) {
  try { return parseAmazonUrl(destUrl).hasAttribution; } catch { return false; }
}

function attributionBadge(destUrl) {
  return hasTag(destUrl)
    ? '<span class="badge ok" title="Amazon Attribution tag found">Attribution ✓</span>'
    : '<span class="badge warn" title="No maas or aa_ parameters: sales from this link will not count toward the Brand Referral Bonus">No Attribution tag</span>';
}

export function qrSvg(text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 6, margin: 3, scalable: true });
}

// For a Free client over the limit, in the workspace.
function overLimitText(account) {
  return account.free_paused
    ? '<b>Your links are paused.</b> Upgrade to Pro and they work again right away. On Free they come back on the 1st of next month.'
    : `You passed the Free limit. At ${fmt(PLANS.free.pauseAt)} clicks in a month we pause Free links.`;
}

function usageBlock(account, clicks) {
  const plan = PLANS[account.plan] || PLANS.free;
  if (plan.key === 'pro') {
    return `<div class="stat"><span class="k">Clicks this month</span><b>${fmt(clicks)}</b><span class="small muted">Pro plan, unlimited clicks</span></div>`;
  }
  const pct = Math.min(100, Math.round((clicks / plan.clickLimit) * 100));
  const over = clicks >= plan.clickLimit;
  return `<div class="stat"><span class="k">Clicks this month</span><b>${fmt(clicks)} <span class="muted" style="font-size:15px;font-weight:400">of ${fmt(plan.clickLimit)}</span></b>
<div class="bar" style="margin:8px 0"><i style="width:${pct}%"></i></div>
<span class="small ${over ? 'warn' : 'muted'}">${over ? `${overLimitText(account)} <a href="/app/billing">Upgrade to Pro</a>` : 'Free plan. Resets on the 1st of each month.'}</span></div>`;
}

// Clicks per day with the number over every bar, for the customer page of the owner.
function numberedDayChart(chart, allClicks) {
  const { days, total } = chart;
  const max = Math.max(1, ...days.map((x) => x.n));
  const best = days.reduce((a, x) => (x.n > a.n ? x : a), days[0]);
  const day = (x) => new Date(x.d * 86400000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const cell = 'flex:1;min-width:0;text-align:center;font-size:11px;white-space:nowrap';
  return `<div class="card"><h2>Clicks per day, last 30 days</h2>
<div class="row" style="gap:28px;flex-wrap:wrap;margin-bottom:16px">${[
    [fmt(total), 'clicks in the last 30 days'],
    [fmt(Math.round(total / days.length)), 'a day on average'],
    [fmt(best.n), best.n ? `on the best day, ${day(best)}` : 'on the best day'],
    [fmt(allClicks), 'clicks in total, all time'],
  ].map(([n, t]) => `<div style="flex:0 0 auto"><b style="font-size:22px">${n}</b> <span class="small muted">${t}</span></div>`).join('')}</div>
<div class="scroll"><div style="min-width:960px">
<div style="display:flex;align-items:flex-end;gap:4px;height:180px;border-bottom:1px solid var(--line)">${days.map((x) => `<div title="${day(x)}: ${fmt(x.n)} clicks" style="${cell};height:100%;display:flex;flex-direction:column;justify-content:flex-end"><span class="${x.n ? '' : 'muted'}">${fmt(x.n)}</span><i style="display:block;margin-top:3px;height:${Math.round((x.n / max) * 155)}px;background:var(--brand);border-radius:4px 4px 0 0"></i></div>`).join('')}</div>
<div style="display:flex;gap:4px;margin-top:6px">${days.map((x) => `<span class="muted" style="${cell};white-space:normal;line-height:1.3">${day(x).replace(' ', '<br>')}</span>`).join('')}</div>
</div></div><p class="small muted" style="margin:8px 0 0">Days are in UTC. Today is still counting. Bots are not counted.</p></div>`;
}

function dayChart(rows) {
  const dayMap = new Map((rows || []).map((r) => [r.d, r.n]));
  const today = Math.floor(now() / 86400000);
  const days = [];
  for (let d = today - 29; d <= today; d++) days.push({ d, n: dayMap.get(d) || 0 });
  const max = Math.max(1, ...days.map((x) => x.n));
  const total = days.reduce((s, x) => s + x.n, 0);
  const svg = `<div class="chart">${days.map((x) => `<div title="${fmtDate(x.d * 86400000)}: ${x.n} clicks" style="height:${Math.round((x.n / max) * 100)}%"></div>`).join('')}</div>
<div class="row small muted" style="justify-content:space-between;margin-top:6px"><span style="flex:0 0 auto">${fmtDate((today - 29) * 86400000)}</span><span style="flex:0 0 auto">today</span></div>`;
  return { svg, total, days };
}

const APP_NAMES = { instagram: 'Instagram', threads: 'Threads', facebook: 'Facebook', messenger: 'Messenger', tiktok: 'TikTok', snapchat: 'Snapchat', pinterest: 'Pinterest', linkedin: 'LinkedIn', x: 'X', telegram: 'Telegram', whatsapp: 'WhatsApp', google: 'Google app', youtube: 'YouTube', chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox', safari: 'Safari', browser: 'Other browser' };
const OS_NAMES = { ios: 'iPhone and iPad', android: 'Android', desktop: 'Computer' };

function breakdown(res, title, names = {}) {
  const rows = res.results || [];
  const total = rows.reduce((s, r) => s + r.n, 0) || 1;
  return `<div class="card"><h3>${title}</h3>${rows.length ? `<table>${rows.map((r) => `<tr><td>${esc(names[r.k] || r.k || 'Unknown')}<div class="bar" style="height:6px;margin-top:6px"><i style="width:${Math.round((r.n / total) * 100)}%"></i></div></td><td style="text-align:right;width:70px">${fmt(r.n)}</td></tr>`).join('')}</table>` : '<p class="small muted">No clicks yet.</p>'}</div>`;
}

function billingConfigured(env) {
  return Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_PRICE_PRO);
}

function page(env, account, active, title, body) {
  return appLayout(env, { title, active, account, body, plans: PLANS });
}

async function overviewPage(env, request, url, account) {
  const base = origin(env, request);
  const month = monthKey();
  const since = now() - 30 * 86400000;
  const q = (col) => env.DB.prepare(`SELECT ${col} AS k, COUNT(*) AS n FROM clicks WHERE account_id = ? AND ts >= ? GROUP BY ${col} ORDER BY n DESC LIMIT 8`).bind(account.id, since).all();
  const [clicks, linksRes, daily, byApp, byOs, byCountry] = await Promise.all([
    monthClicks(env, account.id),
    env.DB.prepare(`SELECT l.id, l.code, l.label, l.dest_url, l.disabled, COALESCE(u.clicks, 0) AS month_clicks FROM links l
      LEFT JOIN link_usage u ON u.link_id = l.id AND u.month = ? WHERE l.account_id = ? ORDER BY month_clicks DESC, l.id DESC LIMIT 1000`).bind(month, account.id).all(),
    env.DB.prepare('SELECT CAST((ts / 86400000) AS INTEGER) AS d, COUNT(*) AS n FROM clicks WHERE account_id = ? AND ts >= ? GROUP BY d').bind(account.id, since).all(),
    q('app'), q('os'), q('country'),
  ]);
  const links = linksRes.results || [];
  const active = links.filter((l) => !l.disabled).length;
  const tagged = links.filter((l) => hasTag(l.dest_url)).length;
  const chart = dayChart(daily.results);

  const steps = [
    [true, 'Create your account', 'Done. Welcome!'],
    [links.length > 0, 'Create your first link', 'Paste a product, Brand Store or search link from Amazon. <a href="/app/links#new">Create a link</a>'],
    [tagged > 0, 'Add an Amazon Attribution tag', 'Use the click-through URL from Amazon Attribution so sales count toward the Brand Referral Bonus. <a href="/app/help#attribution">How to get it</a>'],
    [chart.total > 0, 'Test it on your phone', 'Send the link to yourself in Instagram or WhatsApp and tap it. The Amazon app should open.'],
  ];
  const doneAll = steps.every((s) => s[0]);
  const todo = doneAll ? '' : `<div class="card"><h2>Get started</h2><p class="muted small">${steps.filter((s) => s[0]).length} of ${steps.length} done</p><ul class="todo">${steps.map(([d, t, h]) => `<li class="${d ? 'done' : ''}"><span class="dot">${d ? ICONS.check : ''}</span><div><b>${t}</b><div class="small muted">${h}</div></div></li>`).join('')}</ul></div>`;

  const upgradeNote = url.searchParams.get('upgrade') && account.plan !== 'pro' && billingConfigured(env)
    ? `<div class="note">You chose Pro. <form class="inline" method="post" action="/app/billing/checkout"><button class="btn small">Continue to payment</button></form></div>` : '';

  const top = links.slice(0, 5).map((l) => {
    const short = `${base}/${account.slug}/${l.code}`;
    return `<tr><td><a href="/app/links/${l.id}" class="mono" style="text-decoration:none"><b>/${esc(l.code)}</b></a>${l.label ? `<div class="small muted">${esc(l.label)}</div>` : ''}</td><td style="text-align:right"><b>${fmt(l.month_clicks)}</b></td><td style="text-align:right;width:80px"><button class="btn ghost small" data-copy="${esc(short)}">Copy</button></td></tr>`;
  }).join('');

  const body = `${flash(url)}${upgradeNote}
<div class="ph"><div><h1>Hi, ${esc(account.name)}</h1><p class="muted">Here is how your links did in the last 30 days.</p></div><a class="btn" href="/app/links#new">Create link</a></div>
${todo}
<div class="grid" style="margin-bottom:18px">
<div class="card">${usageBlock(account, clicks)}</div>
<div class="card stat"><span class="k">Clicks, last 30 days</span><b>${fmt(chart.total)}</b><span class="small muted">People, not bots</span></div>
<div class="card stat"><span class="k">Active links</span><b>${fmt(active)}</b><span class="small muted">${fmt(links.length)} in total</span></div>
<div class="card stat"><span class="k">Links with Attribution tag</span><b class="${links.length && tagged < links.length ? 'warn' : ''}">${fmt(tagged)} <span class="muted" style="font-size:15px;font-weight:400">of ${fmt(links.length)}</span></b><span class="small muted">${links.length && tagged < links.length ? 'Some links will not earn the bonus' : 'Needed for the Brand Referral Bonus'}</span></div>
</div>
<div class="card"><h2>Clicks per day</h2>${chart.svg}</div>
<div class="grid">
<div class="card"><h3>Top links this month</h3>${top ? `<table>${top}</table><p class="small" style="margin:10px 0 0"><a href="/app/links">All links</a></p>` : '<p class="small muted">No links yet. <a href="/app/links#new">Create your first link</a></p>'}</div>
${breakdown(byApp, 'By app', APP_NAMES)}${breakdown(byOs, 'By device', OS_NAMES)}${breakdown(byCountry, 'By country')}
</div>`;
  return page(env, account, 'overview', 'Overview', body);
}

async function linksPage(env, request, url, account) {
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

  const newId = Number(url.searchParams.get('new') || 0);
  const fresh = newId ? links.find((l) => l.id === newId) : null;
  const freshCard = fresh ? (() => {
    const short = `${base}/${account.slug}/${fresh.code}`;
    return `<div class="card newlink"><div class="row" style="align-items:center"><div style="flex:3 1 300px"><span class="k small muted">Your new link is ready</span>
<div class="mono" style="font-size:18px;margin:4px 0 10px"><b>${esc(short.replace(/^https?:\/\//, ''))}</b></div>
<button class="btn" data-copy="${esc(short)}">Copy link</button> <a class="btn ghost" href="/app/links/${fresh.id}">QR code and stats</a></div>
<div style="flex:0 0 auto" class="qr">${qrSvg(short).replace('<svg ', '<svg width="110" height="110" ')}</div></div></div>`;
  })() : '';

  const rows = links.map((l) => {
    const short = `${base}/${account.slug}/${l.code}`;
    const search = `${l.code} ${l.label || ''} ${l.dest_url}`.toLowerCase();
    return `<tr data-q="${esc(search)}"${l.disabled ? ' style="opacity:.55"' : ''}>
<td><a href="/app/links/${l.id}" class="mono" style="text-decoration:none"><b>${esc(short.replace(/^https?:\/\//, ''))}</b></a>${l.label ? `<div class="small muted">${esc(l.label)}</div>` : ''}<div style="margin-top:6px"><button class="btn ghost small" data-copy="${esc(short)}">Copy</button></div></td>
<td><span class="badge">${esc(KIND_LABEL[l.kind] || l.kind)}</span> <span class="small muted">${esc(l.market)}</span><div class="trunc small muted" title="${esc(l.dest_url)}">${esc(l.dest_url)}</div>${attributionBadge(l.dest_url)}${l.disabled ? ' <span class="badge bad">Off</span>' : ''}</td>
<td><b>${fmt(l.month_clicks)}</b><div class="small muted">${fmt(totals.get(l.id) || 0)} total</div></td>
<td style="text-align:right"><a class="btn ghost small" href="/app/links/${l.id}">Stats and edit</a></td></tr>`;
  }).join('');

  const body = `${flash(url)}${freshCard}
<div class="ph"><div><h1>Links</h1><p class="muted">${fmt(links.length)} links · ${fmt(clicks)} clicks this month</p></div>${links.length ? '<a class="btn ghost" href="/app/links.csv">Export CSV</a>' : ''}</div>
<div class="card" id="new"><h2>Create a link</h2>
<form method="post" action="/app/links">
<label for="url">Amazon link</label><input id="url" name="url" required placeholder="https://www.amazon.com/dp/B0XXXXXXXX?maas=...&amp;ref_=aa_maas">
<p class="small muted" style="margin-top:6px">Product, Brand Store, search or cart link from any Amazon marketplace. Paste the full click-through URL from Amazon Attribution so sales count toward your Brand Referral Bonus.</p>
<div class="row"><div><label for="label">Name (only you see it)</label><input id="label" name="label" maxlength="80" placeholder="TikTok ads, summer sale"></div>
<div><label for="code">Custom ending (optional)</label><input id="code" name="code" maxlength="40" placeholder="summer" pattern="[A-Za-z0-9_-]{2,40}"></div></div>
<label style="font-weight:400;display:flex;align-items:center"><input type="checkbox" name="cart" value="1"> Open as add to cart (product links only)</label>
<p style="margin:16px 0 0"><button class="btn">Create link</button></p></form></div>
<div class="card"><div class="row" style="align-items:center;margin-bottom:8px"><h2 style="margin:0">Your links</h2>${links.length > 5 ? '<div style="flex:0 1 280px"><input id="filter" placeholder="Search links"></div>' : ''}</div>
${links.length ? `<div class="scroll"><table id="links"><tr><th>Short link</th><th>Goes to</th><th>Clicks this month</th><th></th></tr>${rows}</table></div>` : '<p class="muted">No links yet. Create your first one above.</p>'}</div>
<script>(function(){var f=document.getElementById('filter');if(!f)return;f.addEventListener('input',function(){var v=f.value.toLowerCase();document.querySelectorAll('#links tr[data-q]').forEach(function(r){r.style.display=r.getAttribute('data-q').indexOf(v)>=0?'':'none'})})})();</script>`;
  return page(env, account, 'links', 'Links', body);
}

async function createLink(request, env, account) {
  const f = await form(request);
  let parsed;
  try {
    parsed = await parseDestination(f.url, f.cart === '1');
  } catch (e) {
    await logEvent(env, account.id, 'link_error', `${e.message} | pasted: ${String(f.url || '').trim().slice(0, 200)}`, request);
    return back('/app/links', { err: e.message });
  }
  const label = String(f.label || '').trim().slice(0, 80) || null;
  let code = String(f.code || '').trim();
  if (code && !validCode(code)) return back('/app/links', { err: 'The custom ending can use letters, numbers, dashes and underscores (2 to 40).' });
  if (code) {
    const exists = await env.DB.prepare('SELECT id FROM links WHERE account_id = ? AND code = ?').bind(account.id, code).first();
    if (exists) return back('/app/links', { err: `You already have a link ending with "${code}".` });
  }
  for (let i = 0; i < 5; i++) {
    const c = code || randomString(6);
    try {
      const r = await env.DB.prepare('INSERT INTO links (account_id, code, dest_url, kind, market, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id')
        .bind(account.id, c, parsed.url, parsed.kind, parsed.market, label, now()).first();
      await logEvent(env, account.id, 'link_created', `/${c} ${parsed.kind} ${parsed.market}${parsed.hasAttribution ? ' with Attribution tag' : ' without Attribution tag'}`, request);
      const msg = parsed.hasAttribution ? 'Link created.' : 'Link created. Note: it has no Amazon Attribution tag, so sales will not count toward the Brand Referral Bonus.';
      return back('/app/links', { ok: msg, new: r.id });
    } catch (e) {
      if (code) return back('/app/links', { err: 'This ending is taken.' });
    }
  }
  return back('/app/links', { err: 'Could not create the link, please try again.' });
}

async function linkPage(env, request, url, account, linkId) {
  const link = await env.DB.prepare('SELECT * FROM links WHERE id = ? AND account_id = ?').bind(linkId, account.id).first();
  if (!link) return html(page(env, account, 'links', 'Not found', '<div class="card"><h1>Link not found</h1><p><a href="/app/links">Back to links</a></p></div>'), 404);
  const since = now() - 30 * 86400000;
  const q = (col) => env.DB.prepare(`SELECT ${col} AS k, COUNT(*) AS n FROM clicks WHERE link_id = ? AND ts >= ? GROUP BY ${col} ORDER BY n DESC LIMIT 12`).bind(link.id, since).all();
  const [daily, byOs, byApp, byCountry, byRef, total] = await Promise.all([
    env.DB.prepare('SELECT CAST((ts / 86400000) AS INTEGER) AS d, COUNT(*) AS n FROM clicks WHERE link_id = ? AND ts >= ? GROUP BY d').bind(link.id, since).all(),
    q('os'), q('app'), q('country'), q('referrer'),
    env.DB.prepare('SELECT COALESCE(SUM(clicks), 0) AS n FROM link_usage WHERE link_id = ?').bind(link.id).first(),
  ]);
  const chart = dayChart(daily.results);
  const short = `${origin(env, request)}/${account.slug}/${link.code}`;
  const app = buildAppLinks(link.dest_url);

  const body = `${flash(url)}<p><a href="/app/links" class="small">&larr; All links</a></p>
<div class="card"><div class="row" style="align-items:flex-start">
<div style="flex:3 1 320px"><span class="badge">${esc(KIND_LABEL[link.kind] || link.kind)}</span> <span class="small muted">${esc(link.market)}</span> ${attributionBadge(link.dest_url)}${link.disabled ? ' <span class="badge bad">Off</span>' : ''}
<h1 class="mono" style="font-size:20px;margin:12px 0 4px">${esc(short.replace(/^https?:\/\//, ''))}</h1>${link.label ? `<p class="muted">${esc(link.label)}</p>` : ''}
<p style="margin-top:12px"><button class="btn" data-copy="${esc(short)}">Copy link</button> <a class="btn ghost" href="${esc(short)}" target="_blank" rel="noopener">Open</a></p>
<div class="row" style="margin-top:18px"><div class="stat"><span class="k">Clicks, last 30 days</span><b>${fmt(chart.total)}</b></div><div class="stat"><span class="k">All time</span><b>${fmt(total ? total.n : 0)}</b></div><div class="stat"><span class="k">Created</span><b style="font-size:18px">${fmtDate(link.created_at)}</b></div></div></div>
<div style="flex:0 0 auto;text-align:center"><div class="qr">${qrSvg(short).replace('<svg ', '<svg width="150" height="150" ')}</div><p class="small" style="margin-top:8px"><a href="/app/links/${link.id}/qr.svg" download="${esc(account.slug + '-' + link.code)}.svg">Download QR code</a></p></div>
</div></div>
<div class="card"><h2>Clicks per day</h2>${chart.svg}</div>
<div class="grid">${breakdown(byApp, 'By app', APP_NAMES)}${breakdown(byOs, 'By device', OS_NAMES)}${breakdown(byCountry, 'By country')}${breakdown(byRef, 'By referring site')}</div>
<div class="card" style="margin-top:18px"><h2>Edit</h2><form method="post" action="/app/links/${link.id}/update">
<label for="url">Amazon link</label><input id="url" name="url" required value="${esc(link.dest_url)}">
<p class="small muted" style="margin-top:6px">Change where the link goes. The short link stays the same everywhere you shared it.</p>
<label for="label">Name</label><input id="label" name="label" maxlength="80" value="${esc(link.label || '')}">
<p style="margin:16px 0 0"><button class="btn">Save changes</button></p></form>
<details style="margin-top:18px"><summary class="small muted">What opens on each device</summary>
<p class="small">iPhone: <span class="mono">${esc(app.ios)}</span></p><p class="small">Android: <span class="mono">${esc(app.android)}</span></p><p class="small">Computer and fallback: <span class="mono">${esc(app.web)}</span></p></details></div>
<div class="card row" style="align-items:center">
<form method="post" action="/app/links/${link.id}/toggle" style="flex:0 0 auto"><button class="btn ghost">${link.disabled ? 'Turn link on' : 'Turn link off'}</button></form>
<form method="post" action="/app/links/${link.id}/delete" style="flex:0 0 auto" data-confirm="Delete this link and its stats? People who click it will see Link not found."><button class="btn danger">Delete link</button></form></div>`;
  return html(page(env, account, 'links', 'Link stats', body));
}

async function updateLink(request, env, account, linkId) {
  const f = await form(request);
  const link = await env.DB.prepare('SELECT * FROM links WHERE id = ? AND account_id = ?').bind(linkId, account.id).first();
  if (!link) return back('/app/links', { err: 'Link not found.' });
  let parsed;
  try { parsed = await parseDestination(f.url, false); } catch (e) {
    await logEvent(env, account.id, 'link_error', `editing /${link.code}: ${e.message} | pasted: ${String(f.url || '').trim().slice(0, 200)}`, request);
    return back(`/app/links/${linkId}`, { err: e.message });
  }
  await env.DB.prepare('UPDATE links SET dest_url = ?, kind = ?, market = ?, label = ? WHERE id = ?')
    .bind(parsed.url, parsed.kind, parsed.market, String(f.label || '').trim().slice(0, 80) || null, link.id).run();
  await logEvent(env, account.id, 'link_updated', `/${link.code}`, request);
  return back(`/app/links/${linkId}`, { ok: 'Saved. The short link now goes to the new destination.' });
}

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s;
}

async function exportCsv(env, request, account) {
  const base = origin(env, request);
  const month = monthKey();
  const res = await env.DB.prepare(`SELECT l.*, COALESCE(u.clicks, 0) AS month_clicks,
      (SELECT COALESCE(SUM(clicks), 0) FROM link_usage t WHERE t.link_id = l.id) AS total_clicks
    FROM links l LEFT JOIN link_usage u ON u.link_id = l.id AND u.month = ? WHERE l.account_id = ? ORDER BY l.id`).bind(month, account.id).all();
  const head = ['short_link', 'name', 'destination', 'type', 'marketplace', 'attribution_tag', 'status', 'clicks_this_month', 'clicks_total', 'created'];
  const lines = [head.join(',')];
  for (const l of res.results || []) {
    lines.push([`${base}/${account.slug}/${l.code}`, l.label || '', l.dest_url, KIND_LABEL[l.kind] || l.kind, l.market,
      hasTag(l.dest_url) ? 'yes' : 'no', l.disabled ? 'off' : 'on', l.month_clicks, l.total_clicks, fmtDate(l.created_at)].map(csvCell).join(','));
  }
  return new Response(lines.join('\r\n') + '\r\n', {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${account.slug}-links-${fmtDate(now())}.csv"`, 'Cache-Control': 'no-store' },
  });
}

async function billingPage(env, request, url, account) {
  const clicks = await monthClicks(env, account.id);
  const isPro = account.plan === 'pro';
  const can = billingConfigured(env);
  const support = env.SUPPORT_EMAIL ? `<a href="mailto:${esc(env.SUPPORT_EMAIL)}">${esc(env.SUPPORT_EMAIL)}</a>` : 'support';
  const upgradeNote = url.searchParams.get('upgrade') && !isPro && can
    ? `<div class="note"><b>You chose Pro.</b> Click Upgrade to Pro below to finish on the secure payment page.</div>` : '';
  const li = (t) => `<li>${ICONS.check}${t}</li>`;
  const current = '<span class="badge ok" style="align-self:flex-start;margin-bottom:10px">Current plan</span>';
  const pct = Math.min(100, Math.round((clicks / PLANS.free.clickLimit) * 100));

  const freeUsage = isPro ? '' : `<div style="margin-bottom:18px"><div class="small muted">Clicks this month: <b style="color:var(--ink)">${fmt(clicks)}</b> of ${fmt(PLANS.free.clickLimit)}</div><div class="bar" style="margin-top:6px"><i style="width:${pct}%"></i></div>
<div class="small ${clicks >= PLANS.free.clickLimit ? 'warn' : 'muted'}" style="margin-top:6px">${clicks >= PLANS.free.clickLimit ? overLimitText(account) : 'Resets on the 1st of each month.'}</div></div>`;
  const freeBottom = isPro ? '' : (can
    ? `<form method="post" action="/app/billing/checkout"><button class="btn lg block" data-cta="checkout_pro" data-cta-loc="billing_free_column">Upgrade to Pro, $${PLANS.pro.price}/month</button></form>`
    : `<p class="muted small">Online payment opens soon. To get Pro now, write to ${support}.</p>`);

  const proUsage = isPro ? `<div style="margin-bottom:18px" class="small muted">Clicks this month: <b style="color:var(--ink)">${fmt(clicks)}</b>, unlimited</div>` : '';
  const proBottom = isPro
    ? (account.stripe_customer_id
      ? `<form method="post" action="/app/billing/portal"><button class="btn ghost lg block">Manage billing</button></form><p class="small muted center" style="margin:8px 0 0">Update your card, download invoices or cancel.</p>`
      : '<p class="small muted">Pro was given to your account by our team.</p>')
    : (can ? `<form method="post" action="/app/billing/checkout"><button class="btn lg block" data-cta="checkout_pro" data-cta-loc="billing_pro_column">Upgrade to Pro</button></form><p class="small muted center" style="margin:8px 0 0">Secure payment by Stripe. Cancel any time.</p>` : '');

  const body = `${flash(url)}${upgradeNote}
<div class="ph"><div><h1>Plan and billing</h1><p class="muted">Your plan, usage and payments.</p></div></div>
${account.sub_status && !['active', 'canceled'].includes(account.sub_status) ? `<div class="note">Subscription status: <b>${esc(account.sub_status)}</b>. Please check your card in Manage billing.</div>` : ''}
<div class="plans" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr));justify-content:stretch">
<div class="plan" style="${isPro ? '' : 'border:2px solid var(--good)'}">${isPro ? '' : current}<h3>Free</h3><div class="price">$0<span> forever</span></div>
<ul>${li('Unlimited links')}${li(`${fmt(PLANS.free.clickLimit)} clicks per month`)}${li('Opens the Amazon app on iPhone and Android')}${li('Amazon Attribution tags kept')}${li('Click stats')}</ul>
${freeUsage}${freeBottom}</div>
<div class="plan featured">${isPro ? current : '<span class="pop">Recommended</span>'}<h3>Pro</h3><div class="price">$${PLANS.pro.price}<span> / month</span></div>
<ul>${li('Everything in Free')}${li('<b>Unlimited clicks</b>')}${li('Priority email support')}${li('Cancel any time')}</ul>
${proUsage}${proBottom}</div></div>
<p class="small muted" style="margin-top:18px">On Free, links pause at ${fmt(PLANS.free.pauseAt)} clicks in a month and come back on the 1st of the next month. Questions about billing? Write to ${support}.</p>`;
  return page(env, account, 'billing', 'Plan and billing', body);
}

function settingsPage(env, request, url, account) {
  const host = origin(env, request).replace(/^https?:\/\//, '');
  const support = env.SUPPORT_EMAIL ? `<a href="mailto:${esc(env.SUPPORT_EMAIL)}">${esc(env.SUPPORT_EMAIL)}</a>` : 'support';
  const activeSub = account.stripe_subscription_id && ACTIVE_STATUSES.has(account.sub_status || '');
  const body = `${flash(url)}
<div class="ph"><div><h1>Settings</h1><p class="muted">Your workspace and login.</p></div></div>
<div class="card"><h2>Workspace</h2><form method="post" action="/app/settings/profile">
<label for="name">Brand name</label><input id="name" name="name" required maxlength="60" value="${esc(account.name)}">
<label for="email">Email</label><input id="email" name="email" type="email" required value="${esc(account.email)}">
<p class="small muted" style="margin-top:6px">We send usage and billing emails here. You also log in with it.</p>
<label>Link name</label><input value="${esc(account.slug)}" disabled>
<p class="small muted" style="margin-top:6px">Your links look like ${esc(host)}/<b>${esc(account.slug)}</b>/summer. The link name cannot be changed, because it is part of every link you already shared. To change it, write to ${support}.</p>
<p style="margin:16px 0 0"><button class="btn">Save</button></p></form></div>
<div class="card"><h2>Password</h2><form method="post" action="/app/settings/password">
<div class="row"><div><label for="cur">Current password</label><input id="cur" name="current" type="password" required autocomplete="current-password"></div>
<div><label for="np">New password</label><input id="np" name="password" type="password" required minlength="8" autocomplete="new-password"></div></div>
<p style="margin:16px 0 0"><button class="btn">Change password</button></p></form></div>
<div class="card"><h2 class="bad">Delete account</h2><p class="muted">This deletes your workspace, all links and all stats. Your links stop working right away. This cannot be undone.</p>
${activeSub ? '<p class="warn">You have an active Pro subscription. Cancel it in <a href="/app/billing">Plan and billing</a> first.</p>' : `<form method="post" action="/app/settings/delete" data-confirm="Delete your account, all links and all stats? This cannot be undone.">
<div class="row"><div><label for="dp">Type your password to confirm</label><input id="dp" name="password" type="password" required autocomplete="current-password"></div><div style="flex:0 0 auto"><button class="btn danger">Delete my account</button></div></div></form>`}</div>`;
  return page(env, account, 'settings', 'Settings', body);
}

async function updateProfile(request, env, account) {
  const f = await form(request);
  const name = String(f.name || '').trim().slice(0, 60);
  const email = String(f.email || '').trim().toLowerCase();
  if (!name) return back('/app/settings', { err: 'Enter your brand name.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return back('/app/settings', { err: 'Enter a valid email.' });
  if (email !== account.email) {
    const taken = await env.DB.prepare('SELECT id FROM accounts WHERE email = ? AND id != ?').bind(email, account.id).first();
    if (taken) return back('/app/settings', { err: 'This email is used by another account.' });
  }
  await env.DB.prepare('UPDATE accounts SET name = ?, email = ? WHERE id = ?').bind(name, email, account.id).run();
  await logEvent(env, account.id, 'profile_updated', email !== account.email ? 'changed email' : '', request);
  return back('/app/settings', { ok: 'Saved.' });
}

async function changePassword(request, env, account) {
  const f = await form(request);
  if (!(await checkPassword(String(f.current || ''), account.pass_hash))) return back('/app/settings', { err: 'Your current password is not right.' });
  const password = String(f.password || '');
  if (password.length < 8) return back('/app/settings', { err: 'Use a new password with at least 8 characters.' });
  const passHash = await hashPassword(password);
  await env.DB.prepare('UPDATE accounts SET pass_hash = ? WHERE id = ?').bind(passHash, account.id).run();
  await logEvent(env, account.id, 'password_changed', '', request);
  return redirect('/app/settings?ok=' + encodeURIComponent('Password changed.'), { 'Set-Cookie': await makeSession(env, { ...account, pass_hash: passHash }) });
}

async function deleteAccount(request, env, account) {
  const f = await form(request);
  if (!(await checkPassword(String(f.password || ''), account.pass_hash))) return back('/app/settings', { err: 'Wrong password. The account was not deleted.' });
  if (account.stripe_subscription_id && ACTIVE_STATUSES.has(account.sub_status || '')) return back('/app/settings', { err: 'Cancel your Pro subscription first.' });
  const id = account.id;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM clicks WHERE account_id = ?').bind(id),
    env.DB.prepare('DELETE FROM link_usage WHERE link_id IN (SELECT id FROM links WHERE account_id = ?)').bind(id),
    env.DB.prepare('DELETE FROM links WHERE account_id = ?').bind(id),
    env.DB.prepare('DELETE FROM usage WHERE account_id = ?').bind(id),
    env.DB.prepare('DELETE FROM notices WHERE account_id = ?').bind(id),
    env.DB.prepare('DELETE FROM resets WHERE account_id = ?').bind(id),
    env.DB.prepare('DELETE FROM events WHERE account_id = ?').bind(id),
    env.DB.prepare('DELETE FROM emails WHERE account_id = ?').bind(id),
    env.DB.prepare('DELETE FROM accounts WHERE id = ?').bind(id),
  ]);
  if (env.OWNER_EMAIL) await sendEmail(env, env.OWNER_EMAIL, `Account deleted: ${account.slug}`, `<p>${esc(account.slug)} (${esc(account.email)}) deleted their account.</p>`);
  return redirect('/?deleted=1', { 'Set-Cookie': cookie('gt_s', '', 0) });
}

function helpPage(env, request, account) {
  const host = origin(env, request).replace(/^https?:\/\//, '');
  const support = env.SUPPORT_EMAIL ? `<a href="mailto:${esc(env.SUPPORT_EMAIL)}">${esc(env.SUPPORT_EMAIL)}</a>` : 'our support email';
  const body = `<div class="ph"><div><h1>Help and setup guide</h1><p class="muted">Everything you need to earn the Brand Referral Bonus on social traffic.</p></div></div>
<div class="card" id="attribution"><h2>1. Get your Amazon Attribution link</h2><div class="prose" style="margin:0;max-width:none">
<p>You need Amazon Brand Registry and an Amazon Ads account. In Amazon Attribution, create a tag for the channel you want to measure (for example Instagram ads, or one creator), choose the product or Brand Store page, and copy the click-through URL Amazon gives you.</p>
<p>The link should contain parameters like <span class="mono">maas=</span>, <span class="mono">aa_campaignid=</span> and <span class="mono">ref_=aa_maas</span>. When a link has them, your link list shows <span class="badge ok">Attribution ✓</span>.</p>
<p><b>Tip:</b> make a separate tag for every channel and every creator so you see who sends buyers.</p></div></div>
<div class="card"><h2>2. Create your deep link</h2><div class="prose" style="margin:0;max-width:none">
<p>Open <a href="/app/links#new">Links</a>, paste the Amazon link, give it a name and, if you like, a custom ending. Your link will look like <span class="mono">${esc(host)}/${esc(account.slug)}/summer</span>.</p>
<p>Tick <b>Open as add to cart</b> to send shoppers to the cart with your product already in it (product links only).</p></div></div>
<div class="card"><h2>3. Test it on your phone</h2><div class="prose" style="margin:0;max-width:none"><ul>
<li><b>iPhone:</b> send the link to yourself in Instagram DM and tap it. iPhone asks "Open in Amazon?", then the Amazon app opens on your page.</li>
<li><b>Android:</b> tap the link inside TikTok or Instagram. The Amazon app opens.</li>
<li><b>No Amazon app:</b> the same page opens in the browser, with the same tags.</li>
<li>Scan the QR code on a link's page with your phone camera for a quick test.</li></ul></div></div>
<div class="card"><h2>4. Share it and check results</h2><div class="prose" style="margin:0;max-width:none">
<p>Use the link in ads, bio links, stories, creator posts, emails and QR codes on packaging. Clicks show here right away. Sales and bonus show in your Amazon Attribution and Brand Referral Bonus reports, usually after one or two days.</p></div></div>
<div class="card"><h2>Common questions</h2><div class="faq" style="max-width:none">
<details><summary>My link says "No Attribution tag"</summary><p>The link works, but Amazon cannot credit the sale to you. Open the link, click Edit, and paste the click-through URL from Amazon Attribution instead.</p></details>
<details><summary>Can I change where a link goes?</summary><p>Yes. Open the link, change the Amazon link in Edit and save. Everyone who clicks from now on goes to the new page.</p></details>
<details><summary>Why do my clicks here differ from Amazon's numbers?</summary><p>We do not count bots and link previews, and Amazon counts in its own way and time zone. Small differences are normal.</p></details>
<details><summary>What happens over ${fmt(PLANS.free.clickLimit)} clicks on Free?</summary><p>Your links keep working, and we email you about Pro. At ${fmt(PLANS.free.pauseAt)} clicks in a month we pause your links, and we email you before that. They work again right after you upgrade, or on the 1st of the next month.</p></details>
</div></div>
<div class="card"><h2>Need help?</h2><p class="muted">Write to ${support}. We usually answer within one business day.</p></div>`;
  return page(env, account, 'help', 'Help', body);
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
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_PRICE_PRO) return back('/app/billing', { err: 'Payments are not set up yet.' });
  if (account.plan === 'pro' && account.stripe_subscription_id) return back('/app/billing', { ok: 'You are already on Pro.' });
  const base = origin(env, request);
  try {
    const s = await stripe(env, 'checkout/sessions', {
      mode: 'subscription',
      'line_items[0][price]': env.STRIPE_PRICE_PRO,
      'line_items[0][quantity]': 1,
      success_url: `${base}/app/billing?ev=purchase&ok=${encodeURIComponent('Thank you! You are on Pro now.')}`,
      cancel_url: `${base}/app/billing`,
      client_reference_id: account.id,
      customer: account.stripe_customer_id || undefined,
      customer_email: account.stripe_customer_id ? undefined : account.email,
      allow_promotion_codes: 'true',
      'subscription_data[metadata][account_id]': account.id,
      'metadata[account_id]': account.id,
    });
    await logEvent(env, account.id, 'checkout_started', '', request);
    return redirect(s.url);
  } catch (e) {
    await logEvent(env, account.id, 'checkout_error', e.message, request);
    return back('/app/billing', { err: 'Payment page could not open: ' + e.message });
  }
}

async function portal(request, env, account) {
  if (!account.stripe_customer_id) return back('/app/billing', { err: 'No billing account yet.' });
  try {
    const s = await stripe(env, 'billing_portal/sessions', { customer: account.stripe_customer_id, return_url: `${origin(env, request)}/app/billing`, configuration: env.STRIPE_PORTAL_CONFIG || undefined });
    await logEvent(env, account.id, 'portal_opened', '', request);
    return redirect(s.url);
  } catch (e) {
    return back('/app/billing', { err: 'Billing page could not open: ' + e.message });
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
      await logEvent(env, id, 'subscription', 'paid: Pro started');
      // No email to the client: on Pro they hear from us only if a payment fails.
      if (a && env.OWNER_EMAIL) {
        await sendEmail(env, env.OWNER_EMAIL, `New Pro client: ${a.slug}`, `<p>${esc(a.slug)} (${esc(a.email)}) started paying.</p>`);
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
      if ((a.sub_status || '') !== (deleted ? 'canceled' : obj.status)) await logEvent(env, a.id, 'subscription', deleted ? 'canceled' : String(obj.status || ''));
      if (obj.status === 'past_due' && !deleted && a.sub_status !== 'past_due') {
        await sendClientEmail(env, a, 'payment problem email', paymentProblemEmail(env, base, a.name));
      }
      if (a.plan === 'pro' && !active) {
        await noPauseThisMonth(env, a.id); // this month's clicks were made on Pro
        await takeUpgradeDay(env, a.id); // no other email about Pro on the same day
        await sendClientEmail(env, a, 'Pro ended email', proEndedEmail(env, base, a.name));
      }
    }
  }
  return new Response('ok');
}

// ---------------------------------------------------------------------------
// Owner page (admin dashboard, protected by OWNER_PASSWORD)
// ---------------------------------------------------------------------------

function ago(ms) {
  if (!ms) return '<span class="muted">never</span>';
  const s = Math.max(0, Math.round((now() - Number(ms)) / 1000));
  let t;
  if (s < 3600) t = `${Math.max(1, Math.round(s / 60))} min ago`;
  else if (s < 86400) t = `${Math.round(s / 3600)} h ago`;
  else t = `${Math.round(s / 86400)} d ago`;
  return `<span title="${new Date(Number(ms)).toISOString().replace('T', ' ').slice(0, 16)} UTC">${t}</span>`;
}

function fmtTime(ms) {
  return new Date(Number(ms)).toISOString().replace('T', ' ').slice(0, 16);
}

function ownerLogin(env, url) {
  const body = `<div class="card"><h1>Owner</h1>${flash(url)}
${env.OWNER_PASSWORD ? '' : '<p class="bad">Set the OWNER_PASSWORD secret first.</p>'}
<form method="post" action="/owner/login"><label>Password</label><input name="password" type="password" required><p style="margin-top:16px"><button class="btn block">Log in</button></p></form></div>`;
  return layout(env, 'Owner', body);
}

const OWNER_NAV = '<a class="login" href="/owner">Owner</a>';
const ACTIVITY_SINCE = '2026-12-02';
// Customers from before this moment did things that were not recorded (tracking went live during 2 December).
const FULLY_TRACKED_FROM = Date.UTC(2026, 11, 3);

// Per account: how often and when they looked at the plan page and pressed Upgrade to Pro.
const UPGRADE_COLUMNS = `
        (SELECT COUNT(*) FROM events e WHERE e.account_id = a.id AND e.type = 'view' AND e.detail = 'Plan and billing') AS plan_views,
        (SELECT COUNT(*) FROM events e WHERE e.account_id = a.id AND e.type = 'checkout_started') AS checkouts,
        (SELECT COUNT(*) FROM events e WHERE e.account_id = a.id AND e.type = 'checkout_error') AS checkout_errors,
        (SELECT MAX(ts) FROM events e WHERE e.account_id = a.id AND e.type IN ('checkout_started', 'checkout_error')) AS last_try,
        (SELECT COUNT(*) FROM events e WHERE e.account_id = a.id AND e.type = 'subscription' AND e.detail LIKE 'paid%') AS paid_events,
        (SELECT COUNT(*) FROM events e WHERE e.account_id = a.id AND e.type = 'signup' AND e.detail LIKE 'chose Pro%') AS chose_pro`;
const EMAIL_EVENTS_SQL = `SELECT account_id, ts, type, detail FROM events WHERE type IN ('email', 'signup', 'forgot')`;

// Set by the unsubscribe link in the emails that suggest Pro.
const isUnsubscribed = (notices, id) => (notices || []).some((n) => n.kind === 'no_followups' && n.account_id === id);
const isLimitPaused = (a) => Boolean(a.plan === 'free' && a.free_paused);
const ownerStatus = (a) => (a.status !== 'active' ? '<span class="bad">Paused</span>'
  : isLimitPaused(a) ? `<span class="bad">Paused at ${fmt(PLANS.free.pauseAt)} clicks</span>` : '<span class="ok">Active</span>');
const unpauseButton = (a) => (isLimitPaused(a) ? `<form class="inline" method="post" action="/owner/accounts/${a.id}"><input type="hidden" name="action" value="unpause"><button class="btn small">Turn links back on</button></form>\n` : '');
const UNSUBSCRIBED = '<span class="badge warn">Unsubscribed</span>';

const isPayingAccount = (a) => Boolean(a.plan === 'pro' && a.stripe_subscription_id && ACTIVE_STATUSES.has(a.sub_status || ''));

const emailResult = (m) => (m.ok === null ? '<span class="muted">result not recorded</span>' : m.ok ? '<span class="ok">Sent</span>' : '<span class="bad">Failed</span>');
const EMAILS_SQL = 'SELECT account_id, ts, name, ok, delivered_at, opened_at, clicked_at, bounced_at, spam_at FROM emails';
const NOT_TRACKED = '<span class="muted">not tracked then</span>';
const yesAt = (ts) => `<span class="ok">Yes</span> <span class="muted">${fmtTime(ts)}</span>`;
const notYet = '<span class="muted">not yet</span>';

// The cells Sent, Delivered, Opened and Clicked. Emails from before tracking never look like "not opened".
function emailCells(env, m) {
  const td = (x) => `<td class="small">${x}</td>`;
  const sent = td(`${emailResult(m)}<div class="muted">${emailWhen(m)}</div>`);
  if (m.ok === false) return sent + td('') + td('') + td('');
  if (!m.tracked) return sent + td(NOT_TRACKED).repeat(3);
  const delivered = m.bounced_at ? `<span class="bad">Bounced</span> <span class="muted">${fmtTime(m.bounced_at)}</span>`
    : m.delivered_at ? yesAt(m.delivered_at)
    : m.opened_at ? '<span class="ok">Yes</span>'
    : env.RESEND_WEBHOOK_SECRET ? '<span class="muted">no report yet</span>' : '<span class="muted">not connected</span>';
  return sent + td(delivered + (m.spam_at ? '<div class="bad">Marked as spam</div>' : ''))
    + td(m.opened_at ? yesAt(m.opened_at) : notYet) + td(m.clicked_at ? yesAt(m.clicked_at) : notYet);
}

const emailWhen = (m) => (m.ts ? fmtTime(m.ts) : `<span class="muted">${m.month ? `${esc(m.month)}, day not recorded` : 'not recorded'}</span>`);

// "Pressed Upgrade 2x, last 3 h ago" and similar, under the upgrade label.
function upgradeDetails(a) {
  const tries = a.checkouts + a.checkout_errors;
  return [
    tries ? `pressed Upgrade ${fmt(tries)}x, last ${ago(a.last_try)}` : '',
    a.checkouts && a.checkout_errors ? `<span class="bad">payment page failed ${fmt(a.checkout_errors)}x</span>` : '',
    a.plan_views ? `plan page opened ${fmt(a.plan_views)}x` : '',
    a.created_at < FULLY_TRACKED_FROM ? `before ${ACTIVITY_SINCE}: not recorded` : '',
  ].filter(Boolean).map((t) => `<div class="small muted">${t}</div>`).join('');
}

// Where a customer is in the journey from signup to paying.
function customerStage(a) {
  if (isPayingAccount(a)) return { n: 5, label: 'Paying', cls: 'ok' };
  if (a.all_clicks > 0) return { n: 4, label: 'Getting clicks', cls: 'ok' };
  if (a.tagged > 0) return { n: 3, label: 'Link ready, no clicks yet', cls: '' };
  if (a.link_count > 0) return { n: 2, label: 'Link without Attribution tag', cls: 'warn' };
  if (a.link_errors > 0) return { n: 1, label: 'Tried a link, got an error', cls: 'bad' };
  return { n: 1, label: 'No link yet', cls: 'warn' };
}

function eventRow(e) {
  const what = e.type === 'view' ? `Opened ${esc(e.detail || 'a page')}` : esc(EVENT_NAMES[e.type] || e.type);
  const detail = e.type === 'view' ? '' : esc(e.detail || '');
  return `<tr><td class="small">${fmtTime(e.ts)}</td><td class="${e.type === 'link_error' || e.type === 'checkout_error' || e.type === 'login_failed' || / NOT sent$/.test(e.detail || '') ? 'bad' : ''}">${what}</td><td class="small mono" style="word-break:break-word">${detail}</td><td class="small">${esc(OS_NAMES[e.device] || e.device || '')}</td><td class="small">${esc(e.country || '')}</td></tr>`;
}

async function ownerPage(env, request, url) {
  if (!(await isOwner(env, request))) return ownerLogin(env, url);
  const month = monthKey();
  const since30 = now() - 30 * 86400000;
  const since7 = now() - 7 * 86400000;
  const [res, totalsRes, daily, destRes, emailRes, noticeRes, sentRes] = await Promise.all([
    env.DB.prepare(`SELECT a.id, a.slug, a.name, a.email, a.plan, a.status, a.sub_status, a.stripe_customer_id, a.stripe_subscription_id, a.created_at,
        ${FREE_PAUSED_SQL} AS free_paused,
        COALESCE(u.clicks, 0) AS month_clicks,
        (SELECT COUNT(*) FROM links l WHERE l.account_id = a.id) AS link_count,
        (SELECT COUNT(*) FROM links l WHERE l.account_id = a.id AND l.disabled = 0) AS active_links,
        (SELECT MAX(created_at) FROM links l WHERE l.account_id = a.id) AS last_link,
        (SELECT COUNT(*) FROM clicks c WHERE c.account_id = a.id) AS all_clicks,
        (SELECT COUNT(*) FROM clicks c WHERE c.account_id = a.id AND c.ts >= ?) AS clicks_30,
        (SELECT MAX(ts) FROM clicks c WHERE c.account_id = a.id) AS last_click,
        (SELECT MAX(ts) FROM events e WHERE e.account_id = a.id) AS last_seen,
        (SELECT COUNT(*) FROM events e WHERE e.account_id = a.id AND e.type = 'login') AS logins,
        (SELECT COUNT(*) FROM events e WHERE e.account_id = a.id AND e.type = 'link_error') AS link_errors,${UPGRADE_COLUMNS}
      FROM accounts a LEFT JOIN usage u ON u.account_id = a.id AND u.month = ? ORDER BY a.id DESC LIMIT 2000`).bind(month, since30, month).all(),
    env.DB.prepare('SELECT (SELECT COUNT(*) FROM links) AS links, (SELECT COUNT(*) FROM clicks) AS clicks').first(),
    env.DB.prepare('SELECT CAST((ts / 86400000) AS INTEGER) AS d, COUNT(*) AS n FROM clicks WHERE ts >= ? GROUP BY d').bind(since30).all(),
    env.DB.prepare('SELECT account_id, dest_url FROM links LIMIT 50000').all(),
    env.DB.prepare(`${EMAIL_EVENTS_SQL} ORDER BY ts DESC LIMIT 50000`).all(),
    env.DB.prepare('SELECT account_id, month, kind FROM notices LIMIT 50000').all(),
    env.DB.prepare(`${EMAILS_SQL} ORDER BY ts DESC LIMIT 50000`).all(),
  ]);
  const emails = emailLog(emailRes.results || [], noticeRes.results || [], sentRes.results || []);
  const emailsBy = new Map();
  for (const m of emails) emailsBy.set(m.account_id, [...(emailsBy.get(m.account_id) || []), m]);
  const taggedBy = new Map();
  for (const l of destRes.results || []) if (hasTag(l.dest_url)) taggedBy.set(l.account_id, (taggedBy.get(l.account_id) || 0) + 1);
  const accounts = (res.results || []).map((a) => {
    const x = { ...a, tagged: taggedBy.get(a.id) || 0 };
    x.stage = customerStage(x);
    x.upgrade = upgradeState({ ...x, paying: isPayingAccount(x) });
    return x;
  });
  const totals = totalsRes || { links: 0, clicks: 0 };
  const paying = accounts.filter(isPayingAccount);
  const monthTotal = accounts.reduce((s, a) => s + a.month_clicks, 0);
  const overFree = accounts.filter((a) => a.plan === 'free' && a.month_clicks >= PLANS.free.clickLimit);
  const newWeek = accounts.filter((a) => a.created_at >= since7).length;
  const withLinks = accounts.filter((a) => a.link_count > 0).length;
  const withClicks = accounts.filter((a) => a.all_clicks > 0).length;
  const chart = dayChart(daily.results);
  const funnelSteps = [
    ['Signed up', accounts.length],
    ['Created a link', withLinks],
    ['Link with Attribution tag', accounts.filter((a) => a.tagged > 0).length],
    ['Got a click', withClicks],
    ['Paying', paying.length],
  ];
  const funnel = `<div class="card"><h2>Customer funnel</h2><table>${funnelSteps.map(([k, n]) => `<tr><td style="width:220px">${k}</td><td><div class="bar" style="height:8px"><i style="width:${accounts.length ? Math.round((n / accounts.length) * 100) : 0}%"></i></div></td><td style="text-align:right;width:110px"><b>${fmt(n)}</b> <span class="small muted">${accounts.length ? Math.round((n / accounts.length) * 100) : 0}%</span></td></tr>`).join('')}</table>
<p class="small muted" style="margin:8px 0 0">Shows where customers stop. Activity details (logins, pages opened, link errors) are recorded since ${ACTIVITY_SINCE}.</p></div>`;

  const linkMakers = accounts.filter((a) => a.link_count > 0);
  const upgradeSteps = [
    ['Looked at the plan page', (a) => a.upgrade.looked],
    ['Pressed Upgrade to Pro', (a) => a.upgrade.tried],
    ['Paid', (a) => a.upgrade.paid],
  ];
  const share = (list, test) => {
    const n = list.filter(test).length;
    return list.length ? `<b>${fmt(n)}</b> <span class="small muted">of ${fmt(list.length)}</span>` : '<span class="small muted">no data yet</span>';
  };
  const upgradeCard = `<div class="card"><h2>Upgrade attempts</h2><table><tr><th></th><th>Customers with links</th><th>All customers</th></tr>${upgradeSteps.map(([k, test]) => `<tr><td>${k}</td><td>${share(linkMakers, test)}</td><td>${share(accounts, test)}</td></tr>`).join('')}</table>
<p class="small muted" style="margin:8px 0 0">Pressing Upgrade to Pro opens the Stripe payment page. Recorded since ${ACTIVITY_SINCE}, earlier attempts are not shown.</p></div>`;

  const typeRows = EMAIL_TYPES.map((name) => {
    const list = emails.filter((m) => m.name === name);
    const last = list[0];
    const count = (ok) => list.filter((m) => m.ok === ok).length;
    return `<tr><td>${esc(name)}</td><td>${fmt(count(true))}</td><td class="${count(false) ? 'bad' : ''}">${fmt(count(false))}</td><td>${fmt(count(null))}</td><td>${share(list.filter((m) => m.tracked && m.ok), (m) => m.opened_at)}</td><td>${share(list.filter((m) => m.tracked && m.ok), (m) => m.clicked_at)}</td><td class="small">${last ? emailWhen(last) : '<span class="muted">none yet</span>'}</td></tr>`;
  }).join('');
  const emailCard = `<div class="card"><h2>Emails by type</h2><div class="scroll"><table><tr><th>Email</th><th>Sent</th><th>Failed</th><th>Result not recorded</th><th>Opened</th><th>Clicked</th><th>Last one (UTC)</th></tr>${typeRows}</table></div>
<p class="small muted" style="margin:8px 0 0">Sent means our email service accepted it. Opened and clicked count only emails sent since tracking started. Opens are approximate: some mail apps hide them, and some open every email by themselves.</p></div>`;
  const slugs = new Map(accounts.map((a) => [a.id, a.slug]));
  const latest = emails.filter((m) => slugs.has(m.account_id)).slice(0, 30);
  const latestCard = `<div class="card"><h2>Latest emails</h2>${latest.length ? `<div class="scroll" style="max-height:420px;overflow-y:auto"><table><tr><th>Customer</th><th>Email</th><th>Sent (UTC)</th><th>Delivered</th><th>Opened</th><th>Clicked</th></tr>${latest.map((m) => `<tr><td><a href="/owner/accounts/${m.account_id}">${esc(slugs.get(m.account_id))}</a></td><td>${esc(m.name)}</td>${emailCells(env, m)}</tr>`).join('')}</table></div>` : '<p class="muted">No emails yet.</p>'}</div>`;

  const warnings = [];
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) warnings.push('Emails are off: set RESEND_API_KEY and EMAIL_FROM.');
  if (!env.STRIPE_SECRET_KEY || !env.STRIPE_PRICE_PRO || !env.STRIPE_WEBHOOK_SECRET) warnings.push('Payments are off: set STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET and STRIPE_PRICE_PRO.');
  if (!env.PUBLIC_ORIGIN) warnings.push('Set PUBLIC_ORIGIN, for example https://go.gotracking.cc.');
  if (!env.OWNER_EMAIL) warnings.push('Set OWNER_EMAIL to get signup and limit emails.');

  const rows = accounts.map((a) => {
    const plan = PLANS[a.plan] || PLANS.free;
    const over = a.month_clicks >= plan.clickLimit;
    const lastActivity = Math.max(Number(a.last_seen || 0), Number(a.last_link || 0), Number(a.created_at || 0));
    const billing = a.stripe_customer_id ? (a.sub_status || '') : '';
    const mails = emailsBy.get(a.id) || [];
    const failed = mails.filter((m) => m.ok === false).length;
    return `<tr><td><a href="/owner/accounts/${a.id}" style="text-decoration:none"><b>${esc(a.slug)}</b></a><div class="small muted">${esc(a.name)}</div><div class="small muted">${esc(a.email)}</div>${isUnsubscribed(noticeRes.results, a.id) ? `<div>${UNSUBSCRIBED}</div>` : ''}</td>
<td><span class="${a.stage.cls}">${esc(a.stage.label)}</span>${a.link_errors ? `<div class="small bad">${fmt(a.link_errors)} link error${a.link_errors > 1 ? 's' : ''}</div>` : ''}</td>
<td><span class="badge">${esc(plan.name)}</span>${billing ? `<div class="small muted">${esc(billing)}</div>` : ''}</td>
<td><span class="${a.upgrade.cls}">${esc(a.upgrade.label)}</span>${upgradeDetails(a)}</td>
<td>${fmt(mails.length)}${mails.length ? `<div class="small muted">last: ${esc(mails[0].name)}</div><div class="small muted">${mails[0].ts ? ago(mails[0].ts) : emailWhen(mails[0])}</div>` : ''}${failed ? `<div class="small bad">${fmt(failed)} failed</div>` : ''}</td>
<td>${fmt(a.link_count)}${a.link_count !== a.active_links ? `<div class="small muted">${fmt(a.active_links)} on</div>` : ''}</td>
<td class="${over ? 'warn' : ''}">${fmt(a.month_clicks)}</td><td>${fmt(a.clicks_30)}</td><td>${fmt(a.all_clicks)}</td>
<td class="small">${ago(lastActivity)}<div class="muted">${fmt(a.logins)} login${a.logins === 1 ? '' : 's'}</div><div class="muted">last click: ${a.last_click ? ago(a.last_click) : 'none'}</div></td>
<td class="small">${fmtDate(a.created_at)}</td>
<td>${ownerStatus(a)}</td>
<td>${unpauseButton(a)}<form class="inline" method="post" action="/owner/accounts/${a.id}"><input type="hidden" name="action" value="${a.status === 'active' ? 'pause' : 'activate'}"><button class="btn ghost small">${a.status === 'active' ? 'Pause' : 'Activate'}</button></form>
<form class="inline" method="post" action="/owner/accounts/${a.id}"><input type="hidden" name="action" value="${a.plan === 'pro' ? 'free' : 'pro'}"><button class="btn ghost small">${a.plan === 'pro' ? 'Set Free' : 'Give Pro'}</button></form></td></tr>`;
  }).join('');

  const stat = (k, v, sub = '') => `<div class="card stat"><span class="k">${k}</span><b>${v}</b>${sub ? `<span class="small muted">${sub}</span>` : ''}</div>`;
  const body = `${flash(url)}${warnings.map((w) => `<div class="note warn">${esc(w)}</div>`).join('')}
<div class="ph"><div><h1>Owner dashboard</h1><p class="muted">All customers, their links and clicks. Times are UTC.</p></div></div>
<div class="grid" style="margin-bottom:18px">
${stat('Customers', fmt(accounts.length), `${fmt(newWeek)} new in the last 7 days`)}
${stat('Paying (Pro)', fmt(paying.length), `MRR $${fmt(paying.length * PLANS.pro.price)}`)}
${stat('Links', fmt(totals.links), `${fmt(withLinks)} customers created links`)}
${stat('Clicks this month', fmt(monthTotal), `${fmt(overFree.length)} Free accounts over the limit${accounts.some(isLimitPaused) ? `, ${fmt(accounts.filter(isLimitPaused).length)} paused` : ''}`)}
${stat('Clicks, all time', fmt(totals.clicks), `${fmt(withClicks)} customers got clicks`)}
${stat('Tried to upgrade', fmt(accounts.filter((a) => a.upgrade.tried).length), `${fmt(linkMakers.filter((a) => a.upgrade.tried).length)} of ${fmt(linkMakers.length)} customers with links`)}
${stat('Emails to customers', fmt(emails.length), `${fmt(emails.filter((m) => m.ok === false).length)} failed`)}
</div>
${funnel}
${upgradeCard}
${emailCard}
${latestCard}
<div class="card"><h2>Clicks per day, all customers</h2>${chart.svg}<p class="small muted" style="margin:8px 0 0">${fmt(chart.total)} clicks in the last 30 days</p></div>
<div class="card"><h2>Customers</h2><div class="scroll"><table><tr><th>Customer</th><th>Stage</th><th>Plan</th><th style="min-width:125px">Upgrade to Pro</th><th style="min-width:100px">Emails</th><th>Links</th><th>Clicks this month</th><th>Last 30 days</th><th>All time</th><th>Last activity</th><th>Joined</th><th>Status</th><th></th></tr>${rows || '<tr><td colspan="13" class="muted">No customers yet.</td></tr>'}</table></div>
<p class="small muted">Click a customer to see their links, destinations and recent clicks. Pause stops all of a customer's links (they show "Link paused"). Links also pause by themselves when a Free customer reaches ${fmt(PLANS.free.pauseAt)} clicks in a month. Turn links back on lifts that until the end of the month. Give Pro sets the plan by hand, without Stripe, for example for a partner.</p></div>
<form method="post" action="/owner/logout"><button class="btn ghost small">Log out of owner page</button></form>`;
  return layout(env, 'Owner', body, { nav: OWNER_NAV, wide: true });
}

async function ownerAccountPage(env, request, url, id) {
  if (!(await isOwner(env, request))) return ownerLogin(env, url);
  const a = await accountById(env, id);
  if (!a) return layout(env, 'Owner', '<div class="card"><h1>No such account</h1><p><a href="/owner">Back to all customers</a></p></div>', { nav: OWNER_NAV });
  a.free_paused = await isFreePaused(env, a);
  const base = origin(env, request);
  const month = monthKey();
  const since30 = now() - 30 * 86400000;
  const q = (col) => env.DB.prepare(`SELECT ${col} AS k, COUNT(*) AS n FROM clicks WHERE account_id = ? GROUP BY ${col} ORDER BY n DESC LIMIT 8`).bind(a.id).all();
  const [linksRes, recent, daily, byApp, byOs, byCountry, monthUse, eventsRes, firstsRes, upgradeRow, emailRes, noticeRes, sentRes] = await Promise.all([
    env.DB.prepare(`SELECT l.*, COALESCE(u.clicks, 0) AS month_clicks,
        (SELECT COUNT(*) FROM clicks c WHERE c.link_id = l.id) AS all_clicks,
        (SELECT MAX(ts) FROM clicks c WHERE c.link_id = l.id) AS last_click
      FROM links l LEFT JOIN link_usage u ON u.link_id = l.id AND u.month = ? WHERE l.account_id = ? ORDER BY l.id DESC LIMIT 1000`).bind(month, a.id).all(),
    env.DB.prepare(`SELECT c.ts, c.os, c.app, c.country, c.referrer, l.code FROM clicks c LEFT JOIN links l ON l.id = c.link_id
      WHERE c.account_id = ? ORDER BY c.ts DESC LIMIT 50`).bind(a.id).all(),
    env.DB.prepare('SELECT CAST((ts / 86400000) AS INTEGER) AS d, COUNT(*) AS n FROM clicks WHERE account_id = ? AND ts >= ? GROUP BY d').bind(a.id, since30).all(),
    q('app'), q('os'), q('country'),
    monthClicks(env, a.id),
    env.DB.prepare('SELECT * FROM events WHERE account_id = ? ORDER BY ts DESC, id DESC LIMIT 200').bind(a.id).all(),
    env.DB.prepare(`SELECT
        (SELECT MIN(ts) FROM events WHERE account_id = ?1 AND type = 'login') AS first_login,
        (SELECT COUNT(*) FROM events WHERE account_id = ?1 AND type = 'login') AS logins,
        (SELECT MIN(ts) FROM events WHERE account_id = ?1 AND type = 'view' AND detail = 'Links') AS first_links_page,
        (SELECT MIN(ts) FROM events WHERE account_id = ?1 AND type = 'link_error') AS first_link_error,
        (SELECT MIN(ts) FROM events WHERE account_id = ?1 AND type = 'checkout_started') AS first_checkout,
        (SELECT MIN(ts) FROM clicks WHERE account_id = ?1) AS first_click,
        (SELECT MAX(ts) FROM events WHERE account_id = ?1 AND type = 'reminders_off') AS unsubscribed_at,
        (SELECT MAX(ts) FROM events WHERE account_id = ?1) AS last_seen,
        (SELECT detail FROM events WHERE account_id = ?1 AND type = 'signup' LIMIT 1) AS signup_detail`).bind(a.id).first(),
    env.DB.prepare(`SELECT ${UPGRADE_COLUMNS} FROM accounts a WHERE a.id = ?`).bind(a.id).first(),
    env.DB.prepare(`${EMAIL_EVENTS_SQL} AND account_id = ? ORDER BY ts DESC LIMIT 500`).bind(a.id).all(),
    env.DB.prepare('SELECT account_id, month, kind FROM notices WHERE account_id = ?').bind(a.id).all(),
    env.DB.prepare(`${EMAILS_SQL} WHERE account_id = ? ORDER BY ts DESC LIMIT 500`).bind(a.id).all(),
  ]);
  const emails = emailLog(emailRes.results || [], noticeRes.results || [], sentRes.results || []);
  const links = linksRes.results || [];
  const events = eventsRes.results || [];
  const firsts = firstsRes || {};
  const allClicks = links.reduce((s, l) => s + l.all_clicks, 0);
  const plan = PLANS[a.plan] || PLANS.free;
  const chart = dayChart(daily.results);

  const linkRows = links.map((l) => `<tr><td><a class="mono" href="${esc(`${base}/${a.slug}/${l.code}`)}" target="_blank" rel="noopener">/${esc(l.code)}</a>${l.label ? `<div class="small muted">${esc(l.label)}</div>` : ''}${l.disabled ? '<div class="small bad">Off</div>' : ''}</td>
<td><div class="mono trunc" title="${esc(l.dest_url)}">${esc(l.dest_url)}</div><div class="small muted">${esc(l.kind)} · ${esc(l.market)} · ${hasTag(l.dest_url) ? '<span class="ok">Attribution tag</span>' : '<span class="warn">no Attribution tag</span>'}</div></td>
<td>${fmt(l.month_clicks)}</td><td>${fmt(l.all_clicks)}</td><td class="small">${l.last_click ? ago(l.last_click) : '<span class="muted">none</span>'}</td><td class="small">${fmtDate(l.created_at)}</td></tr>`).join('');

  const clickRows = (recent.results || []).map((c) => `<tr><td class="small">${fmtTime(c.ts)}</td><td class="mono">/${esc(c.code || '?')}</td><td>${esc(OS_NAMES[c.os] || c.os || '')}</td><td>${esc(APP_NAMES[c.app] || c.app || '')}</td><td>${esc(c.country || '')}</td><td class="small">${esc(c.referrer || '')}</td></tr>`).join('');

  const billing = a.stripe_subscription_id
    ? `Subscription ${esc(a.sub_status || 'unknown')}`
    : (a.stripe_customer_id ? `Subscription ${esc(a.sub_status || 'ended')}` : 'No subscription');
  const stat = (k, v, sub = '') => `<div class="card stat"><span class="k">${k}</span><b>${v}</b>${sub ? `<span class="small muted">${sub}</span>` : ''}</div>`;

  const tagged = links.filter((l) => hasTag(l.dest_url));
  const firstLink = links.length ? Math.min(...links.map((l) => Number(l.created_at))) : 0;
  const firstTagged = tagged.length ? Math.min(...tagged.map((l) => Number(l.created_at))) : 0;
  const isPaying = isPayingAccount(a);
  const up = { ...a, ...upgradeRow, paying: isPaying };
  const upgrade = upgradeState(up);
  const journey = [
    ['Signed up', a.created_at, firsts.signup_detail || ''],
    ['Came back and logged in', firsts.first_login, firsts.logins ? `${fmt(firsts.logins)} login${firsts.logins > 1 ? 's' : ''} in total` : ''],
    ['Opened the Links page', firsts.first_links_page, ''],
    ['Created a link', firstLink, links.length ? `${fmt(links.length)} link${links.length > 1 ? 's' : ''}` : (firsts.first_link_error ? 'tried, but got an error (see activity below)' : '')],
    ['Link with Amazon Attribution tag', firstTagged, links.length && !tagged.length ? 'links have no tag, so they will not earn the Brand Referral Bonus' : ''],
    ['First click on a link', firsts.first_click, ''],
    ['Opened the payment page', firsts.first_checkout, ''],
    ['Paying for Pro', isPaying ? 1 : 0, isPaying ? esc(a.sub_status || '') : ''],
  ];
  const journeyHtml = `<style>.journey .done b{text-decoration:none;color:inherit}</style><ul class="todo journey">${journey.map(([t, ts, note]) => `<li class="${ts ? 'done' : ''}"><span class="dot">${ts ? ICONS.check : ''}</span><div><b>${t}</b><div class="small muted">${ts && ts > 1 ? fmtTime(ts) + ' UTC' : (ts ? '' : 'not yet')}${note ? ` · ${esc(note)}` : ''}</div></div></li>`).join('')}</ul>`;

  const hints = [];
  if (!events.length) hints.push(`No activity recorded yet. Activity tracking started on ${ACTIVITY_SINCE}, so actions before that date are not shown.`);
  if (firsts.first_link_error) hints.push('They tried to create a link and got an error. Check the activity below: the pasted URL and the error show what went wrong, a good reason to email them with help.');
  if (!links.length && !firsts.first_link_error && events.length) hints.push(firsts.first_links_page ? 'They opened the Links page but did not create a link. Maybe unsure which Amazon URL to paste or how to get the Attribution tag.' : 'They have not opened the Links page yet.');
  if (!links.length && !firsts.first_login && now() - a.created_at > 86400000) hints.push('They have not logged in again since signing up.');
  if (links.length && !tagged.length) hints.push('Their links have no Amazon Attribution tag, so sales will not count for the Brand Referral Bonus.');
  if (links.length && !allClicks) hints.push('They have links but no clicks: the links are probably not shared yet.');
  if (upgrade.tried && !upgrade.paid && up.checkouts) hints.push('They opened the payment page but did not pay.');
  const hintsHtml = hints.length ? `<div class="card"><h2>What this tells you</h2><ul>${hints.map((h) => `<li>${esc(h)}</li>`).join('')}</ul></div>` : '';

  const unsubscribed = isUnsubscribed(noticeRes.results, a.id);
  const offAt = firsts.unsubscribed_at;
  const upgradeHtml = `<div class="card"><h2>Upgrade to Pro</h2><p><b class="${upgrade.cls}">${esc(upgrade.label)}</b></p>${upgradeDetails(up)}</div>`;

  // Every step of the email flow in order: what was sent and what happened to it, or that it was not sent.
  const beforeTracking = a.created_at < FULLY_TRACKED_FROM;
  const emailRows = EMAIL_FLOW.map((step) => {
    const list = emails.filter((m) => step.names.includes(m.name));
    const head = (name) => `<td><b>${esc(name)}</b><div class="small muted">${esc(step.when)}</div></td>`;
    if (list.length) return list.map((m) => `<tr>${head(m.name)}${emailCells(env, m)}</tr>`).join('');
    const why = step.label === 'Welcome' && beforeTracking ? 'not recorded, they signed up before tracking' : 'not sent';
    return `<tr>${head(step.label)}<td class="small muted" colspan="4">${why}</td></tr>`;
  }).join('');
  const emailHtml = `<div class="card"><h2>Emails to this customer</h2>${unsubscribed ? `<p class="warn">Unsubscribed${offAt ? ` on ${fmtTime(offAt)} UTC` : ''}. They no longer get emails about clicks, the pause or Pro.</p>` : ''}<div class="scroll"><table style="min-width:760px"><tr><th>Email</th><th>Sent (UTC)</th><th>Delivered</th><th>Opened</th><th>Clicked the button</th></tr>${emailRows}</table></div>
<p class="small muted" style="margin:8px 0 0">Opens are approximate: some mail apps hide them, and some open every email by themselves. A click is a surer sign.${env.RESEND_WEBHOOK_SECRET ? '' : ' Delivered shows after the Resend webhook is connected.'}</p><p class="small"><a href="mailto:${esc(a.email)}">Write to this customer</a></p></div>`;

  const activityHtml = `<div class="card"><h2>Activity</h2>${events.length ? `<div class="scroll"><table><tr><th>Time (UTC)</th><th>What</th><th>Details</th><th>Device</th><th>Country</th></tr>${events.map(eventRow).join('')}</table></div>` : `<p class="muted">Nothing recorded yet. Logins, pages opened, link errors and payment steps are recorded since ${ACTIVITY_SINCE}.</p>`}</div>`;

  const body = `${flash(url)}<p class="small"><a href="/owner">All customers</a></p>
<div class="ph"><div><h1>${esc(a.name)} <span class="muted" style="font-weight:400">/${esc(a.slug)}</span></h1>${isLimitPaused(a) ? `<div style="margin:10px 0">${unpauseButton(a)}</div>` : ''}<p class="muted">${esc(a.email)} · joined ${fmtTime(a.created_at)} UTC · last seen ${firsts.last_seen ? ago(firsts.last_seen) : 'unknown'} · ${ownerStatus(a)}${unsubscribed ? ` · ${UNSUBSCRIBED}` : ''}</p></div></div>
<div class="grid" style="margin-bottom:18px">
${stat('Plan', esc(plan.name), billing)}
${stat('Links', fmt(links.length), `${fmt(links.filter((l) => !l.disabled).length)} on, ${fmt(links.filter((l) => hasTag(l.dest_url)).length)} with Attribution tag`)}
${stat('Clicks this month', fmt(monthUse), `limit ${fmt(plan.clickLimit)}`)}
${stat('Clicks, all time', fmt(allClicks), `${fmt(chart.total)} in the last 30 days`)}
</div>
${numberedDayChart(chart, allClicks)}
<div class="grid" style="margin-bottom:18px"><div class="card"><h2>Journey</h2>${journeyHtml}</div><div>${hintsHtml}${upgradeHtml}</div></div>
${emailHtml}
<div class="card"><h2>Links</h2>${links.length ? `<div class="scroll"><table><tr><th>Link</th><th>Destination</th><th>This month</th><th>All time</th><th>Last click</th><th>Created</th></tr>${linkRows}</table></div>` : '<p class="muted">No links yet.</p>'}</div>
<div class="grid" style="margin-bottom:18px">${breakdown(byApp, 'By app', APP_NAMES)}${breakdown(byOs, 'By device', OS_NAMES)}${breakdown(byCountry, 'By country')}</div>
<div class="card"><h2>Latest clicks</h2>${clickRows ? `<div class="scroll"><table><tr><th>Time (UTC)</th><th>Link</th><th>Device</th><th>App</th><th>Country</th><th>Referrer</th></tr>${clickRows}</table></div>` : '<p class="muted">No clicks yet.</p>'}</div>
${activityHtml}`;
  return layout(env, `Owner: ${a.slug}`, body, { nav: OWNER_NAV, wide: true });
}

async function ownerAction(request, env, id) {
  const f = await form(request);
  const a = await accountById(env, id);
  if (!a) return back('/owner', { err: 'No such account.' });
  if (f.action === 'unpause') {
    await noPauseThisMonth(env, a.id);
    await logEvent(env, a.id, 'links_unpaused');
    return back('/owner', { ok: `${a.slug}: links are on again until the end of the month.` });
  }
  const map = {
    pause: ['UPDATE accounts SET status = ? WHERE id = ?', 'paused'],
    activate: ['UPDATE accounts SET status = ? WHERE id = ?', 'active'],
    pro: ['UPDATE accounts SET plan = ? WHERE id = ?', 'pro'],
    free: ['UPDATE accounts SET plan = ? WHERE id = ?', 'free'],
  };
  const m = map[f.action];
  if (!m) return back('/owner', { err: 'Unknown action.' });
  if (f.action === 'free' && a.plan === 'pro') await noPauseThisMonth(env, a.id); // this month's clicks were made on Pro
  await env.DB.prepare(m[0]).bind(m[1], a.id).run();
  return back('/owner', { ok: `${a.slug}: done.` });
}

// ---------------------------------------------------------------------------
// Router
// ---------------------------------------------------------------------------

async function route(request, env, ctx) {
  const url = new URL(request.url);
  // gotracking.cc and www.gotracking.cc redirect permanently to the main address, keeping the path.
  if (url.hostname === 'gotracking.cc' || url.hostname === 'www.gotracking.cc') {
    const main = (env.PUBLIC_ORIGIN || 'https://go.gotracking.cc').replace(/\/+$/, '');
    return Response.redirect(main + url.pathname + url.search, 301);
  }
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method;

  // Basic CSRF protection: a POST must come from our own pages.
  if (method === 'POST' && path !== '/stripe/webhook' && path !== '/resend/webhook') {
    const o = request.headers.get('Origin');
    if (o && o !== url.origin && o !== (env.PUBLIC_ORIGIN || '').replace(/\/+$/, '')) {
      return new Response('Forbidden', { status: 403 });
    }
  }

  if (path === '/robots.txt') {
    return new Response(`User-agent: *\nDisallow: /app\nDisallow: /owner\nSitemap: ${origin(env, request)}/sitemap.xml\n`, { headers: { 'Content-Type': 'text/plain' } });
  }
  if (path === '/sitemap.xml') return new Response(sitemapXml(env), { headers: { 'Content-Type': 'application/xml' } });
  if (path === '/favicon.svg' || path === '/favicon.ico') {
    return new Response(FAVICON_SVG, { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' } });
  }

  await ensureSchema(env);

  if (path === '/stripe/webhook' && method === 'POST') return stripeWebhook(request, env);
  if (path === '/resend/webhook' && method === 'POST') return resendWebhook(request, env);

  // The invisible picture in our emails (open), and ?e= on their buttons (click). Works for logged-out customers too.
  const open = path.match(/^\/e\/(\w+)\.gif$/);
  if (open) {
    if (method === 'GET') ctx.waitUntil(markEmail(env, open[1], false));
    return new Response(PIXEL, { headers: { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, max-age=0' } });
  }
  const from = url.searchParams.get('e');
  if (from && method === 'GET' && (path === '/app' || path.startsWith('/app/')) && !detectClient(request.headers.get('User-Agent') || '').bot) {
    ctx.waitUntil(markEmail(env, from, true));
  }

  // Public demo link for the "Try it on your phone" block: behaves like a customer link, logs nothing.
  if (path === '/demo') {
    const client = detectClient(request.headers.get('User-Agent') || '');
    const dest = 'https://www.amazon.com/';
    if (client.bot || client.os === 'desktop') return new Response(null, { status: 302, headers: { Location: '/#demo', 'Cache-Control': 'no-store' } });
    if (client.os === 'android' && !client.inApp) return new Response(null, { status: 302, headers: { Location: buildAppLinks(dest).android, 'Cache-Control': 'no-store' } });
    return html(openPage(env, dest, client), 200, { 'Cache-Control': 'no-store' });
  }
  const pub = { '/': homePage, '/pricing': pricingPage, '/brand-referral-bonus': guidePage, '/terms': termsPage, '/privacy': privacyPage,
    '/urlgenius-alternative': urlgeniusPage, '/amazon-deep-link-instagram': instagramPage, '/amazon-deep-link-tiktok': tiktokPage };
  if (pub[path] && (method === 'GET' || method === 'HEAD')) {
    const user = Boolean(getCookie(request, 'gt_s'));
    return html(pub[path](env, { user }));
  }
  if (path === '/signup') {
    if (method === 'POST') return handleSignup(request, env, url);
    return html(signupPage(env, url));
  }
  if (path === '/login') return method === 'POST' ? handleLogin(request, env) : html(loginPage(env, url));
  if (path === '/logout') return redirect('/', { 'Set-Cookie': cookie('gt_s', '', 0) });
  if (path === '/forgot') return method === 'POST' ? handleForgot(request, env) : html(forgotPage(env, url));
  if (path === '/reset') return method === 'POST' ? handleReset(request, env) : html(resetPage(env, url));

  if (path === '/unsubscribe') return unsubscribe(request, env, url);

  if (path === '/owner') return html(await ownerPage(env, request, url), 200, { 'X-Robots-Tag': 'noindex' });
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
  if (oa) return html(await ownerAccountPage(env, request, url, Number(oa[1])), 200, { 'X-Robots-Tag': 'noindex' });

  if (path === '/app' || path.startsWith('/app/')) {
    if (!env.APP_SECRET) return html(messagePage(env, 'Not set up', 'Set the APP_SECRET secret first.'), 500);
    const account = await currentAccount(env, request);
    if (!account) {
      const next = method === 'GET' ? afterLogin(path) : '/app';
      return next === '/app' ? redirect('/login') : back('/login', { next });
    }
    if (method === 'GET') {
      const pageName = path === '/app' ? 'Overview' : path === '/app/links' ? 'Links'
        : /^\/app\/links\/\d+$/.test(path) ? 'Link details'
        : { '/app/billing': 'Plan and billing', '/app/settings': 'Settings', '/app/help': 'Help' }[path];
      if (pageName) ctx.waitUntil(logEvent(env, account.id, 'view', pageName, request));
      if (path === '/app/links.csv') ctx.waitUntil(logEvent(env, account.id, 'csv_export', '', request));
      if (/\/qr\.svg$/.test(path)) ctx.waitUntil(logEvent(env, account.id, 'qr_download', '', request));
    }
    if (method === 'GET' || method === 'HEAD') {
      if (path === '/app') return html(await overviewPage(env, request, url, account));
      if (path === '/app/links') return html(await linksPage(env, request, url, account));
      if (path === '/app/links.csv') return exportCsv(env, request, account);
      if (path === '/app/billing') return html(await billingPage(env, request, url, account));
      if (path === '/app/settings') return html(settingsPage(env, request, url, account));
      if (path === '/app/help') return html(helpPage(env, request, account));
      const qr = path.match(/^\/app\/links\/(\d+)\/qr\.svg$/);
      if (qr) {
        const l = await env.DB.prepare('SELECT code FROM links WHERE id = ? AND account_id = ?').bind(Number(qr[1]), account.id).first();
        if (!l) return new Response('Not found', { status: 404 });
        return new Response(qrSvg(`${origin(env, request)}/${account.slug}/${l.code}`).replace('<svg ', '<svg width="600" height="600" '), {
          headers: { 'Content-Type': 'image/svg+xml', 'Content-Disposition': `attachment; filename="${account.slug}-${l.code}.svg"` },
        });
      }
    }
    if (method === 'POST') {
      if (path === '/app/links') return createLink(request, env, account);
      if (path === '/app/billing/checkout') return checkout(request, env, account);
      if (path === '/app/billing/portal') return portal(request, env, account);
      if (path === '/app/settings/profile') return updateProfile(request, env, account);
      if (path === '/app/settings/password') return changePassword(request, env, account);
      if (path === '/app/settings/delete') return deleteAccount(request, env, account);
      const m = path.match(/^\/app\/links\/(\d+)\/(update|toggle|delete)$/);
      if (m) {
        const id = Number(m[1]);
        if (m[2] === 'update') return updateLink(request, env, account, id);
        const link = await env.DB.prepare('SELECT * FROM links WHERE id = ? AND account_id = ?').bind(id, account.id).first();
        if (!link) return back('/app/links', { err: 'Link not found.' });
        if (m[2] === 'toggle') {
          await env.DB.prepare('UPDATE links SET disabled = ? WHERE id = ?').bind(link.disabled ? 0 : 1, id).run();
          await logEvent(env, account.id, 'link_toggled', `/${link.code} ${link.disabled ? 'on' : 'off'}`, request);
          return back(`/app/links/${id}`, { ok: link.disabled ? 'Link is on.' : 'Link is off.' });
        }
        await env.DB.batch([
          env.DB.prepare('DELETE FROM clicks WHERE link_id = ?').bind(id),
          env.DB.prepare('DELETE FROM link_usage WHERE link_id = ?').bind(id),
          env.DB.prepare('DELETE FROM links WHERE id = ?').bind(id),
        ]);
        await logEvent(env, account.id, 'link_deleted', `/${link.code}`, request);
        return back('/app/links', { ok: 'Link deleted.' });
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
      env.DB.prepare('DELETE FROM events WHERE ts < ?').bind(now() - CONFIG.keepClicksDays * 86400000),
      env.DB.prepare('DELETE FROM emails WHERE ts < ?').bind(now() - CONFIG.keepClicksDays * 86400000),
    ]);
    await sendFirstLinkReminders(env);
    await sendPauses(env);
    await sendFollowUps(env);
  },
};
