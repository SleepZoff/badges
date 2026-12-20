# ARCHITECTURE — проектное предложение для Twitch Badges Tracker

Дата актуализации: 19 декабря 2026 г. Проектная цель — автоматически находить бесплатные глобальные Twitch chat badges, выдаваемые в Twitch Chat Badge Drops campaign, и автоматически получать их за просмотр. Creator Badge Drops, игровые предметные награды, платные/подписочные rewards и Watch Streaks исключены. Официальное исследование ниже подтверждает пользовательский процесс campaign через Twitch UI, но не подтверждает разрешённый автоматический просмотр без браузера/API.

## Вывод о границе системы

Каталог badge definitions доступен официально через Helix. Twitch Help отдельно документирует Drops & More/Inventory с campaign progress и Twitch Chat Badge Drops; опубликована, например, конкретная Pokémon-механика daily watch progress. Это подтверждает product behavior и пользовательский UI, но не раскрывает внутреннюю систему подсчёта и не предоставляет viewer progress API. В проверенных OAuth scopes и Helix endpoints нет scope/API для просмотра или зачёта времени. Helix Entitlements и `drop.entitlement.grant` относятся к game-owned Drops integrations: их нельзя считать общей коллекцией Twitch chat badges. Twitch Terms запрещают automated access к сервисам; browserless viewing protocol также не документирован. Следовательно, acquisition component заблокирован, а обнаружение кампаний/уведомления остаются отдельным неполным catalog-only вариантом.

## Архитектурная схема

Telegram user (allowlisted ID) → Telegram Bot API long polling → Bot/UI → Application service → SQLite (preferences, catalog snapshots, alert dedupe).

Application service обращается к Twitch Helix Get Global Chat Badges за definitions; к необязательным публичным campaign source adapters (Drops Alerts `/badges`/`rewards`, calendar feed/ручная сверка) — только после проверки условий использования и схемы; к Helix Get Streams — только для candidate channels. Twitch Help является источником опубликованных пользовательских campaign rules/UX, но не машинного progress. User eligibility и API progress остаются UNKNOWN; автоматическое viewing/acquisition — BLOCKED.

## Компоненты

### 1. Telegram bot и доступ

- Текстовый Telegram bot и long polling; входящий публичный HTTP endpoint не требуется для базового бота.
- Разрешать команды/callback только одному заранее настроенному Telegram user ID; проверка до чтения/изменения любых пользовательских данных, fail-closed при отсутствии ID.
- Не требовать Telegram Mini App на первом этапе.
- Настройки ограничить периодичностью уведомлений, часовым поясом/тихими часами и включением/выключением обнаружительных уведомлений. Не показывать «получено» при отсутствии подтверждённого источника.

### 2. Twitch API client

- Для публичных badge definitions использовать собственное Twitch application и app access token через Client Credentials, только если текущая регистрационная политика Twitch подтверждает такой клиентский сценарий.
- Начальный catalog-read path: Helix GET Global Chat Badges. Хранить сырой снимок нужных полей, время получения и diff; endpoint — definitions, не пользовательская коллекция/кампания.
- Get Streams используется только после получения списка candidate broadcaster IDs/logins из источника с подтверждённым участием; live и category являются вспомогательными метаданными, а не доказательством eligibility.
- Не добавлять viewer OAuth scopes без подтверждённой необходимости. Текущая минимальная задача определения definitions не требует авторизации Twitch пользователя.
- Учитывать Helix rate limits, 401/429, jitter/backoff, кэширование и остановку при повторных ошибках; не обходить лимиты.

### 3. Campaign source adapters (условные, заменяемые)

- Первый кандидат для проверки — публичный Drops Alerts API: `/badges` связывает global chat badge versions с requirement, а `/rewards` перечисляет отдельные sitewide/chat-badge/partner reward campaigns; `/drops` относится к игровым Drops и не включается в target model. Его опубликованная схема может содержать campaign IDs, dates, objectives, categories и ограниченный список channels; provenance campaign fields, стабильность и права архивирования не установлены.
- Badge Database Timeline документирует iCalendar feed и даты/objectives из официальных объявлений, Twitch pages и community trackers; BadgeNotify даёт вторичные campaign cards/archive. Схемы и условия каждого источника проверяются раздельно перед подключением. Ни один источник не является единственной истиной.
- StreamDatabase можно упоминать лишь как внешний визуальный ориентир для сравнения отдельных записей. Не обращаться к владельцу и не проектировать зависимость от его API или автоматический импорт.
- До проверки условий использовать ссылки/ручную заметку, не выдавая это за автоматически подтверждённую функцию. Не строить scraping Twitch/site pages, private GraphQL или скрытые endpoints.
- Поля campaign source маркировать provenance, fetched_at, confidence, source URL; отсутствующие значения оставлять unknown. Не выводить free/watch/active из одних badge names или Helix definitions.

### 4. Подходящие трансляции

- Если доверенный каталог позже поставляет разрешённый список участвующих каналов и период, Helix Get Streams позволяет проверить live state/category/title/start time. Альтернатива — опрос известного конечного списка каналов.
- Уведомление допустимо сформулировать только как «канал сейчас в эфире; campaign mapping требует подтверждения». Оно не обещает начисление просмотра.
- Не выводить доступность глобального chat badge campaign из одного `Drops Enabled` tag, списка live channels или live/category metadata. Twitch Help показывает, что Twitch Chat Badge Drops также могут находиться в Drops & More, но участие проверяется в campaign UX/официальных условиях; для автоматической проверки универсального Helix поля не найдено.
- EventSub stream.online не нужен в минимальном каталожном этапе; его можно рассмотреть только для своевременного уведомления о начале эфира после проверки авторизации/стоимости. Это не сигнал о viewer presence.

### 5. Acquisition module — заблокирован

- Не создавать модуль, который воспроизводит/подключается к video stream, получает playback URL, использует browser automation, скрытый player или внутренние endpoints.
- Официальный Twitch Help перечисляет PC/Mac browser и мобильное Twitch app как user-facing способы участвовать; это ручной интерфейс и он не удовлетворяет требованию автоматического browserless подключения. Embed — web player, не API начисления watch progress.
- Twitch Terms широко запрещают доступ к Twitch Services посредством robot/spider/scraper/crawler или иных automated means. Это блокирует автоматизацию UI/playback в рамках данной оценки; документированные Twitch API остаются отдельными разрешёнными интерфейсами, но не дают watch-credit. OAuth token и scopes не создают watch entitlement. В published scopes нет scope для просмотра; `chat:read`/`user:read:chat` относятся к chat.
- Helix `GET /helix/entitlements/drops` документирован для game-owner organizations: Client ID должен принадлежать участнику организации, владеющей игрой. `drop.entitlement.grant` EventSub требует `organization_id`; Twitch отдельно указывает, что для Twitch-fulfilled rewards, включая badges/emotes, это событие не отправляется. Не использовать эти интерфейсы как viewer inventory/progress для global chat badges. IRC `viewermilestone`/чатовые уведомления относятся к другим событиям (в частности, Watch Streaks), не к progress/receipt Twitch Chat Badge Drops.
- Официальный IRC `GLOBALUSERSTATE`/`USERSTATE` может раскрыть текущие badges пользователя в chat context. Это лишь подтверждение отображения equipped badge в наблюдённом состоянии, не список коллекции, история claim или доказательство связи с campaign; отсутствие badge также не доказывает отсутствие владения.
- Пока Twitch не предоставит разрешённый документированный автоматический viewing/progress/receipt path или явное исключение к условиям, цель автоматического получения не реализуема в проекте. Открытие браузера/ручное подтверждение не подменяют её.

## Хранилище

Один пользователь, небольшой список candidate channels и периодические снимки предполагают низкую нагрузку. SQLite — предпочтительная начальная СУБД; PostgreSQL не нужен, пока нет нескольких одновременных процессов/пользователей или измеренной причины.

Предполагаемые сущности:

- badge_definition: Twitch set ID/version ID, title, description, image URLs, source, observed_at.
- badge_change: предыдущая/новая версия, first_seen, diff.
- campaign_reference: отдельная запись из внешнего источника; free_status, watch_objective, active_period, scope, channels допускают unknown; source/provenance/confidence, URL, observed_at. Не делать её типом игровых Drops или Creator Badge Drops.
- candidate_channel: broadcaster ID/login и источник списка, пользовательская настройка уведомлений.
- notification_state: тип/ключ/время уведомления для дедупликации.
- user_preferences: Telegram ID allowlist, timezone/quiet hours, enabled settings.

Не хранить токены оригинального бота и не запрашивать Twitch viewer OAuth для каталожной функции. Helix global definitions допускают app access token; дополнительные user scopes для чтения definitions не требуются. Не запрашивать `user:read:chat`/`chat:read`: они не дают progress/claim. Если в будущем появится отдельный разрешённый OAuth use case, выбрать scope только по официальной документации и заново спроектировать безопасное хранение/отзыв.

## Планировщик и уведомления

- Одиночный процесс с умеренным polling interval, backoff и сохранением watermark/ETag, если API поддерживает.
- Задачи: refresh Helix definitions; потенциально campaign source polling только после permission gate; обновить live-статус каналов только если он полезен пользователю и допустима стоимость вызовов; Telegram delivery с retry/dedupe.
- Идемпотентные задачи и транзакционные отметки уведомления не допускают повторного спама после рестарта.
- Данные об активности кампании и прогрессе не придумывать при сбое источника; показывать последнее наблюдение с датой или unknown.

## Предлагаемый стек

| Область | Предложение | Причина |
|---|---|---|
| Язык | Python 3, актуальный поддерживаемый minor на момент разработки | Хорошая поддержка Windows 11 и Ubuntu; достаточен для лёгкого single-user async процесса. |
| Telegram | aiogram 3 или аналогичная поддерживаемая библиотека | Асинхронный Bot API/long polling; выбрать после фиксации версий. |
| HTTP | httpx | Async HTTP для Helix и только разрешённого catalog source. |
| Планировщик | asyncio task loop или APScheduler после оценки простоты | Небольшое число периодических задач; не нужен отдельный брокер. |
| DB | SQLite; тонкий слой SQL/SQLAlchemy по необходимости | Низкая конкурентность, локальный single-user процесс. |
| Секреты | Windows DPAPI/защищённое хранилище ОС; отдельный файл/переменная только для непостоянных несекретных параметров | Не хранить app secret/bot token в исходниках или логах. |

Не добавлять зависимости до реализации. Это проектный выбор, а не уже установленный стек.

## Среда и ориентировочные ресурсы

### Windows 11 — основная среда

- Запуск процесса при входе пользователя (Task Scheduler/служба — выбрать после решения по доступности DPAPI и пользовательскому профилю).
- SQLite в пользовательской data directory с NTFS ACL, резервная копия без plaintext secrets.
- При выключенном ПК polling/уведомления не выполняются; постоянная доступность может потребовать VPS, но это отдельное решение.

### Ubuntu VPS — необязательное будущее размещение

Имеющийся VPS: 1 vCPU, около 1 ГБ RAM, swap отсутствует. Теоретически лёгкий бот с SQLite и короткими запросами может поместиться, но это не подтверждено измерением и не влияет на первоначальное Windows-first проектирование. Не выбирать размещение до замера реального idle/peak RAM, поведения HTTP retries и фактического набора зависимостей. Не добавлять PostgreSQL заранее.

Ориентировочная цель для одного процесса без видео: CPU обычно близок к idle, короткие всплески запросов; RAM порядка десятков/низких сотен MB для Python runtime и библиотеки (нужен замер); диск десятки MB приложения плюс небольшая БД/логи; трафик малый и зависит главным образом от частоты API polling и Telegram, изображения можно не скачивать. Эти оценки не включают video playback, который не планируется и технически не подтверждён.

## Источники и границы доказательности

- [Twitch Chat API](https://dev.twitch.tv/docs/api/reference/chat), [Streams API](https://dev.twitch.tv/docs/api/reference/streams): первичные источники для определений и live metadata.
- [How to Earn Drops](https://help.twitch.tv/s/article/mission-based-drops?language=en_US), [Pokémon Chat Badge Drops](https://help.twitch.tv/s/article/pokemon-chat-badges): официальные пользовательские правила Drops & More/Inventory и конкретные правила global chat badge campaign; описывают UI, не сторонний API.
- [Drops Entitlements](https://dev.twitch.tv/docs/api/reference/entitlements), [Drops Technical Guide](https://dev.twitch.tv/docs/drops/technical-guide/), [EventSub reference](https://dev.twitch.tv/docs/eventsub/reference/): Drops entitlements предназначены для игр/организаций, не generic viewer badge inventory.
- [Drop EventSub reference](https://dev.twitch.tv/docs/eventsub/reference/drop): явно говорит, что Twitch-fulfilled rewards (например badges/emotes) не отправляют `drop.entitlement.grant`.
- [OAuth Scopes](https://dev.twitch.tv/docs/authentication/scopes/), [IRC](https://dev.twitch.tv/docs/chat/irc): описанные scopes покрывают API/chat operations, но не начисление watch time.
- [StreamDatabase global badges](https://www.streamdatabase.com/twitch/global-badges): сторонний ориентир каталоговых campaign полей; полнота/provenance и разрешённый API не установлены.
- [BADGE_DATA_SOURCES.md](BADGE_DATA_SOURCES.md): альтернативные источники, поля, условия использования и ограничения по состоянию на 19 декабря 2026 г.
- [Twitch Terms](https://legal.twitch.com/en/legal/terms-of-service/), [Fake Engagement policy](https://help.twitch.tv/s/article/how-to-handle-view-follow-bots?language=en_US), [Community Guidelines](https://safety.twitch.tv/s/article/Community-Guidelines?language=en_US), [Embed docs](https://dev.twitch.tv/docs/embed/everything): опубликованные ограничения/официальный embed; конкретную правовую квалификацию автоматизированного личного просмотра должен подтвердить Twitch/юрист.

## Архитектурные блокеры

1. Twitch Help подтверждает UI-прогресс для Drops и Twitch Chat Badge Drops, но проверенные публичные API не предоставляют viewer campaign eligibility/progress/claim/ownership. Внутренний алгоритм подсчёта просмотра не опубликован.
2. Сторонние campaign feeds существуют, но Drops Alerts не раскрывает в docs полный upstream-процесс сбора, а Badge Database смешивает официальные объявления и community sources. Условия/лицензия автоматизированного использования и полнота требуют отдельной проверки. StreamDatabase не является блокирующей зависимостью.
3. Целевой browserless viewing механизм не документирован, а Twitch Terms запрещают automated access к Twitch Services. Это блокирует автоматическое получение; официальное разрешение/исключение потребовало бы отдельного подтверждения Twitch.
