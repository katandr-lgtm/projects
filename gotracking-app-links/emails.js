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

// Every email about clicks, the pause and Pro ends with an Unsubscribe link. `unsubscribe` also goes into the List-Unsubscribe header.
function withUnsubscribe(stopUrl, m) {
  return { ...m, unsubscribe: stopUrl, html: `${m.html}\n<p style="font-size:13px;color:#777">Don’t want to hear from us anymore? <a href="${esc(stopUrl)}" style="color:#777">Unsubscribe</a></p>` };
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
export function nearLimitEmail(env, base, name, clicks, stopUrl) {
  return withUnsubscribe(stopUrl, fromVictoria(env, `Your links got ${fmt(clicks)} clicks, nice!`, [
    `Hi ${esc(name)}, your links got ${fmt(clicks)} clicks this month. I hope they already bring you more sales than before!`,
    `The Free plan covers ${LIMIT} clicks a month. Pro is only ${PRICE} a month, and clicks are unlimited.`,
    button(`${base}/app/billing`, 'Upgrade to Pro'),
  ]));
}

// Free plan, at the monthly limit.
export function overLimitEmail(env, base, name, stopUrl) {
  return withUnsubscribe(stopUrl, fromVictoria(env, `Your links passed ${LIMIT} clicks`, [
    `Hi ${esc(name)}, your links passed ${LIMIT} clicks this month. That’s the Free limit.`,
    `We want you to succeed, so your links keep working for now. But please upgrade to Pro. It’s only ${PRICE} a month, and clicks are unlimited.`,
    button(`${base}/app/billing`, 'Upgrade to Pro'),
    'Questions? Just reply.',
  ]));
}

// Free plan, at twice the monthly limit.
export function doubleLimitEmail(env, base, name, stopUrl) {
  return withUnsubscribe(stopUrl, fromVictoria(env, 'You’re at double the Free limit', [
    `Hi ${esc(name)}, your links passed ${fmt(PLANS.free.clickLimit * 2)} clicks this month. That’s already twice the Free limit.`,
    `Your links still work. Please upgrade to Pro, it’s only ${PRICE} a month for unlimited clicks.`,
    button(`${base}/app/billing`, 'Upgrade to Pro'),
    'Something stopping you? Just reply and tell me.',
  ]));
}

// Before the pause: n is 1 at 3,000 clicks, 2 at 4,000 and 3 at 4,500.
const PAUSE_AT = fmt(PLANS.free.pauseAt);

export function pauseWarningEmail(env, base, name, clicks, n, stopUrl) {
  const at = fmt(PLANS.free.pauseWarnings[n - 1]);
  const [subject, first, second] = [
    [`${at} clicks, wow!`,
      `your links passed ${at} clicks this month. That’s three times the Free plan, and we love it!`,
      `A small heads-up: at ${PAUSE_AT} we have to pause Free links. With Pro they just keep going, for ${PRICE} a month.`],
    [`${at} clicks, you’re on fire!`,
      `your links passed ${at} clicks this month. At ${PAUSE_AT} we’ll have to pause them, because the Free plan covers ${LIMIT}.`,
      `Pro is ${PRICE} a month, and you’ll never have to count clicks again.`],
    [`So close to ${PAUSE_AT} clicks`,
      `you’re at ${fmt(clicks)} clicks this month. At ${PAUSE_AT} we’ll have to switch your links off.`,
      `Let’s not let that happen! Pro takes one minute and costs ${PRICE} a month.`],
  ][n - 1];
  return withUnsubscribe(stopUrl, fromVictoria(env, subject, [`Hi ${esc(name)}, ${first}`, second, button(`${base}/app/billing`, 'Upgrade to Pro')]));
}

// At 5,000 clicks, when the links are paused.
export function linksPausedEmail(env, base, name, stopUrl) {
  return withUnsubscribe(stopUrl, fromVictoria(env, `${PAUSE_AT} clicks! We had to pause your links`, [
    `Hi ${esc(name)}, your links reached ${PAUSE_AT} clicks this month. Amazing! But that’s ${PLANS.free.pauseAt / PLANS.free.clickLimit} times the Free limit, so we’re sorry, we had to pause them.`,
    `Upgrade to Pro for ${PRICE} a month, and they work again right away.`,
    button(`${base}/app/billing`, 'Turn my links back on'),
    'Need help? Just reply.',
  ]));
}

// After the pause, while the links are still paused: one a day for 3 days, then the last one a week later.
const AFTER_PAUSE_TEXTS = [
  ['Don’t lose your Amazon bonus',
    'your links are still paused, and I’d hate for you to miss your Amazon bonus. If your brand is in the Brand Referral Bonus, Amazon gives you back about 10% on average from sales your Attribution links bring.',
    `Go Pro for ${PRICE} a month, and your links work for you again.`],
  ['Your shoppers miss the app',
    'on Pro your links open the Amazon app again, on iPhone and Android. Your shoppers are already logged in there, so buying is easy.',
    `Unlimited clicks, ${PRICE} a month. Shall we switch them back on?`],
  ['Everything is still here',
    'your links, your click stats and your QR codes are all safe. They’re just waiting for you.',
    `Pro is ${PRICE} a month and takes one minute. You don’t have to change a single link.`],
  ['One last hello',
    'I don’t want to bother you, so this is my last email about the pause. Your links are still here, and so am I.',
    `Whenever you’re ready, Pro is ${PRICE} a month, and they work again right away.`],
];

export function afterPauseEmail(env, base, name, n, stopUrl) {
  const [subject, first, second] = AFTER_PAUSE_TEXTS[n - 1];
  return withUnsubscribe(stopUrl, fromVictoria(env, subject, [`Hi ${esc(name)}, ${first}`, second, button(`${base}/app/billing`, 'Turn my links back on')]));
}

// Follow-ups to a Free client who is over the limit and keeps using the service. A different text each time, in this order.
const FOLLOW_UP_TEXTS = [
  (c) => [`${c} clicks and still going`,
    `your links are at ${c} clicks this month. Love to see it!`,
    `You’re over the Free limit, but your links still work. With Pro you don’t have to think about limits at all. It’s ${PRICE} a month.`],
  () => ['Does one extra sale cover it?',
    `Pro is ${PRICE} a month. If your links bring you even one or two extra sales, it may already pay for itself.`,
    'What do you think, shall we switch you to Pro?'],
  () => ['Are you getting your Amazon bonus?',
    'if your brand is in Amazon’s Brand Referral Bonus, Amazon gives you back about 10% on average from sales your Attribution links bring.',
    `That can easily be more than the ${PRICE} a month for Pro.`],
  (c) => ['Quick question',
    `you got ${c} clicks this month and you’re still on Free. What’s stopping you from going Pro?`,
    'Price? Something missing? Just reply, I’d really like to know.'],
  () => ['Planning more traffic?',
    'ads, TikTok, creators: send as much as you want. On Pro your clicks are unlimited.',
    `It’s one less thing to worry about, for ${PRICE} a month.`],
  () => ['It takes one minute',
    'going Pro is quick. Click the button, pay by card, done.',
    'Your links stay exactly the same, and you can cancel any time.'],
  (c) => ['Can you help us a little?',
    `your links got ${c} clicks this month. We’re really happy for you!`,
    `If this helps your business, please go Pro. ${PRICE} a month helps us keep it fast and reliable for you.`],
];
export const FOLLOW_UPS = FOLLOW_UP_TEXTS.length;

export function followUpEmail(env, base, name, clicks, n, stopUrl) {
  const [subject, first, second] = FOLLOW_UP_TEXTS[n - 1](fmt(clicks));
  return withUnsubscribe(stopUrl, fromVictoria(env, subject, [`Hi ${esc(name)}, ${first}`, second, button(`${base}/app/billing`, 'Upgrade to Pro')]));
}

// The only email a Pro client gets by itself: a payment for Pro failed (Stripe status past_due). Pro stays on meanwhile.
export function paymentProblemEmail(env, base, name) {
  return fromVictoria(env, 'A small problem with your payment', [
    `Hi ${esc(name)}, your last payment for Pro didn’t go through. It happens, often it’s just an old card.`,
    'Could you update it? Then everything keeps running as it is.',
    button(`${base}/app/billing`, 'Update my card'),
    'Need help? Just reply.',
  ]);
}

// When the Pro subscription ends.
export function proEndedEmail(env, base, name) {
  return fromVictoria(env, 'You’re back on Free', [
    `Hi ${esc(name)}, your Pro plan has ended. Your links are still here, and you have ${LIMIT} free clicks a month.`,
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
