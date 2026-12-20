# IMPLEMENTATION_PLAN — предпроектные этапы Twitch Badges Tracker

Дата актуализации: 19 декабря 2026 г. Этот документ описывает возможные этапы только после снятия блокирующих вопросов. Он не является разрешением начинать разработку. Цель остаётся автоматическим обнаружением и получением бесплатных глобальных значков за просмотр; discovery-only tracker не считается выполнением этой цели.

## Условия входа

До первого коммита, относящегося к продукту, должны быть решены оба блокера:

1. Выбран публичный campaign source (первый кандидат — Drops Alerts `/badges`/`rewards` и сверка по Badge Database/официальным публикациям), изучены его опубликованные условия/лимиты и подтверждена допустимость именно требуемого чтения/кэширования. Неизвестный upstream provenance остаётся явно маркированным риском; StreamDatabase не является требованием.
2. Twitch подтвердил официальный, документированный и разрешённый для личного сценария browserless механизм просмотра, получения progress и награды. OAuth само по себе такого разрешения не даёт.

Если любой блокер не снимается, остановить план полного проекта. Не заменять browserless automation ручным открытием Twitch, браузерным autoplay, scraping, private GraphQL, скрытым player или ручным вводом. Discovery-only бот может быть отдельным изменением цели и требует явного решения владельца проекта.

## Этапы после снятия блокеров

### Этап 0 — подтверждение источников и допустимости (предварительное исследование)

- Проверить документацию Drops Alerts API, актуальные лимиты/ETag, условия использования и точную схему `/badges` и `/rewards`; сопоставить выборку с Badge Database ICS/pages, BadgeNotify и официальными Twitch announcements. Не обращаться к владельцу StreamDatabase и не делать его API зависимостью.
- У Twitch получить точный ответ/документацию о допустимом способе unattended browserless viewing, user progress/eligibility, получении глобального badge и применимых OAuth scopes.
- Зафиксировать точный критерий категории: free, глобальный scope, просмотр как objective, active campaign; исключить Creator Badge Drops, игровые Drops и обычные badge definitions без campaign.
- Выход: ссылки/разрешения, проверяемые acceptance criteria или решение остановиться.

### Этап 1 — границы данных и безопасный дизайн

- Описать provenance и confidence каждого campaign field, состояния unknown и устаревшие сведения.
- Утвердить минимальные данные, allowlist Telegram user ID, retention, disconnect/revoke и удаление данных.
- Выбрать OAuth flow только если официальный mechanism требует user authorization; запросить минимальные scopes после проверки app type/callback и consent.
- Выход: обновлённые документы и одобряемая схема хранения, без кода.

### Этап 2 — каталожный прототип (только definitions)

- После отдельного разрешения на реализацию прочитать Helix global badge definitions app-token способом.
- Сохранять минимальный snapshot, сравнивать версии/изменения, соблюдать rate limit и дедупликацию.
- Прототип не утверждает, что новая definition — новая кампания/бесплатная/view-eligible награда.

### Этап 3 — campaign data adapter

- Реализовать только документированный/разрешённый источник кампаний, маппинг badges к campaign entries, валидаторы дат/scope/objective/channels и fail-closed unknown.
- Сверять выборку независимых источников с официальными Twitch announcements/help вручную; StreamDatabase может быть только необязательной визуальной справкой, не импортируемым источником.
- Не выпускать активные рекомендации, если необходимые признаки не подтверждены.

### Этап 4 — candidate stream detection

- Если источник кампании гарантированно задаёт участвующие channels/category, проверять текущий live state через разрешённый Helix endpoint.
- Добавить Telegram уведомление с ясным статусом «эфир найден», не обещая eligibility/progress.
- Учесть polling interval, request budget, rate limits, ошибки, изменение канала/категории и дедупликацию.

### Этап 5 — официально разрешённый acquisition path

- Разрабатывать только после успешного этапа 0: использовать исключительно механизм, явно документированный Twitch для получения зрительского прогресса/награды в таком клиенте.
- Не реализовывать видео playback, если Twitch не предоставляет и отдельно не разрешает такой режим.
- Проверять progress/eligibility/award только по официальному подтверждённому сигналу; при пропуске/неопределённости сохранять unknown.
- Если такого механизма нет, пометить целевую функцию как нереализуемую и не продолжать этот этап.

### Этап 6 — личный Telegram интерфейс и эксплуатация

- Принимать доступ только для allowlisted Telegram user ID.
- Настроить уведомления, pause/quiet hours, удаление данных, disconnect/revoke при наличии Twitch OAuth, безопасные логи и резервные копии.
- SQLite как начальная СУБД. Windows 11 — primary runtime; VPS optional после измерений.

## Зависимости этапов

Этап 0 (обязательный) → Этап 1 → Этап 2 (definitions) → Этап 3 (campaigns) → Этап 4 (candidate streams) → Этап 5 (acquisition, только при официальной поддержке) → Этап 6 (production hardening).

Telegram allowlist/UI может разрабатываться только после явного решения начать отдельную discovery-only версию либо снятия блокеров основного продукта. Сейчас пользователь просил только исследование/проектирование; разработка не начиналась.

## Не входит в план

- Creator Badge Drops, игровые Drops, подписки, покупки, обычные платные badges.
- Watch Streaks, Channel Points, rewards farming, badge equip/rotation.
- Scraping Twitch/StreamDatabase страниц, private GraphQL, undocumented Twitch endpoints, CAPTCHA обход, fake viewership, autoplay, hidden playback, auto-claim.
- Хранение/использование Twitch токенов оригинального @BadgesApp.

## Риски и контрольные точки

- Drops Alerts, Badge Database и BadgeNotify — сторонние источники; их опубликованные schema/обновления позволяют исследовать campaign candidates, но provenance/полнота/условия повторного использования различаются и не гарантируются Twitch. Подключать только после проверки условий и fail-closed unknown; StreamDatabase не требуется.
- Helix Chat Badges — каталог definitions, не список campaigns/доступности/прогресса/ownership.
- Helix Get Streams подтверждает лишь текущие поля трансляции; для игровых Drops есть Drops Enabled tag, но его нельзя считать признаком global chat badge campaign.
- Опубликованные Twitch Terms ограничивают автоматизированный доступ. Не делать без отдельного подтверждения Twitch; это не юридическое заключение.
- Windows 11 — основная среда. Имеющийся Ubuntu VPS (1 vCPU, ~1 GB RAM, no swap) — необязательный future target; размещение выбирать после измерения реального footprint. Не добавлять PostgreSQL до доказанной потребности.
- Не вести первый продуктовый commit, пока оба входных блокера этапа 0 не сняты либо пользователь явно не меняет цель на discovery-only.

## Проверяемые ссылки

- [Twitch Chat API](https://dev.twitch.tv/docs/api/reference/chat)
- [Twitch Streams API](https://dev.twitch.tv/docs/api/reference/streams)
- [BADGE_DATA_SOURCES.md](BADGE_DATA_SOURCES.md)
- [Drops Alerts API docs](https://dropsalerts.com/docs)
- [Badge Database Timeline](https://badgedatabase.com/timeline/)
- [BadgeNotify terms](https://www.badgenotify.com/terms)
- [Twitch Terms of Service](https://legal.twitch.com/en/legal/terms-of-service/)
- [Twitch Fake Engagement policy](https://help.twitch.tv/s/article/how-to-handle-view-follow-bots?language=en_US)
- [Twitch Community Guidelines](https://safety.twitch.tv/s/article/Community-Guidelines?language=en_US)
- [Twitch Embed documentation](https://dev.twitch.tv/docs/embed/everything)
