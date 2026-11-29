// Shared look of the website, the client workspace and the owner page.

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function fmt(n) {
  return Number(n || 0).toLocaleString('en-US');
}

export function brandName(env) {
  return env.BRAND_NAME || 'GoTracking';
}

export function publicHost(env) {
  return (env.PUBLIC_ORIGIN || 'https://go.gotracking.cc').replace(/^https?:\/\//, '').replace(/\/+$/, '');
}

export const LOGO_SVG = '<svg viewBox="0 0 32 32" width="28" height="28" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#5b3df5"/><path d="M10.5 21.5l11-11M13 10.5h8.5V19" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export const FAVICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#5b3df5"/><path d="M10.5 21.5l11-11M13 10.5h8.5V19" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const I = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const ICONS = {
  home: I('<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>'),
  link: I('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  card: I('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/>'),
  gear: I('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  help: I('<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01"/>'),
  out: I('<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3"/>'),
  phone: I('<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>'),
  tag: I('<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>'),
  chart: I('<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 6-6"/>'),
  globe: I('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'),
  edit: I('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
  cart: I('<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.7 12.4a2 2 0 0 0 2 1.6h8.6a2 2 0 0 0 2-1.6L22 7H6"/>'),
  shield: I('<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>'),
  bolt: I('<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>'),
  qr: I('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/>'),
  check: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  x: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};

export const CSS_SITE = `
:root{--bg:#fff;--soft:#f6f7fb;--card:#fff;--ink:#0f1222;--muted:#5d6378;--line:#e6e8ef;--brand:#5b3df5;--brand-2:#7c5cff;--brand-ink:#fff;--brand-soft:#efebff;--amber:#f59e0b;--amber-soft:#fff6e5;--good:#12805c;--good-soft:#e7f6ef;--warn:#b45309;--bad:#c62828;--shadow:0 1px 2px rgba(16,18,34,.05),0 8px 24px rgba(16,18,34,.06)}
@media (prefers-color-scheme:dark){:root{--bg:#0c0d14;--soft:#12131c;--card:#171925;--ink:#eceef6;--muted:#9aa0b6;--line:#262a3b;--brand:#8b7bff;--brand-2:#a596ff;--brand-ink:#0c0d14;--brand-soft:#221d45;--amber:#fbbf24;--amber-soft:#2a210c;--good:#4cc38a;--good-soft:#0f2a1f;--warn:#fbbf24;--bad:#ff6b6b;--shadow:0 1px 2px rgba(0,0,0,.3),0 8px 24px rgba(0,0,0,.3)}}
*{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit}img,svg{max-width:100%}
h1,h2,h3{line-height:1.2;letter-spacing:-.02em;margin:0 0 10px}h1{font-size:28px}h2{font-size:20px}h3{font-size:16px}
p{margin:0 0 12px}.muted{color:var(--muted)}.small{font-size:13px}.center{text-align:center}
.wrap{max-width:1160px;margin:0 auto;padding:0 20px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;border:1px solid transparent;border-radius:10px;padding:10px 18px;font:inherit;font-weight:600;font-size:15px;cursor:pointer;text-decoration:none;background:var(--brand);color:var(--brand-ink);transition:transform .08s,box-shadow .15s,background .15s;white-space:nowrap}
.btn:hover{background:var(--brand-2)}.btn:active{transform:translateY(1px)}
.btn.lg{padding:14px 24px;font-size:16px;border-radius:12px}.btn.small{padding:6px 12px;font-size:13px;border-radius:8px}
.btn.ghost{background:transparent;border-color:var(--line);color:var(--ink)}.btn.ghost:hover{background:var(--soft)}
.btn.danger{background:transparent;border-color:var(--line);color:var(--bad)}.btn.block{width:100%}
label{display:block;font-weight:600;font-size:14px;margin:14px 0 6px}
input,select,textarea{width:100%;padding:11px 13px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);font:inherit;font-size:15px}
input:focus,select:focus,textarea:focus{outline:2px solid var(--brand);outline-offset:-1px;border-color:transparent}
input[type=checkbox]{width:auto;margin-right:8px;accent-color:var(--brand)}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:22px;margin-bottom:18px}
.row{display:flex;gap:14px;flex-wrap:wrap;align-items:flex-end}.row>*{flex:1 1 220px}.inline{display:inline}
table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:10px 8px;border-bottom:1px solid var(--line);vertical-align:top}th{color:var(--muted);font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.04em}
.scroll{overflow-x:auto}.badge{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:99px;font-size:12px;font-weight:600;background:var(--soft);border:1px solid var(--line);white-space:nowrap}
.badge.ok{background:var(--good-soft);border-color:transparent}.badge.brand{background:var(--brand-soft);color:var(--brand);border-color:transparent}
.ok{color:var(--good)}.warn{color:var(--warn)}.bad{color:var(--bad)}
.note{background:var(--amber-soft);border-radius:10px;padding:12px 14px;margin:12px 0}
.bar{height:10px;background:var(--soft);border:1px solid var(--line);border-radius:99px;overflow:hidden}.bar i{display:block;height:100%;background:var(--brand)}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;word-break:break-all}.trunc{max-width:340px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:16px}.grid>.card{margin:0}
.stat .k{display:block;color:var(--muted);font-size:13px}.stat b{display:block;font-size:26px;letter-spacing:-.02em}
.chart{display:flex;align-items:flex-end;gap:3px;height:130px}.chart div{flex:1;background:var(--brand);border-radius:3px 3px 0 0;min-height:2px;opacity:.85}.chart div:hover{opacity:1}
.flash{padding:12px 16px;border-radius:10px;margin-bottom:18px;background:var(--good-soft)}.flash.err{background:var(--amber-soft);color:var(--bad)}
.logo{display:inline-flex;align-items:center;gap:9px;font-weight:800;font-size:18px;text-decoration:none;letter-spacing:-.02em}

/* Website */
.nav{position:sticky;top:0;z-index:20;background:color-mix(in srgb,var(--bg) 88%,transparent);backdrop-filter:saturate(1.6) blur(10px);border-bottom:1px solid var(--line)}
.nav .wrap{display:flex;align-items:center;justify-content:space-between;height:64px;gap:16px}
.nav .links{display:flex;align-items:center;gap:26px}.nav .links a{text-decoration:none;color:var(--muted);font-weight:500;font-size:15px}.nav .links a:hover{color:var(--ink)}
.nav .act{display:flex;align-items:center;gap:10px}.nav .act a.login{text-decoration:none;font-weight:600;font-size:15px;padding:8px 10px}
.hero{padding:72px 0 56px;background:radial-gradient(900px 400px at 80% -10%,var(--brand-soft),transparent 70%)}
.hero .wrap{display:grid;grid-template-columns:1.1fr .9fr;gap:48px;align-items:center}
.eyebrow{display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;color:var(--brand);background:var(--brand-soft);padding:6px 12px;border-radius:99px;margin-bottom:18px}
.hero h1{font-size:54px;line-height:1.05;letter-spacing:-.035em;margin-bottom:20px}
.hero h1 em{font-style:normal;background:linear-gradient(90deg,var(--brand),#c2410c);-webkit-background-clip:text;background-clip:text;color:transparent}
.hero p.lead{font-size:19px;color:var(--muted);max-width:560px;margin-bottom:28px}
.hero .ctas{display:flex;gap:12px;flex-wrap:wrap}.trust{display:flex;gap:18px;flex-wrap:wrap;margin-top:22px;color:var(--muted);font-size:14px}.trust span{display:inline-flex;align-items:center;gap:6px}.trust svg{color:var(--good)}
.phone{width:300px;margin:0 auto;border-radius:42px;background:#0f1222;padding:12px;box-shadow:0 30px 60px rgba(16,18,34,.25)}
.phone .screen{background:#fff;color:#0f1222;border-radius:32px;overflow:hidden;min-height:560px;position:relative}
.phone .bar1{height:30px;display:flex;justify-content:center;align-items:center}.phone .bar1 i{width:90px;height:22px;background:#0f1222;border-radius:99px}
.ig{padding:10px 14px}.ig .who{display:flex;align-items:center;gap:8px;font-weight:600;font-size:13px}.ig .av{width:28px;height:28px;border-radius:50%;background:linear-gradient(45deg,#f59e0b,#db2777)}
.ig .img{height:200px;border-radius:12px;margin:10px 0;background:linear-gradient(135deg,#fde68a,#fca5a5 60%,#c4b5fd);display:flex;align-items:center;justify-content:center;font-size:54px}
.ig .cta{background:#eef2ff;border-radius:10px;padding:10px 12px;font-size:13px;display:flex;justify-content:space-between;align-items:center;font-weight:600}
.sheet{position:absolute;left:10px;right:10px;bottom:12px;background:#fff;border-radius:18px;box-shadow:0 10px 40px rgba(0,0,0,.25);padding:16px;font-size:13px;animation:up .6s ease-out .4s both}
.sheet .t{font-weight:700;font-size:15px;margin-bottom:4px}.sheet .u{font-family:ui-monospace,Menlo,monospace;font-size:11px;color:#5d6378;word-break:break-all}
.sheet .open{margin-top:12px;background:#5b3df5;color:#fff;border-radius:10px;padding:10px;text-align:center;font-weight:700}
.sheet .tags{display:flex;gap:6px;flex-wrap:wrap;margin-top:10px}.sheet .tags span{background:#e7f6ef;color:#12805c;border-radius:99px;padding:2px 8px;font-size:11px;font-weight:700}
@keyframes up{from{transform:translateY(30px);opacity:0}to{transform:none;opacity:1}}
.partner{padding:0 0 8px}.pbox{display:flex;align-items:center;gap:22px;justify-content:center;text-align:left;border:2px solid var(--brand);background:var(--brand-soft);border-radius:20px;padding:26px 30px;max-width:980px;margin:0 auto}.pbox svg{width:56px;height:56px;color:var(--brand);flex:none}.pt{font-size:38px;font-weight:800;letter-spacing:-.03em;line-height:1.1;text-transform:uppercase}.ps{color:var(--muted);margin-top:6px;font-size:16px}
@media (max-width:640px){.pbox{flex-direction:column;text-align:center;padding:22px}.pt{font-size:26px}}
section.s{padding:84px 0}section.s.alt{background:var(--soft)}
.s-head{max-width:720px;margin:0 auto 46px;text-align:center}.s-head h2{font-size:38px;letter-spacing:-.03em}.s-head p{font-size:18px;color:var(--muted)}
.kicker{font-size:13px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--brand);margin-bottom:10px}
.cols3{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}.cols2{display:grid;grid-template-columns:repeat(2,1fr);gap:20px}
.feat{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:26px;box-shadow:var(--shadow)}
.feat .ic{width:44px;height:44px;border-radius:12px;background:var(--brand-soft);color:var(--brand);display:flex;align-items:center;justify-content:center;margin-bottom:16px}
.feat.pain .ic{background:var(--amber-soft);color:var(--warn)}.feat h3{font-size:18px}.feat p{color:var(--muted);margin:0}
.flow{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;counter-reset:f}
.flow .st{position:relative;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:26px 26px 26px}
.flow .st:before{counter-increment:f;content:counter(f);display:flex;width:34px;height:34px;border-radius:50%;background:var(--brand);color:var(--brand-ink);font-weight:800;align-items:center;justify-content:center;margin-bottom:14px}
.flow .st p{color:var(--muted);margin:0}.flow .mono{display:block;margin-top:10px;background:var(--soft);padding:8px 10px;border-radius:8px}
.calc{display:grid;grid-template-columns:1fr 1fr;gap:0;background:var(--card);border:1px solid var(--line);border-radius:20px;overflow:hidden;box-shadow:var(--shadow);max-width:900px;margin:0 auto}
.calc .in{padding:34px}.calc .out{padding:34px;background:linear-gradient(160deg,var(--brand),#3b21c9);color:#fff}
.calc input[type=range]{padding:0;border:0;accent-color:var(--brand);background:transparent}
.calc .big{font-size:52px;font-weight:800;letter-spacing:-.03em;line-height:1.1}.calc .out p{opacity:.85}.calc .val{font-size:22px;font-weight:700}
.cmp th,.cmp td{padding:14px 12px;font-size:15px}.cmp td:not(:first-child),.cmp th:not(:first-child){text-align:center}.cmp .us{background:var(--brand-soft)}.cmp th.us{color:var(--brand)}
.cmp .y{color:var(--good)}.cmp .n{color:var(--muted)}
.plans{display:grid;grid-template-columns:repeat(2,minmax(0,380px));gap:22px;justify-content:center}
.plan{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:30px;display:flex;flex-direction:column;box-shadow:var(--shadow)}
.plan.featured{border:2px solid var(--brand);position:relative}.plan.featured .pop{position:absolute;top:-13px;left:30px;background:var(--brand);color:var(--brand-ink);font-size:12px;font-weight:700;padding:4px 12px;border-radius:99px}
.plan .price{font-size:48px;font-weight:800;letter-spacing:-.03em}.plan .price span{font-size:16px;font-weight:500;color:var(--muted)}
.plan ul{list-style:none;padding:0;margin:20px 0 26px;flex:1}.plan li{display:flex;gap:10px;margin:10px 0}.plan li svg{color:var(--good);flex:none;margin-top:3px}
.faq{max-width:780px;margin:0 auto}.faq details{border-bottom:1px solid var(--line);padding:18px 0}.faq summary{cursor:pointer;font-weight:600;font-size:17px;list-style:none;display:flex;justify-content:space-between;gap:16px}
.faq summary::-webkit-details-marker{display:none}.faq summary:after{content:'+';font-size:22px;color:var(--muted);line-height:1}.faq details[open] summary:after{content:'\\2212'}.faq details p{color:var(--muted);margin:12px 0 0}
.band{background:linear-gradient(135deg,#1e1452,#5b3df5);color:#fff;border-radius:24px;padding:56px 40px;text-align:center}.band h2{font-size:36px}.band p{opacity:.85;font-size:18px;max-width:600px;margin:0 auto 26px}
.band .btn{background:#fff;color:#1e1452}.band .btn:hover{background:#efebff}
.demo{display:grid;grid-template-columns:240px 1fr;gap:40px;align-items:center;background:var(--card);border:2px solid var(--brand);border-radius:24px;padding:36px;max-width:980px;margin:0 auto;box-shadow:var(--shadow)}.demo h2{font-size:32px;letter-spacing:-.03em;margin:6px 0 12px}.demo p{color:var(--muted)}.demo-qr{background:#fff;border-radius:16px;padding:12px}.demo-qr svg{display:block;width:100%;height:auto}.demo-btn{display:none}
@media (max-width:760px){.demo{grid-template-columns:1fr;padding:24px;text-align:center}.demo-qr{display:none}.demo-btn{display:block}.demo h2{font-size:26px}}
.prose{max-width:760px;margin:0 auto}.prose h2{font-size:26px;margin-top:40px}.prose h3{margin-top:26px}.prose p,.prose li{color:var(--muted);font-size:17px}.prose li{margin:6px 0}.prose b{color:var(--ink)}
.page-hero{padding:64px 0 30px;text-align:center}.page-hero h1{font-size:46px;letter-spacing:-.035em}.page-hero p{font-size:19px;color:var(--muted);max-width:640px;margin:0 auto}
footer.site{border-top:1px solid var(--line);padding:56px 0 40px;margin-top:40px;color:var(--muted);font-size:14px}
footer.site .cols{display:grid;grid-template-columns:2fr 1fr 1fr 1fr;gap:30px}footer.site h4{color:var(--ink);font-size:14px;margin:0 0 12px}footer.site a{display:block;text-decoration:none;margin:7px 0}footer.site a:hover{color:var(--ink)}
footer.site .legal{border-top:1px solid var(--line);margin-top:36px;padding-top:20px;font-size:13px}
.auth{min-height:calc(100vh - 64px);display:flex;align-items:flex-start;justify-content:center;padding:48px 16px;background:radial-gradient(800px 360px at 50% -10%,var(--brand-soft),transparent 70%)}
.auth .card{width:100%;max-width:440px;box-shadow:var(--shadow);padding:30px}
.menu-btn{display:none}
@media (max-width:960px){.hero .wrap{grid-template-columns:1fr}.hero h1{font-size:42px}.cols3,.flow{grid-template-columns:1fr}.cols2{grid-template-columns:1fr}.calc{grid-template-columns:1fr}footer.site .cols{grid-template-columns:1fr 1fr}.nav .links{display:none}}
@media (max-width:640px){.hero{padding:44px 0 36px}.hero h1{font-size:34px}.hero p.lead{font-size:17px}.s-head h2,.page-hero h1{font-size:30px}section.s{padding:56px 0}.plans{grid-template-columns:1fr}.band{padding:40px 22px}.band h2{font-size:28px}.nav .act a.login{display:none}.phone{width:270px}.calc .in,.calc .out{padding:24px}.calc .big{font-size:42px}.trunc{max-width:160px}}

/* Workspace */
.app{display:grid;grid-template-columns:248px 1fr;min-height:100vh;background:linear-gradient(90deg,var(--card) 247px,var(--line) 247px,var(--line) 248px,var(--soft) 248px)}
.side{background:var(--card);border-right:1px solid var(--line);padding:18px 14px;display:flex;flex-direction:column;position:sticky;top:0;height:100vh}
.side .logo{padding:4px 8px 18px}
.ws{border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin-bottom:16px}.ws b{display:block;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.side nav a,.side nav button{display:flex;align-items:center;gap:11px;padding:9px 10px;border-radius:9px;text-decoration:none;color:var(--muted);font-weight:500;font-size:15px;margin:2px 0;border:0;background:none;width:100%;font:inherit;cursor:pointer}
.side nav a:hover,.side nav button:hover{background:var(--soft);color:var(--ink)}.side nav a.on{background:var(--brand-soft);color:var(--brand);font-weight:600}
.side .bottom{margin-top:auto}.side .up{background:var(--brand-soft);border-radius:12px;padding:14px;margin-bottom:12px;font-size:14px}
.main{padding:30px 34px 60px;max-width:1120px;width:100%}
.ph{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin-bottom:22px}.ph h1{margin:0}.ph p{margin:4px 0 0}
.mtop{display:none}
.todo{list-style:none;padding:0;margin:0}.todo li{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-bottom:1px solid var(--line)}.todo li:last-child{border:0}
.todo .dot{flex:none;width:24px;height:24px;border-radius:50%;border:2px solid var(--line);display:flex;align-items:center;justify-content:center;color:#fff}.todo .done .dot{background:var(--good);border-color:var(--good)}.todo .done b{text-decoration:line-through;color:var(--muted)}
.newlink{border:2px solid var(--brand);background:var(--brand-soft)}
.qr{background:#fff;padding:12px;border-radius:12px;display:inline-block;line-height:0}
@media (max-width:860px){.app{grid-template-columns:1fr;background:var(--soft)}.side{display:none;position:fixed;inset:0;z-index:30;height:auto;width:270px;box-shadow:var(--shadow)}.side.open{display:flex}
.mtop{display:flex;align-items:center;justify-content:space-between;padding:12px 16px;background:var(--card);border-bottom:1px solid var(--line);position:sticky;top:0;z-index:20}.main{padding:20px 16px 60px}}
`;

const FONT = '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">';

const COMMON_JS = `<script>
document.addEventListener('click',function(e){var b=e.target.closest('[data-copy]');if(!b)return;e.preventDefault();navigator.clipboard.writeText(b.getAttribute('data-copy')).then(function(){var t=b.textContent;b.textContent='Copied';setTimeout(function(){b.textContent=t},1200)})});
document.addEventListener('click',function(e){var c=e.target.closest('[data-cta]');if(!c)return;window.dataLayer=window.dataLayer||[];window.dataLayer.push({event:'cta_click',cta_name:c.getAttribute('data-cta'),cta_location:c.getAttribute('data-cta-loc')||'',cta_url:c.getAttribute('href')||''});});
(function(){try{var q=new URLSearchParams(location.search),ev=q.get('ev');if(ev!=='sign_up'&&ev!=='purchase')return;window.dataLayer=window.dataLayer||[];window.dataLayer.push(ev==='purchase'?{event:'purchase',value:10,currency:'USD',plan:'pro'}:{event:'sign_up',method:'email'});q.delete('ev');history.replaceState(null,'',location.pathname+(q.toString()?'?'+q:'')+location.hash);}catch(e){}})();
document.addEventListener('submit',function(e){var m=e.target.getAttribute('data-confirm');if(m&&!confirm(m))e.preventDefault();});
</script>`;

// Google Tag Manager (container id from the GTM_ID var). Added to every HTML page of the site and
// workspace, but not to the deep link redirect page, which must stay as fast as possible.
function gtmHead(env) {
  const id = /^GTM-[A-Z0-9]+$/.test(env.GTM_ID || '') ? env.GTM_ID : '';
  return id ? `<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer','${id}');</script>` : '';
}
function gtmBody(env) {
  const id = /^GTM-[A-Z0-9]+$/.test(env.GTM_ID || '') ? env.GTM_ID : '';
  return id ? `<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${id}" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>` : '';
}

function head(env, { title, description, path = '/', noindex = false }) {
  const b = brandName(env);
  const site = (env.PUBLIC_ORIGIN || 'https://go.gotracking.cc').replace(/\/+$/, '');
  const full = title ? `${title} | ${b}` : b;
  const desc = description || `${b} creates deep links that open the Amazon app and keep your Amazon Attribution tags, so sales from social traffic count toward the Brand Referral Bonus.`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">${gtmHead(env)}
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(full)}</title><meta name="description" content="${esc(desc)}">
${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(site + path)}">`}
<meta property="og:type" content="website"><meta property="og:title" content="${esc(full)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(site + path)}">
<meta name="twitter:card" content="summary"><meta name="theme-color" content="#5b3df5">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">${FONT}
<style>${CSS_SITE}</style></head>`;
}

function siteNav(env, user) {
  const b = esc(brandName(env));
  const act = user
    ? '<a class="btn" href="/app" data-cta="open_workspace" data-cta-loc="header">Open workspace</a>'
    : '<a class="login" href="/login" data-cta="log_in" data-cta-loc="header">Log in</a><a class="btn" href="/signup" data-cta="start_free" data-cta-loc="header">Start free</a>';
  return `<header class="nav"><div class="wrap"><a class="logo" href="/">${LOGO_SVG}${b}</a>
<nav class="links"><a href="/#how">How it works</a><a href="/#features">Features</a><a href="/pricing">Pricing</a><a href="/brand-referral-bonus">Brand Referral Bonus</a></nav>
<div class="act">${act}</div></div></header>`;
}

function siteFooter(env) {
  const b = esc(brandName(env));
  const support = env.SUPPORT_EMAIL ? `<a href="mailto:${esc(env.SUPPORT_EMAIL)}">${esc(env.SUPPORT_EMAIL)}</a>` : '';
  return `<footer class="site"><div class="wrap"><div class="cols">
<div><a class="logo" href="/">${LOGO_SVG}${b}</a><p style="margin-top:12px;max-width:320px">Deep links for Amazon brands. Open the Amazon app, keep your Attribution tags, earn your Brand Referral Bonus.</p></div>
<div><h4>Product</h4><a href="/#how">How it works</a><a href="/#features">Features</a><a href="/pricing">Pricing</a><a href="/signup" data-cta="create_account" data-cta-loc="footer">Create account</a></div>
<div><h4>Resources</h4><a href="/brand-referral-bonus">Brand Referral Bonus guide</a><a href="/amazon-deep-link-instagram">Deep links for Instagram</a><a href="/amazon-deep-link-tiktok">Deep links for TikTok</a><a href="/urlgenius-alternative">URLgenius alternative</a><a href="/#faq">FAQ</a>${support}</div>
<div><h4>Company</h4><a href="${esc(env.TERMS_URL || '/terms')}">Terms of Service</a><a href="${esc(env.PRIVACY_URL || '/privacy')}">Privacy Policy</a><a href="/login">Log in</a></div>
</div><div class="legal">&copy; ${new Date().getUTCFullYear()} ${b}. ${b} is an Amazon Ads partner. We are an independent service provider and are not affiliated with or endorsed by Amazon. Amazon, Amazon Ads, and all related logos are trademarks of Amazon.com, Inc., or its affiliates.</div></div></footer>`;
}

// Public marketing pages.
export function siteLayout(env, { title, description, path, body, user = false, noindex = false }) {
  return `${head(env, { title, description, path, noindex })}<body>${gtmBody(env)}${siteNav(env, user)}<main>${body}</main>${siteFooter(env)}${COMMON_JS}</body></html>`;
}

// Login, signup, messages and the owner page: logo bar and one centered column.
export function plainLayout(env, title, body, { nav = '', wide = false } = {}) {
  const b = esc(brandName(env));
  const inner = wide ? `<div class="wrap" style="padding-top:28px;padding-bottom:60px">${body}</div>` : `<div class="auth"><div style="width:100%;max-width:${wide ? 1100 : 460}px">${body}</div></div>`;
  return `${head(env, { title, noindex: true })}<body>${gtmBody(env)}
<header class="nav"><div class="wrap"><a class="logo" href="/">${LOGO_SVG}${b}</a><div class="act">${nav}</div></div></header>
<main>${inner}</main>${COMMON_JS}</body></html>`;
}

// The signed-in client workspace: sidebar plus page.
export function appLayout(env, { title, active, account, body, plans }) {
  const b = esc(brandName(env));
  const item = (key, href, icon, text) => `<a href="${href}" class="${active === key ? 'on' : ''}">${ICONS[icon]}${text}</a>`;
  const isPro = account.plan === 'pro';
  const up = isPro ? '' : `<div class="up"><b>Go unlimited</b><p class="small muted" style="margin:4px 0 10px">Pro: unlimited clicks for $${plans.pro.price}/month.</p><a class="btn small block" href="/app/billing" data-cta="upgrade_pro" data-cta-loc="workspace_sidebar">Upgrade to Pro</a></div>`;
  return `${head(env, { title, noindex: true })}<body>${gtmBody(env)}
<div class="mtop"><a class="logo" href="/app">${LOGO_SVG}${b}</a><button class="btn ghost small" onclick="document.querySelector('.side').classList.toggle('open')">Menu</button></div>
<div class="app"><aside class="side"><a class="logo" href="/app">${LOGO_SVG}${b}</a>
<div class="ws"><span class="small muted">Workspace</span><b>${esc(account.name)}</b><span class="badge ${isPro ? 'brand' : ''}" style="margin-top:6px">${isPro ? 'Pro plan' : 'Free plan'}</span></div>
<nav>${item('overview', '/app', 'home', 'Overview')}${item('links', '/app/links', 'link', 'Links')}${item('billing', '/app/billing', 'card', 'Plan and billing')}${item('settings', '/app/settings', 'gear', 'Settings')}${item('help', '/app/help', 'help', 'Help and setup guide')}</nav>
<div class="bottom">${up}<nav><form method="post" action="/logout"><button type="submit">${ICONS.out}Log out</button></form></nav></div></aside>
<main class="main">${body}</main></div>${COMMON_JS}</body></html>`;
}
