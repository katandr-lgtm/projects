# GoTracking App Links

Сервис диплинков для продавцов Amazon, который продаётся по подписке. Клиент вставляет свою ссылку Amazon Attribution и получает короткую ссылку вида `https://go.gotracking.cc/acme/summer`. На телефоне она открывает приложение Amazon, на компьютере сайт Amazon. Все параметры Attribution (`maas`, `aa_campaignid`, `aa_adgroupid`, `aa_creativeid`, `ref_`, `tag`) передаются без изменений, поэтому продажа засчитывается в Brand Referral Bonus.

Сервис состоит из нескольких файлов: `worker.js` (ссылки, кабинет клиента, оплата, страница владельца), `site.js` (публичный сайт: главная, Pricing, гайд по Brand Referral Bonus, Terms, Privacy), `ui.js` (дизайн и шаблоны страниц), `config.js` (тарифы и маркетплейсы), `emails.js` (тексты писем клиентам). Это один Cloudflare Worker и база D1, выкладывается командой `npx wrangler deploy` (вставлять код вручную в дашборд больше нельзя, файлов несколько). Оплата идёт через Stripe, письма через Resend. Старый worker `amazon-links` для Rinfit этот сервис не трогает.

## Тарифы

| План | Цена | Клики | Что происходит при превышении |
|---|---|---|---|
| Free | $0, навсегда | 1 000 в месяц | Ссылки работают. При 800 кликах клиент получает письмо, при 1 000 и 2 000 ещё по одному с просьбой перейти на Pro. При 3 000, 4 000 и 4 500 приходит предупреждение о паузе, при 5 000 ссылки сразу ставятся на паузу и уходит письмо об этом. Пока ссылки на паузе, клиент получает ещё 4 письма: через 1, 2, 3 и 10 дней. Отписавшийся клиент не получает ничего из этой цепочки, а его ссылки ставятся на паузу без письма. Ссылки включаются сразу после перехода на Pro или 1-го числа, на `/owner` их можно включить кнопкой Turn links back on. Пороги: `PLANS.free` в config.js. При 1 000 вы тоже получаете письмо на OWNER_EMAIL. Каждое письмо уходит раз в месяц. Если у клиента от 1 000 до 3 000 кликов, он продолжает пользоваться ссылками и не перешёл на Pro, ежедневная проверка (cron) шлёт ему следующее письмо из 7 разных текстов, раз в `followUpEveryDays` дней (worker.js, CONFIG). Больше одного письма про Pro в день клиент не получает, а в каждом таком письме есть ссылка «Unsubscribe». Отписавшийся клиент больше не получает писем про Pro, только письма об аккаунте. |
| Pro | $10 в месяц | «Unlimited», внутри fair use лимит 200 000 | Ссылки работают. Письмо приходит только вам. Клиент на Pro не получает никаких писем, кроме одного: если оплата не прошла. |

Ссылок можно создавать сколько угодно на обоих планах. Цены и лимиты задаются в `PLANS` в начале `worker.js`.

## Что умеет

- Направления: товар (`/dp/ASIN`), Brand Store (`/stores/...`), поиск (`/s?k=...`), корзина (`/gp/aws/cart/add.html`). Галочка «Open as add to cart» превращает ссылку на товар в ссылку добавления в корзину и сохраняет теги.
- 22 маркетплейса: .com, .ca, .com.mx, .com.br, .co.uk, .de, .fr, .it, .es, .nl, .se, .pl, .com.be, .com.tr, .ie, .ae, .sa, .eg, .in, .co.jp, .sg, .com.au. Короткие ссылки amzn.to тоже принимаются, сервис сам раскрывает их в полную ссылку.
- iPhone: открывается `com.amazon.mobile.shopping.web://...`, а если приложения нет, через 2 секунды та же ссылка открывается в браузере. Android: `intent://...` с пакетом приложения Amazon и запасной ссылкой в браузер. Компьютер: сразу редирект 302 на Amazon.
- Боты и превью ссылок (Facebook, WhatsApp, Telegram и другие) получают страницу превью, такие клики не считаются.
- В дашборде есть значок «Attribution ✓» или предупреждение «No Attribution tag». Можно поменять, куда ведёт ссылка, не меняя саму короткую ссылку.
- Статистика за 30 дней: по дням, по приложениям (Instagram, TikTok, Facebook...), по устройствам, по странам и по сайтам-источникам.
- Страница `/owner`: все клиенты, клики за месяц, MRR, какие письма отправлены (и ошибки отправки), кто смотрел тариф, нажимал Upgrade to Pro и оплатил. Можно поставить клиента на паузу или выдать Pro вручную без оплаты.

## Адреса

Публичный сайт: `/` главная (проблема, как работает, возможности, калькулятор бонуса, сравнение, цены, FAQ) · `/pricing` · `/brand-referral-bonus` гайд · `/terms` · `/privacy` · `/sitemap.xml`.

Вход: `/signup` `/login` `/forgot` `/reset`.

Кабинет клиента: `/app` Overview (статистика за 30 дней, чек-лист для новичка) · `/app/links` создание и список ссылок, поиск, экспорт CSV · `/app/links/<id>` статистика, QR код, редактирование · `/app/billing` тариф и оплата · `/app/settings` имя, email, пароль, удаление аккаунта · `/app/help` инструкция.

Остальное: `/owner` ваша страница · `/<клиент>/<код>` ссылки · `/stripe/webhook` для Stripe.

## Установка

Нужен тариф Cloudflare Workers Paid ($5 в месяц): на бесплатном тарифе не хватает процессорного времени, чтобы хешировать пароли.

1. **Worker.** В Cloudflare откройте Workers & Pages, затем Create, Start with Hello World. Назовите worker `app-links-saas`, нажмите Deploy, потом Edit code. Вставьте весь `worker.js` и снова нажмите Deploy.
2. **База.** Storage & Databases, D1, Create, имя `app-links-saas`. Таблицы создадутся сами.
3. **Привязка базы.** В worker откройте Bindings, Add binding, D1 database. Variable name `DB`, база `app-links-saas`.
4. **Домен.** Settings, Domains & Routes, Add, Custom domain: `go.gotracking.cc`.
5. **Cron (по желанию).** Settings, Triggers, Cron: `0 9 * * *`. Раз в день удаляет клики старше 400 дней.
6. **Переменные.** Settings, Variables and Secrets:

| Имя | Тип | Значение |
|---|---|---|
| APP_SECRET | Secret | Длинная случайная строка, 40 и больше символов. Потом её не меняйте, иначе все клиенты разлогинятся. |
| OWNER_PASSWORD | Secret | Пароль для `/owner` |
| OWNER_EMAIL | Text | Сюда приходят письма о регистрациях, оплатах и превышении лимитов |
| PUBLIC_ORIGIN | Text | `https://go.gotracking.cc` |
| BRAND_NAME | Text | `GoTracking` |
| STRIPE_SECRET_KEY | Secret | `sk_test_...`, потом `sk_live_...` |
| STRIPE_WEBHOOK_SECRET | Secret | `whsec_...` |
| STRIPE_PRICE_PRO | Text | `price_...` от продукта Pro за $10 в месяц |
| RESEND_API_KEY | Secret | `re_...` |
| RESEND_WEBHOOK_SECRET | Secret | `whsec_...` из Resend, Webhooks. Адрес `https://go.gotracking.cc/resend/webhook`, события `email.delivered`, `email.bounced`, `email.complained`. Без него на `/owner` не видно, доставлено ли письмо (открытия и клики видны и так) |
| EMAIL_FROM | Text | `GoTracking <support@gotracking.cc>` |
| FIRST_LINK_VIDEO_URL | Text | Видео о создании первой ссылки для письма-напоминания. Если пусто, строки про видео в письме нет. |
| SUPPORT_EMAIL | Text | Адрес поддержки, показывается на сайте и в кабинете |
| LEGAL_NAME | Text | Название вашей компании или ИП для Terms и Privacy |
| TERMS_URL, PRIVACY_URL | Text | Необязательно. Если не заданы, используются встроенные страницы `/terms` и `/privacy` (это черновики, их нужно проверить). |

7. **Stripe.** Создайте один продукт Pro с ежемесячной ценой $10 и скопируйте его Price ID. Webhook: `https://go.gotracking.cc/stripe/webhook`, события `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`. В Customer portal разрешите обновлять карту и отменять подписку.
8. **Resend.** Подтвердите домен `gotracking.cc` и создайте API ключ.

Пока Stripe и Resend не настроены, сервис работает: кнопки оплаты скрыты, письма не отправляются, а на `/owner` висит предупреждение.

## Проверка перед запуском

На реальных телефонах:

- [ ] iPhone, ссылка в Instagram DM: появляется «Open in Amazon?», открывается приложение, нужный товар.
- [ ] Android, ссылка в TikTok или Instagram: открывается приложение Amazon.
- [ ] Телефон без приложения Amazon: открывается сайт Amazon.
- [ ] **Главное:** через 1 или 2 дня в отчёте Amazon Attribution видны клики (Click-throughs) по этой ссылке. Так мы проверим, что Attribution засчитывает переходы через приложение.

## Разработка

```bash
npm install
npx wrangler dev --local      # http://localhost:8787, секреты для разработки лежат в .dev.vars
npm test                      # unit-тесты: разбор ссылок, диплинки, подпись Stripe
node test/e2e.mjs             # полный сценарий против wrangler dev
```

Для `.dev.vars` нужны `APP_SECRET`, `OWNER_PASSWORD=owner-test`, `PUBLIC_ORIGIN=http://localhost:8787` и `STRIPE_WEBHOOK_SECRET=whsec_test_local`.
