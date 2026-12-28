// Every email a client receives. Short and friendly, signed by Victoria.
// Each function returns { from, subject, html }. worker.js decides when to send them.

import { PLANS } from './config.js';
import { esc, fmt, brandName } from './ui.js';

const LIMIT = fmt(PLANS.free.clickLimit);
const PRICE = `$${PLANS.pro.price}`;

const button = (url, label) => `<p><a href="${esc(url)}" style="display:inline-block;background:#5b3df5;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600">${label}</a></p>`;

function fromVictoria(env, subject, parts) {
  return {
    from: `Victoria from ${brandName(env)}`,
    subject,
    html: [...parts, 'Victoria'].filter(Boolean).map((p) => (p.startsWith('<p>') ? p : `<p>${p}</p>`)).join('\n'),
  };
}

// Right after signup.
export function welcomeEmail(env, base, name) {
  return fromVictoria(env, 'Welcome! Let’s make your first link', [
    `Hi ${esc(name)}, welcome to ${esc(brandName(env))}!`,
    'Paste your Amazon Attribution link, get a short one, share it.',
    'And don’t worry about what phone your customers use. iPhone, Android, any device: your link takes everyone to the right place.',
    button(`${base}/app/links`, 'Create my first link'),
    'Stuck? Just reply, I’ll help.',
  ]);
}

// Once, 1 to 2 days after signup, if there is no link yet. The video line shows only when FIRST_LINK_VIDEO_URL is set.
export function firstLinkReminderEmail(env, base, name) {
  return fromVictoria(env, 'Need a hand with your first link?', [
    `Hi ${esc(name)}, I saw you don’t have a link yet. Want to try? It takes 2 minutes.`,
    env.FIRST_LINK_VIDEO_URL && `If you’re stuck, watch this short video: <a href="${esc(env.FIRST_LINK_VIDEO_URL)}">how to create your first deep link</a>.`,
    button(`${base}/app/links`, 'Create my deep link'),
    'Or send me your Amazon link and I’ll help you.',
  ]);
}

// Free plan, close to the monthly limit.
export function nearLimitEmail(env, base, name, clicks) {
  return fromVictoria(env, `Your links got ${fmt(clicks)} clicks, nice!`, [
    `Hi ${esc(name)}, your links got ${fmt(clicks)} clicks this month. I hope they already bring you more sales than before!`,
    `The Free plan covers ${LIMIT} clicks a month. Pro is only ${PRICE} a month, and clicks are unlimited.`,
    button(`${base}/app/billing`, 'Upgrade to Pro'),
  ]);
}

// Free plan, at the monthly limit. Links are never switched off.
export function overLimitEmail(env, base, name) {
  return fromVictoria(env, `Your links passed ${LIMIT} clicks`, [
    `Hi ${esc(name)}, your links passed ${LIMIT} clicks this month. That’s the Free limit.`,
    `We want you to succeed, so we’re not switching your links off. But please upgrade to Pro. It’s only ${PRICE} a month, and clicks are unlimited.`,
    button(`${base}/app/billing`, 'Upgrade to Pro'),
    'Questions? Just reply.',
  ]);
}

// Free plan, at twice the monthly limit.
export function doubleLimitEmail(env, base, name) {
  return fromVictoria(env, 'You’re at double the Free limit', [
    `Hi ${esc(name)}, your links passed ${fmt(PLANS.free.clickLimit * 2)} clicks this month. That’s already twice the Free limit.`,
    `Your links still work. Please upgrade to Pro, it’s only ${PRICE} a month for unlimited clicks.`,
    button(`${base}/app/billing`, 'Upgrade to Pro'),
    'Something stopping you? Just reply and tell me.',
  ]);
}

// Right after the first payment.
export function proStartedEmail(env, base, name) {
  return fromVictoria(env, 'You’re on Pro. Thank you!', [
    `Hi ${esc(name)}, thank you! Your clicks are unlimited now.`,
    button(`${base}/app`, 'Open my dashboard'),
    'Need anything? Just reply.',
  ]);
}

// When the Pro subscription ends.
export function proEndedEmail(env, base, name) {
  return fromVictoria(env, 'You’re back on Free', [
    `Hi ${esc(name)}, your Pro plan has ended. Your links still work, and you have ${LIMIT} free clicks a month.`,
    button(`${base}/app/billing`, 'Go back to Pro'),
    'Did something not work for you? Tell me, I’d love to know.',
  ]);
}

// When the client asks for it. Sent as the brand, not as Victoria.
export function resetEmail(env, link, name, hours) {
  return {
    subject: 'Reset your password',
    html: `<p>Hi ${esc(name)}, here’s your link. It works for ${hours} hours.</p>
${button(link, 'Choose a new password')}
<p>Didn’t ask for this? Just ignore it.</p>`,
  };
}
