// Phone demo block and search landing pages (URLgenius alternative, Instagram, TikTok).

import qrcode from 'qrcode-generator';
import { PLANS } from './config.js';
import { esc, fmt, brandName, publicHost, siteLayout, ICONS } from './ui.js';

const ck = ICONS.check;
const origin = (env) => (env.PUBLIC_ORIGIN || 'https://go.gotracking.cc').replace(/\/+$/, '');

function qr(text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
}

// "Try it on your phone": a QR code for computers, a button for phones. Both lead to /demo,
// which opens the Amazon app exactly like a customer link does.
export function demoBlock(env, loc = 'home') {
  const url = origin(env) + '/demo';
  return `<section class="s" id="demo"><div class="wrap"><div class="demo">
<div class="demo-qr">${qr(url)}</div>
<div><div class="kicker">Try it on your phone</div><h2>See the Amazon app open in 5 seconds</h2>
<p>Point your phone camera at the code. It works exactly like a ${esc(brandName(env))} link in an Instagram bio or a TikTok ad: on iPhone and Android the Amazon app opens, signed in, instead of a slow in-app browser.</p>
<p class="demo-btn"><a class="btn lg" href="/demo" data-cta="try_demo" data-cta-loc="${esc(loc)}">Open the demo link</a></p>
<p class="small muted">Best test: send <span class="mono">${esc(publicHost(env))}/demo</span> to yourself in Instagram or WhatsApp and tap it there.</p>
</div></div></div></section>`;
}

function cta(user, loc, text = 'Create free account') {
  return `<p style="margin-top:28px"><a class="btn lg" href="${user ? '/app' : '/signup'}" data-cta="${user ? 'open_workspace' : 'create_account'}" data-cta-loc="${loc}">${user ? 'Open your workspace' : text}</a></p>
<p class="small muted">Free forever up to ${fmt(PLANS.free.clickLimit)} clicks a month. Pro is $${PLANS.pro.price}/month for unlimited clicks. No credit card to start.</p>`;
}

function hero(kicker, title, sub) {
  return `<section class="page-hero"><div class="wrap"><div class="kicker">${kicker}</div><h1>${title}</h1><p>${sub}</p></div></section>`;
}

export function urlgeniusPage(env, { user = false } = {}) {
  const b = esc(brandName(env));
  const body = `${hero('Comparison', `A simple URLgenius alternative for Amazon brands`, `${b} opens the Amazon app from social media and keeps your Amazon Attribution tags, for a flat $${PLANS.pro.price} a month instead of a price per click.`)}
<section class="s" style="padding-top:20px"><div class="wrap"><div class="prose">
<h2>Why brands look for an alternative</h2>
<p>URLgenius is a well-known app linking tool. It works with many apps and many use cases. If all you need is to send social traffic to Amazon, open the Amazon app and keep your Attribution tag for the Brand Referral Bonus, a pay-per-click price can get expensive as your campaigns grow.</p>
<p>${b} does that one job, with a flat monthly price.</p>
<h2>Side by side</h2>
<div style="overflow-x:auto"><table class="cmp"><thead><tr><th></th><th class="us">${b}</th><th>URLgenius</th></tr></thead><tbody>
<tr><td>Opens the Amazon app on iPhone and Android</td><td class="us y">Yes</td><td class="y">Yes</td></tr>
<tr><td>Keeps Amazon Attribution tags</td><td class="us y">Yes</td><td class="y">Yes</td></tr>
<tr><td>Free plan</td><td class="us">${fmt(PLANS.free.clickLimit)} clicks every month, forever</td><td>500 clicks, one time</td></tr>
<tr><td>Paid price</td><td class="us">$${PLANS.pro.price}/month, unlimited clicks</td><td>$0.02 per click</td></tr>
<tr><td>10,000 clicks a month</td><td class="us">$${PLANS.pro.price}</td><td>about $200</td></tr>
<tr><td>50,000 clicks a month</td><td class="us">$${PLANS.pro.price}</td><td>about $1,000</td></tr>
<tr><td>Branded short link included</td><td class="us y">Yes</td><td>Custom domain is a paid add-on</td></tr>
<tr><td>Built for the Brand Referral Bonus</td><td class="us y">Yes, only that</td><td>One of many use cases</td></tr>
</tbody></table></div>
<p class="small muted">URLgenius prices are from its public pricing page in November 2026 and may have changed. Check urlgeni.us for current terms. URLgenius is a trademark of its owner. We are not affiliated with it.</p>
<h2>When URLgenius may suit you better</h2>
<ul><li>You need deep links into many apps, not only Amazon (for example Walmart, Target or YouTube).</li><li>You need features like an API, smart banners or a browser extension.</li></ul>
<h2>When ${b} is the better fit</h2>
<ul><li>You are an Amazon brand in Brand Registry and want every social sale to count toward the Brand Referral Bonus.</li><li>Your traffic is growing and you don't want your link tool bill to grow with it.</li><li>You want to start in two minutes: paste your Attribution link, get a short link, share it.</li></ul>
<h2>Switching takes minutes</h2>
<ol><li>Create a free ${b} account.</li><li>Paste the same Amazon Attribution click-through URLs you use today.</li><li>Replace the links in your bio, ads and creator briefs. Your Attribution reports keep working, because the tags are the same.</li></ol>
${cta(user, 'seo_urlgenius', 'Try it free')}
</div></div></section>${demoBlock(env, 'seo_urlgenius')}`;
  return siteLayout(env, { title: 'URLgenius alternative for Amazon brands', description: `${brandName(env)} is a flat-price URLgenius alternative: Amazon app deep links that keep your Attribution tags, $${PLANS.pro.price}/month for unlimited clicks, free up to ${fmt(PLANS.free.clickLimit)} clicks.`, path: '/urlgenius-alternative', body, user });
}

function appPage(env, user, { app, path, title, kicker, sub, where, tips, loc }) {
  const b = esc(brandName(env));
  const host = esc(publicHost(env));
  const body = `${hero(kicker, title, sub)}
<section class="s" style="padding-top:20px"><div class="wrap"><div class="prose">
<h2>The problem with Amazon links in ${app}</h2>
<p>When someone taps an Amazon link in ${app}, it opens inside ${app}'s own browser. That browser is not signed in to Amazon: no Prime, no saved address, no saved card. Shoppers have to log in before they can buy, and many give up.</p>
<p>For Amazon brands there is a second cost. If the link loses its Amazon Attribution tag along the way, Amazon cannot credit the sale to you, and you miss the <a href="/brand-referral-bonus">Brand Referral Bonus</a>, on average 10% of the sale.</p>
<h2>What a deep link does</h2>
<p>A deep link opens the Amazon app directly. The shopper is already signed in, sees your product and can buy with one tap. ${b} passes your full Amazon link to the app, so the Attribution tags (<span class="mono">maas</span>, <span class="mono">aa_campaignid</span>, <span class="mono">ref_</span> and the rest) arrive intact.</p>
<ul><li>${ck} iPhone and Android open the Amazon app</li><li>${ck} Computers open the Amazon website</li><li>${ck} If the app is not installed, the shopper lands on the same page in the browser</li></ul>
<h2>Where to use it in ${app}</h2>
<ul>${where.map((w) => `<li>${w}</li>`).join('')}</ul>
<h2>How to set it up</h2>
<ol>
<li>In Amazon Attribution, create a tag for ${app} and copy the click-through URL.</li>
<li>Paste it into ${b} and give the link a name, for example <span class="mono">${host}/yourbrand/${esc(loc.replace('seo_', ''))}</span>.</li>
<li>Use the short link in ${app}. Test it once on your own phone from inside ${app}.</li>
<li>Check clicks by app and device in ${b}, and purchases in your Attribution report.</li>
</ol>
<h2>Tips</h2>
<ul>${tips.map((t) => `<li>${t}</li>`).join('')}</ul>
${cta(user, loc)}
</div></div></section>${demoBlock(env, loc)}`;
  return siteLayout(env, { title, description: `${sub}`, path, body, user });
}

export function instagramPage(env, { user = false } = {}) {
  return appPage(env, user, {
    app: 'Instagram', path: '/amazon-deep-link-instagram', loc: 'seo_instagram', kicker: 'Instagram',
    title: 'Amazon deep links for Instagram',
    sub: 'Open the Amazon app from your Instagram bio, stories, ads and creator posts, and keep your Amazon Attribution tags for the Brand Referral Bonus.',
    where: ['The link in your bio or a link-in-bio page', 'Link stickers in stories', 'Instagram and Facebook ads (Meta Ads)', 'Links you give to creators and influencers', 'Replies and DMs'],
    tips: ['Make one Attribution tag and one link per creator, so you see who really sells.', 'For promotions, try an add-to-cart link: the shopper lands with your product already in the cart.', 'Use a QR code of the same link on packaging and print.'],
  });
}

export function tiktokPage(env, { user = false } = {}) {
  return appPage(env, user, {
    app: 'TikTok', path: '/amazon-deep-link-tiktok', loc: 'seo_tiktok', kicker: 'TikTok',
    title: 'Amazon deep links for TikTok',
    sub: 'Send TikTok viewers straight into the Amazon app, signed in and ready to buy, with your Amazon Attribution tags kept for the Brand Referral Bonus.',
    where: ['The link in your TikTok bio', 'TikTok ads that send traffic to Amazon', 'Links in creator and affiliate briefs', 'Comments and replies where links are allowed'],
    tips: ['TikTok buyers decide fast. Opening the app, already signed in, removes the login step that loses them.', 'Give every creator a separate link and tag. Compare clicks by app in your dashboard with purchases in Attribution.', 'Test each link from inside TikTok on your own phone before the campaign starts.'],
  });
}

export const SEO_PATHS = ['/urlgenius-alternative', '/amazon-deep-link-instagram', '/amazon-deep-link-tiktok'];
