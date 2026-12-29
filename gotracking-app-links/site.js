// Public website: home, pricing, the Brand Referral Bonus guide, legal pages, sitemap.

import { PLANS, MARKETPLACES } from './config.js';
import { esc, fmt, brandName, publicHost, siteLayout, ICONS } from './ui.js';
import { demoBlock, SEO_PATHS } from './seo.js';

const ck = ICONS.check;

function plansBlock(env, user) {
  const start = user ? '/app/billing' : '/signup';
  return `<div class="plans">
<div class="plan"><h3>Free</h3><div class="price">$0<span> forever</span></div><p class="muted">For brands testing social traffic.</p>
<ul><li>${ck}Unlimited links</li><li>${ck}${fmt(PLANS.free.clickLimit)} clicks per month</li><li>${ck}Opens the Amazon app on iPhone and Android</li><li>${ck}Amazon Attribution tags kept</li><li>${ck}Click stats by app, device and country</li><li>${ck}All ${Object.keys(MARKETPLACES).length} Amazon marketplaces</li></ul>
<a class="btn ghost lg block" href="${user ? '/app' : '/signup'}" data-cta="${user ? 'open_workspace' : 'create_account'}" data-cta-loc="pricing_free">${user ? 'Open workspace' : 'Create free account'}</a></div>
<div class="plan featured"><span class="pop">Most popular</span><h3>Pro</h3><div class="price">$${PLANS.pro.price}<span> / month</span></div><p class="muted">For brands running ads and creators.</p>
<ul><li>${ck}Everything in Free</li><li>${ck}<b>Unlimited clicks</b></li><li>${ck}Priority email support</li><li>${ck}Cancel any time</li></ul>
<a class="btn lg block" href="${user ? start : '/signup?plan=pro'}" data-cta="start_pro" data-cta-loc="pricing_pro">Start with Pro</a></div></div>
<p class="center small muted" style="margin-top:20px">Over ${fmt(PLANS.free.clickLimit)} clicks on Free? Your links keep working and we email you about Pro. At ${fmt(PLANS.free.pauseAt)} clicks we let you know, and pause them one day later until the 1st of the next month. Prices in USD.</p>`;
}

function faqBlock(env) {
  const b = esc(brandName(env));
  const qa = [
    ['What is the Brand Referral Bonus?', 'It is an Amazon program for brand owners enrolled in Amazon Brand Registry. When you send shoppers to Amazon from outside Amazon (ads, social, email, influencers) and they buy, Amazon pays you a bonus, on average 10% of the sale. Amazon measures these sales with Amazon Attribution tags in your links.'],
    ['Why do I need deep links? Can I just post my Attribution link?', 'You can, but on Instagram, TikTok, Facebook and other apps the link opens inside the app\'s own browser. There the shopper is not signed in to Amazon, has no saved card or address, and often leaves. A ' + b + ' link opens the Amazon app instead, where they are already signed in, and passes your Attribution tag along.'],
    ['Does this replace Amazon Attribution?', 'No. You still create your Attribution tags in Amazon Ads. ' + b + ' makes the tagged link open the Amazon app and passes every tag through unchanged, so Amazon can credit the sale.'],
    ['What happens if the shopper does not have the Amazon app?', 'The same link opens Amazon in their browser, with the same tags. On a computer the link goes straight to the Amazon website.'],
    ['Which pages and marketplaces can I link to?', 'Product pages, your Brand Store, search results and add-to-cart links, on ' + Object.keys(MARKETPLACES).length + ' Amazon marketplaces including the US, Canada, Mexico, UK, Germany, France, Italy, Spain, Japan, India and Australia. Short amzn.to links work too.'],
    ['What counts as a click?', 'A visit by a real person. Link previews and bots (Facebook, WhatsApp, Telegram and others) are not counted.'],
    ['What happens when I pass ' + fmt(PLANS.free.clickLimit) + ' clicks on Free?', 'Your links keep working, and we email you about Pro. At ' + fmt(PLANS.free.pauseAt) + ' clicks in a month we tell you by email, and one day later we pause your links. They work again right after you upgrade, or on the 1st of the next month, when the counter resets.'],
    ['Can I change where a link goes later?', 'Yes. Edit the destination at any time and the short link stays the same, so you never need to change a published ad or bio.'],
    ['Can I cancel Pro?', 'Yes, any time, in one click from your workspace. Your account goes back to Free, your links stay, and you have ' + fmt(PLANS.free.clickLimit) + ' free clicks a month.'],
    ['Is ' + b + ' an Amazon Ads partner?', 'Yes. ' + b + ' is an Amazon Ads partner (a member of the Amazon Ads Partner Network). We are an independent service provider and are not affiliated with or endorsed by Amazon. ' + b + ' works with your own Amazon Attribution tags.'],
  ];
  return `<div class="faq">${qa.map(([q, a]) => `<details><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('')}</div>`;
}

export function homePage(env, { user = false } = {}) {
  const b = esc(brandName(env));
  const host = esc(publicHost(env));
  const body = `
<section class="hero"><div class="wrap"><div>
<span class="eyebrow">${ICONS.shield} Amazon Ads partner · Built for the Brand Referral Bonus</span>
<h1>Turn social traffic into <em>Amazon sales</em> that earn you a bonus</h1>
<p class="lead">${b} deep links open the Amazon app straight from Instagram, TikTok and Facebook, where shoppers are already signed in. Your Amazon Attribution tags stay intact, so every sale counts toward your Brand Referral Bonus.</p>
<div class="ctas"><a class="btn lg" href="${user ? '/app' : '/signup'}" data-cta="${user ? 'open_workspace' : 'create_account'}" data-cta-loc="hero">${user ? 'Open your workspace' : 'Create free account'}</a><a class="btn ghost lg" href="#how" data-cta="see_how_it_works" data-cta-loc="hero">See how it works</a></div>
<div class="trust"><span>${ck}Free forever up to ${fmt(PLANS.free.clickLimit)} clicks</span><span>${ck}No credit card</span><span>${ck}Ready in 2 minutes</span></div>
</div>
<div><div class="phone"><div class="screen"><div class="bar1"><i></i></div>
<div class="ig"><div class="who"><span class="av"></span>yourbrand <span style="color:#5d6378;font-weight:400">Sponsored</span></div>
<div class="img">🍳</div><div class="cta"><span>Shop now on Amazon</span><span>›</span></div>
<p style="font-size:12px;color:#5d6378;margin-top:8px">Our best-selling pan is 20% off this week...</p></div>
<div class="sheet"><div class="t">Open in the Amazon app?</div><div class="u">${host}/yourbrand/pan</div>
<div class="tags"><span>maas ✓</span><span>aa_campaignid ✓</span><span>ref_ ✓</span></div><div class="open">Open Amazon</div></div>
</div></div></div></div></section>

<section class="partner"><div class="wrap"><div class="pbox">${ICONS.shield}<div><div class="pt">We are an Amazon Ads partner</div>
<div class="ps">${b} is a member of the Amazon Ads Partner Network, built around Amazon Attribution and the Brand Referral Bonus.</div></div></div></div></section>

<section class="s"><div class="wrap">
<div class="s-head"><div class="kicker">The problem</div><h2>Your social clicks are leaking sales and bonus</h2><p>Amazon links shared in social apps open in a small in-app browser. That is where good traffic goes to die.</p></div>
<div class="cols3">
<div class="feat pain"><div class="ic">${ICONS.phone}</div><h3>Shoppers are signed out</h3><p>The in-app browser does not know the shopper. No Prime, no saved card or address, no one-tap buy. Many close the page instead of typing a password.</p></div>
<div class="feat pain"><div class="ic">${ICONS.tag}</div><h3>Tags get lost</h3><p>Link shorteners and redirects can drop or change your Attribution parameters. Without the tag, Amazon cannot credit the sale and you lose the bonus.</p></div>
<div class="feat pain"><div class="ic">${ICONS.chart}</div><h3>You can't see what works</h3><p>Without click data by app and creative you guess which posts, creators and ads actually send buyers.</p></div>
</div></div></section>

<section class="s alt" id="how"><div class="wrap">
<div class="s-head"><div class="kicker">How it works</div><h2>Three steps, two minutes</h2><p>No code, no app to install. Paste a link, share a link.</p></div>
<div class="flow">
<div class="st"><h3>Paste your Amazon link</h3><p>Copy the click-through URL from Amazon Attribution: a product, your Brand Store, a search or an add-to-cart page.</p><span class="mono">amazon.com/dp/B0...?maas=...</span></div>
<div class="st"><h3>Get your deep link</h3><p>${b} checks the link, confirms the Attribution tag is there and gives you a short branded link.</p><span class="mono">${host}/yourbrand/summer</span></div>
<div class="st"><h3>Share it anywhere</h3><p>Ads, bios, stories, influencer posts, emails, QR codes. On phones it opens the Amazon app, on computers the Amazon website.</p><span class="mono">Amazon app opens · tag kept ✓</span></div>
</div></div></section>

${demoBlock(env, 'home')}
<section class="s" id="features"><div class="wrap">
<div class="s-head"><div class="kicker">Features</div><h2>Everything a brand needs, nothing it doesn't</h2></div>
<div class="cols3">
<div class="feat"><div class="ic">${ICONS.phone}</div><h3>Opens the Amazon app</h3><p>iPhone and Android, from Instagram, TikTok, Facebook, Threads, Messenger, Snapchat, Pinterest and more. Falls back to the browser when the app is missing.</p></div>
<div class="feat"><div class="ic">${ICONS.shield}</div><h3>Attribution tags kept</h3><p>Every maas, aa_campaignid, aa_adgroupid, aa_creativeid, ref_ and tag parameter reaches Amazon untouched. We warn you when a link has no tag.</p></div>
<div class="feat"><div class="ic">${ICONS.cart}</div><h3>Any destination</h3><p>Product pages, Brand Store, search results, and one-tap add to cart. Turn any product link into an add-to-cart link with one checkbox.</p></div>
<div class="feat"><div class="ic">${ICONS.chart}</div><h3>Click analytics</h3><p>Clicks by day, by app, by device, by country and by referring site. See them next to your Amazon Attribution reports.</p></div>
<div class="feat"><div class="ic">${ICONS.edit}</div><h3>Edit without reposting</h3><p>Change where a link goes at any time. The short link stays the same in every ad and bio already published.</p></div>
<div class="feat"><div class="ic">${ICONS.globe}</div><h3>${Object.keys(MARKETPLACES).length} marketplaces</h3><p>US, Canada, Mexico, Brazil, UK, Germany, France, Italy, Spain, Netherlands, Japan, India, Australia and more.</p></div>
</div></div></section>

<section class="s alt" id="calculator"><div class="wrap">
<div class="s-head"><div class="kicker">Bonus calculator</div><h2>What is your traffic worth?</h2><p>The Brand Referral Bonus averages 10% of sales from external traffic. Move the slider.</p></div>
<div class="calc"><div class="in">
<label for="sales">Monthly Amazon sales from your external traffic</label>
<div class="val" id="salesv">$5,000</div>
<input type="range" id="sales" min="500" max="100000" step="500" value="5000">
<label for="rate">Bonus rate</label>
<select id="rate"><option value="0.10" selected>10% (average)</option><option value="0.05">5%</option><option value="0.15">15%</option></select>
<p class="small muted" style="margin-top:14px">The bonus rate depends on the product category. Check your rates on the Brand Referral Bonus page in Seller Central.</p>
</div><div class="out">
<p>Possible bonus per year</p><div class="big" id="bonus">$6,000</div>
<p style="margin-top:18px">${b} Pro costs <b>$${PLANS.pro.price * 12} per year</b>.</p>
<p id="ratio" style="font-size:18px;font-weight:700;opacity:1"></p>
<a class="btn" style="background:#fff;color:#1e1452;margin-top:8px" href="${user ? '/app' : '/signup'}" data-cta="${user ? 'open_workspace' : 'create_account'}" data-cta-loc="calculator">Start earning it</a>
</div></div>
<script>(function(){var s=document.getElementById('sales'),r=document.getElementById('rate');function f(n){return '$'+Math.round(n).toLocaleString('en-US')}
function u(){var v=+s.value,y=v*(+r.value)*12;document.getElementById('salesv').textContent=f(v);document.getElementById('bonus').textContent=f(y);document.getElementById('ratio').textContent='That is '+Math.round(y/${PLANS.pro.price * 12})+'x what you pay us.'}
s.addEventListener('input',u);r.addEventListener('change',u);u();})();</script>
</div></section>

<section class="s"><div class="wrap">
<div class="s-head"><div class="kicker">Compare</div><h2>Made for brands, priced for brands</h2><p>Most deep link tools are built for affiliates or charge per click. ${b} is built around Amazon Attribution and costs a flat $${PLANS.pro.price}.</p></div>
<div class="card scroll" style="padding:8px 8px;max-width:940px;margin:0 auto"><table class="cmp">
<tr><th></th><th class="us">${b}</th><th>Per-click link tools</th><th>Plain Amazon link</th></tr>
<tr><td>Opens the Amazon app from social apps</td><td class="us y">${ck}</td><td class="y">${ck}</td><td class="n">${ICONS.x}</td></tr>
<tr><td>Keeps Amazon Attribution tags</td><td class="us y">${ck}</td><td class="n">Varies</td><td class="y">${ck}</td></tr>
<tr><td>Warns when a link has no Attribution tag</td><td class="us y">${ck}</td><td class="n">Varies</td><td class="n">${ICONS.x}</td></tr>
<tr><td>Click stats by app, device and country</td><td class="us y">${ck}</td><td class="y">${ck}</td><td class="n">${ICONS.x}</td></tr>
<tr><td>Price for 10,000 clicks a month</td><td class="us"><b>$${PLANS.pro.price}</b></td><td>About $200 at $0.02 per click</td><td>Free</td></tr>
<tr><td>Free plan</td><td class="us">${fmt(PLANS.free.clickLimit)} clicks a month, forever</td><td>Often a trial only</td><td>n/a</td></tr>
</table></div></div></section>

<section class="s alt" id="pricing"><div class="wrap">
<div class="s-head"><div class="kicker">Pricing</div><h2>Simple pricing. Unlimited links on every plan.</h2><p>Start free. Upgrade when your traffic grows.</p></div>
${plansBlock(env, user)}</div></section>

<section class="s" id="faq"><div class="wrap">
<div class="s-head"><div class="kicker">FAQ</div><h2>Questions brands ask</h2></div>
${faqBlock(env)}</div></section>

<section class="s" style="padding-top:0"><div class="wrap"><div class="band">
<h2>Stop losing the bonus on social traffic</h2><p>Create your first deep link in two minutes. Free forever up to ${fmt(PLANS.free.clickLimit)} clicks a month.</p>
<a class="btn lg" href="${user ? '/app' : '/signup'}" data-cta="${user ? 'open_workspace' : 'create_account'}" data-cta-loc="bottom_band">${user ? 'Open your workspace' : 'Create free account'}</a></div></div></section>`;
  return siteLayout(env, {
    title: 'Amazon app deep links for the Brand Referral Bonus',
    description: `${brandName(env)} creates deep links that open the Amazon app from Instagram, TikTok and Facebook and keep your Amazon Attribution tags, so sales count toward your Brand Referral Bonus. Free up to ${fmt(PLANS.free.clickLimit)} clicks a month.`,
    path: '/', body, user,
  });
}

export function pricingPage(env, { user = false } = {}) {
  const body = `<section class="page-hero"><div class="wrap"><h1>Pricing</h1><p>Unlimited links on every plan. Start free, upgrade when you need more clicks.</p></div></section>
<section class="s" style="padding-top:20px"><div class="wrap">${plansBlock(env, user)}</div></section>
<section class="s alt"><div class="wrap"><div class="s-head"><h2>Billing questions</h2></div><div class="faq">
<details><summary>Do I need a credit card for Free?</summary><p>No. Create an account with your email and start creating links.</p></details>
<details><summary>How are clicks counted?</summary><p>We count visits by real people to your links. Link previews and bots are not counted. Counters reset on the 1st of each month (UTC).</p></details>
<details><summary>What if I go over ${fmt(PLANS.free.clickLimit)} clicks on Free?</summary><p>Your links keep working and we email you about Pro. At ${fmt(PLANS.free.pauseAt)} clicks in a month we tell you by email, and one day later we pause your links until you upgrade or the next month starts.</p></details>
<details><summary>How do I pay?</summary><p>By card through Stripe, a secure payment provider. You get a receipt every month and can update your card or cancel in your workspace.</p></details>
<details><summary>Can I cancel any time?</summary><p>Yes. Pro stays active until the end of the period you paid for, then your account moves to Free, with ${fmt(PLANS.free.clickLimit)} clicks a month. Your links stay.</p></details>
<details><summary>Do you offer refunds?</summary><p>If something does not work for you, write to us within 14 days of a payment and we will refund it.</p></details>
</div></div></section>`;
  return siteLayout(env, { title: 'Pricing', description: `Free forever up to ${fmt(PLANS.free.clickLimit)} clicks a month. Pro: unlimited clicks for $${PLANS.pro.price} a month.`, path: '/pricing', body, user });
}

export function guidePage(env, { user = false } = {}) {
  const b = esc(brandName(env));
  const body = `<section class="page-hero"><div class="wrap"><div class="kicker">Guide</div><h1>The Amazon Brand Referral Bonus, explained</h1><p>How brands earn a bonus on sales they drive from outside Amazon, and how to make sure social traffic counts.</p></div></section>
<section class="s" style="padding-top:20px"><div class="wrap"><div class="prose">
<h2>What is the Brand Referral Bonus?</h2>
<p>The Brand Referral Bonus is an Amazon program for sellers enrolled in <b>Amazon Brand Registry</b>. When you send shoppers to Amazon from outside Amazon (social media, paid ads, email, influencers, your website) and they buy your products, Amazon gives you a bonus, <b>on average 10% of the sale</b>, as a credit on your selling fees.</p>
<p>Amazon only knows a sale came from you if the shopper arrived through a link with an <b>Amazon Attribution</b> tag. The tag is a set of parameters at the end of the link, such as <span class="mono">maas</span>, <span class="mono">aa_campaignid</span>, <span class="mono">aa_adgroupid</span>, <span class="mono">aa_creativeid</span> and <span class="mono">ref_</span>.</p>
<h2>Why social traffic often misses the bonus</h2>
<p>On Instagram, TikTok, Facebook and most other apps, a tapped link opens inside the app's own browser. That browser is not signed in to Amazon, so the shopper has no Prime, no saved address and no saved card. Many leave before buying. Some link shorteners and redirect tools also drop or rewrite the Attribution parameters, so Amazon cannot credit the sale even when it happens.</p>
<h2>How to set it up</h2>
<ol>
<li><b>Enroll in the Brand Referral Bonus</b> in Seller Central. You need an active Brand Registry.</li>
<li><b>Create an Attribution tag</b> in Amazon Attribution for each channel you want to measure, for example one for Instagram ads and one per influencer. Copy the click-through URL Amazon gives you.</li>
<li><b>Paste it into ${b}.</b> We check that the tag is there and give you a short deep link.</li>
<li><b>Share the deep link</b> in your ads, bio, stories and creator posts. On phones it opens the Amazon app, signed in and ready to buy, with your tag passed through.</li>
<li><b>Check your Attribution reports</b> after a day or two. Clicks and purchases appear in Amazon Attribution. Amazon counts purchases made within 14 days of the click.</li>
</ol>
<h2>Tips from brands that do it well</h2>
<ul>
<li>Use a separate Attribution tag for every channel and every creator. You will see exactly who sends buyers.</li>
<li>Give each link a clear ending, like <span class="mono">${esc(publicHost(env))}/yourbrand/anna-tiktok</span>, so creators and your team know which link is which.</li>
<li>Try add-to-cart links for promotions. The shopper lands with your product already in the cart.</li>
<li>Test every new link on your own phone from inside Instagram or TikTok before the campaign starts.</li>
</ul>
<p style="margin-top:30px"><a class="btn lg" href="${user ? '/app' : '/signup'}" data-cta="${user ? 'open_workspace' : 'create_account'}" data-cta-loc="guide">Create your first deep link</a></p>
<p class="small muted" style="margin-top:30px">Program details, rates and eligibility are set by Amazon and can change. Always check the current terms in Seller Central.</p>
</div></div></section>`;
  return siteLayout(env, { title: 'Amazon Brand Referral Bonus guide', description: 'What the Amazon Brand Referral Bonus is, why social traffic often misses it, and how to set up Amazon Attribution links that count.', path: '/brand-referral-bonus', body, user });
}

function legalShell(env, title, path, inner) {
  const body = `<section class="page-hero"><div class="wrap"><h1>${esc(title)}</h1><p>Last updated: ${esc(path === '/terms' ? '29 December 2026' : env.LEGAL_UPDATED || '26 November 2026')}</p></div></section>
<section class="s" style="padding-top:10px"><div class="wrap"><div class="prose">${inner}</div></div></section>`;
  return siteLayout(env, { title, path, body });
}

function operator(env) {
  return esc(env.LEGAL_NAME || brandName(env));
}

function contact(env) {
  return env.SUPPORT_EMAIL ? `<a href="mailto:${esc(env.SUPPORT_EMAIL)}">${esc(env.SUPPORT_EMAIL)}</a>` : 'the contact address on this website';
}

export function termsPage(env) {
  const b = esc(brandName(env));
  return legalShell(env, 'Terms of Service', '/terms', `
<p>These terms apply to your use of ${b} (the "Service"), operated by ${operator(env)}. By creating an account you agree to them.</p>
<h2>1. The Service</h2><p>${b} lets you create short links that send visitors to Amazon pages you choose and, on mobile devices, try to open the Amazon app. ${b} is independent and not affiliated with Amazon. We do not control Amazon's apps, websites, Amazon Attribution or the Brand Referral Bonus program, and we cannot guarantee that Amazon credits any sale or pays any bonus.</p>
<h2>2. Your account</h2><p>You must give a valid email address and keep your password safe. You are responsible for everything done with your account. One account is for one brand or business.</p>
<h2>3. Acceptable use</h2><p>Links must point to Amazon pages. You may not use the Service for spam, misleading or illegal content, to hide where a link goes for harmful purposes, or in a way that breaks Amazon's rules or the rules of the platforms where you share links. We may pause links or accounts that break these rules.</p>
<h2>4. Plans and payment</h2><p>The Free plan includes ${fmt(PLANS.free.clickLimit)} clicks per month. If you go over, we may ask you to upgrade. If you pass ${fmt(PLANS.free.pauseAt)} clicks in a month on the Free plan, we email you, and at least one day later we may pause your links. They work again when you upgrade or when the next month starts. The Pro plan costs $${PLANS.pro.price} per month, billed in advance through Stripe, and includes unlimited clicks for normal business use. If an account's traffic is far above normal use, we will contact you before taking any action. You can cancel at any time; Pro stays active until the end of the paid period. We refund a payment on request within 14 days of it.</p>
<h2>5. Availability</h2><p>We work to keep the Service running at all times but do not promise it will be uninterrupted or error free. Amazon or app makers may change how their apps open links, which can change how links behave.</p>
<h2>6. Liability</h2><p>The Service is provided "as is". To the extent the law allows, our total liability to you is limited to the amount you paid us in the 12 months before the claim. We are not liable for lost sales, lost bonuses or indirect damages.</p>
<h2>7. Ending your account</h2><p>You can delete your account in Settings at any time. Your links then stop working. We may close accounts that break these terms.</p>
<h2>8. Changes</h2><p>We may update these terms. If a change is important we will email you before it takes effect.</p>
<h2>9. Contact</h2><p>Questions: ${contact(env)}.</p>`);
}

export function privacyPage(env) {
  const b = esc(brandName(env));
  return legalShell(env, 'Privacy Policy', '/privacy', `
<p>This policy explains what data ${b}, operated by ${operator(env)}, collects and why. We follow the EU General Data Protection Regulation (GDPR).</p>
<h2>Data about our customers</h2><ul>
<li><b>Account:</b> brand name, email address and a securely hashed password. Used to run your account and send service emails.</li>
<li><b>Links:</b> the Amazon links you add and the names you give them.</li>
<li><b>Billing:</b> payments are handled by Stripe. We store your Stripe customer and subscription IDs, never your card details.</li>
<li><b>Emails we send you:</b> when each email was sent, delivered, opened and its button clicked, so we can help you get started.</li></ul>
<h2>Data about people who click links</h2><p>When someone opens a ${b} link we record the time, the type of device (iPhone, Android or computer), the app it was opened from (for example Instagram), the country and the referring website. <b>We do not store IP addresses</b> and do not use tracking cookies on links. This data is shown to the link owner as statistics and deleted after about 13 months.</p>
<h2>Cookies</h2><p>We use one cookie to keep you signed in to your workspace. We do not use advertising cookies.</p>
<h2>Service providers</h2><ul><li>Cloudflare: hosting and database.</li><li>Stripe: payments.</li><li>Resend: sending emails.</li></ul>
<h2>Your rights</h2><p>You can see, correct, export or delete your data. You can delete your account and all its links and statistics in Settings, or write to ${contact(env)}. You may also complain to your data protection authority.</p>
<h2>Contact</h2><p>${contact(env)}</p>`);
}

export function sitemapXml(env) {
  const site = (env.PUBLIC_ORIGIN || 'https://go.gotracking.cc').replace(/\/+$/, '');
  const urls = ['/', '/pricing', '/brand-referral-bonus', ...SEO_PATHS, '/signup', '/terms', '/privacy'];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${site}${u}</loc></url>`).join('')}</urlset>`;
}
