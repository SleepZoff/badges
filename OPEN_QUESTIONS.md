# OPEN_QUESTIONS — блокеры и проверки перед первым коммитом

Дата актуализации: 19 декабря 2026 г. Проектная цель: автоматическое обнаружение и получение только бесплатных глобальных chat badges, присуждаемых за просмотр. Creator Badge Drops, игровые Drops, платные значки, подписки и Watch Streaks исключены. Пока перечисленные блокеры не разрешены, начинать продуктовую реализацию нельзя.

Степень уверенности изложена в FEASIBILITY.md, TECHNICAL_RESEARCH.md и BADGE_DATA_SOURCES.md. Новая проверка официальных Help/API/Terms подтверждает: Twitch Chat Badge Drops имеют пользовательский progress/claim UX в Drops & More/Inventory; у конкретных кампаний могут быть многоэтапные watch rules. Это не доступно через найденные viewer API. Twitch Terms запрещают automated access к Twitch Services, а официальный browserless viewing interface не найден. Campaign sources остаются сторонними, с provenance/полнотой/условиями хранения, которые необходимо оценивать отдельно.

## P0 — блокирует основную цель

| Вопрос | Что известно | Какая проверка нужна | Что блокирует |
|---|---|---|---|
| Есть ли документированный и разрешённый browserless способ смотреть qualifying stream? | В официальных документах не найден playback/watch-credit API. Twitch Help указывает browser и Twitch mobile apps как user-facing clients. Terms широко запрещают automated access через robots/other automated means; документированные Twitch API остаются отдельным интерфейсом, но не предоставляют viewing/progress функцию. | Публично документированного способа нет. До реализации получить от Twitch письменное подтверждение конкретного разрешённого automated viewing method/исключения; не тестировать browser automation, playback URLs или скрытые endpoints. | Автоматическое подключение/просмотр; главный блокер основной цели. |
| Как Twitch засчитывает watch time global Chat Badge Drops? | Официальный Help описывает видимый progress и правила конкретных кампаний. Например, Pokémon: 20 минут в rolling 24-hour day на 3 разных дня; допускаются разные участвующие каналы и non-consecutive days, но progress одновременно только на одном. Внутренние сигналы/алгоритм и переносимые между кампаниями правила не опубликованы. | Техническая методика не доступна из официальной документации; считать только объявленные campaign rules фактом и не моделировать внутренний detector. Проверять, отличаются ли правила конкретной новой кампании. | Нельзя независимо воспроизвести зачисление или гарантировать receipt. |
| Допустимо ли и достаточно ли использовать найденные публичные сторонние campaign sources? | Drops Alerts публикует `/badges` и `/rewards` schema и заявляет частые refresh; Badge Database документирует ICS и заявляет смесь Twitch announcements/pages/community trackers для campaign dates/objectives; BadgeNotify ведёт campaign archive. Нет гарантии Twitch, что данные полны; у Drops Alerts не раскрыт полный upstream-процесс. | Проверить опубликованные условия каждого источника, актуальные лимиты/ETag, полноту полей, сопоставление campaign ↔ Helix `setId/versionId`, поведение удаления/изменения; не обращаться к владельцу StreamDatabase и не делать его API зависимостью. Не использовать scrape или скрытые endpoints. | Выбор источника для потенциального campaign adapter; при неизвестном поле сохранить `unknown`, не считать отсутствие метаданных отсутствием ограничений. |
| Есть ли Twitch API для campaign eligibility, viewer progress, global-badge ownership или claim? | В актуально проверенных Helix docs такого viewer endpoint не найдено. `GET /helix/entitlements/drops` работает в контексте Client ID организации, владеющей игрой, и описывает game entitlements; `drop.entitlement.grant` EventSub служит той же интеграции и прямо исключает Twitch-fulfilled badges/emotes. Global Chat Badges endpoint возвращает definitions, не личную коллекцию. Официальный IRC может показать badges текущего пользователя в chat state, но не полный inventory/receipt. | Открытый вопрос на случай будущего документированного API/изменения docs; до появления не запрашивать лишние scopes и оставлять eligibility/progress/receipt `unknown`. Не применять game-owner API к badge campaign без подтверждения Twitch. Положительное IRC-наблюдение считать только свидетельством текущего отображения, не записью о конкретной выдаче. | Статус availability, progress и автоматическое подтверждение получения. |
| Как строго определить «глобальный бесплатный значок за просмотр»? | Helix badge definition не несёт полного campaign контекста. Drops Alerts, Badge Database и BadgeNotify публикуют campaign candidates, но не гарантируют полноту/eligibility; global scope и reward type требуют различать. | Согласовать критерии: global Twitch chat badge definition, free/no paid requirement, verified watch objective, active dates и eligible category/channel. Проверять важные условия по официальным публикациям Twitch, а отсутствующие/конфликтные поля оставлять `unknown`. | Классификатор и acceptance criteria. |

## P1 — требуется до соответствующих технических этапов

### Campaign source и каталог

1. Какие конкретные upstream-источники использует Drops Alerts для каждого класса campaign fields и как часто исправляются условия/каналы? Опубликованная docs schema не раскрывает полный provenance; неизвестное нельзя приписывать Twitch API.
2. Что именно содержится в Badge Database `events.ics` и как feed отражает cancellations/edits на серии snapshots? Payload уже проверен: UTC VEvents с synthetic UIDs и текстовыми условиями, без Twitch badge/campaign IDs или нормализованного status. Автоматический личный импорт всё ещё зависит от условий использования и понимания update/cancel поведения.
3. Предоставляет ли Twitch официальный общий индекс/канал объявлений global watch-badge campaigns либо каталог с ID/датами? Из проверенных страниц — только разрозненные Help/blog announcements, единого feed не найдено.
4. Как связать campaign IDs и Helix `setId/versionId`, особенно при нескольких этапах/collection rewards и изменении версии? Предпочитать ID; название/image/title match без ID хранить как неподтверждённое соответствие.
5. Как определить полноту channel lists у внешних API, если endpoint публикует только первые N каналов или число каналов? До независимой проверки список считать частичным.
6. Какие условия Drops Alerts, Badge Database, BadgeNotify и репозиториев распространяются на локальный кэш, snapshot history и повторное отображение? Не считать публичный доступ к странице/API лицензией на массовую выгрузку/redistribution; StreamDatabase не включать в этот план проверки.
7. Как помечать устаревшие/конфликтующие/неполные записи? Сохранять source URL, observed/fetched timestamp, raw availability, confidence; любое не подтверждённое значение — `unknown`.

### Трансляции и участие

1. Возвращает ли Helix Get Streams метаданные, официально достаточные для проверки участия канала в конкретной Twitch Chat Badge Drops campaign? Сам `Drops Enabled` tag или совпадение категории не доказывают eligibility для заданной badge; Twitch Help для кампаний может задавать отдельные participating categories/channels.
2. Предоставляет ли разрешённый campaign feed конкретные broadcaster IDs/logins и категории, либо список каналов редакторский/примерный?
3. Сколько каналов/какая частота опроса реально нужны? Оценить Helix rate limit после выбора частоты; не запрашивать все Twitch live streams без необходимости.
4. Какие именно технические сигналы Twitch считает действительным просмотром? Внутренняя методика не раскрыта. Не выводить засчитанное время из stream.online, Get Streams, IRC, зрительского счётчика, открытого видео или локального таймера. Публично известные условия — только текст конкретной кампании (например, один канал за раз, category/channel eligibility, daily windows).
5. Есть ли отдельный документированный Twitch interface для global Chat Badge Drops entitlement/collection и claim? В проверенных документах такого интерфейса нет; `drop.entitlement.grant` требует организацию-владельца игры и Twitch прямо говорит, что Twitch-fulfilled badges/emotes не создают это событие. `channel.chat.notification` описывает chat notifications, не viewer reward progress/receipt; IRC `viewermilestone` относится к отдельным Watch Streaks. IRC `GLOBALUSERSTATE`/`USERSTATE` может сообщить текущие отображаемые badges авторизованного пользователя, но не полный inventory/history.

## P2 — проектные решения после снятия P0

1. Размещение: Windows 11 является основной средой. VPS на Ubuntu (1 vCPU, около 1 ГБ RAM, без swap) остаётся optional. Провести замер фактических idle/peak RAM, CPU и трафика до выбора размещения.
2. Для одного пользователя и небольшого списка каналов начать с SQLite; PostgreSQL вводить только при измеренной потребности в конкуренции/нескольких инстансах.
3. Зафиксировать Telegram user ID allowlist, timezone/quiet hours, настройки частоты уведомлений и правила удаления данных.
4. Определить retention campaign snapshots, badge images (предпочесть хранение URL, не скачивать без нужды), журналы источников и резервные копии.
5. Если будущая поддерживаемая функция действительно потребует Twitch user OAuth: выбрать OAuth flow по типу app/callback/host; запросить только нужные scopes; безопасно хранить access/refresh tokens, исключать секреты из логов, обеспечить disconnect/revoke и удаление данных. Для текущего определения публичных badge definitions user token не нужен.

## Нерешённые правовые/политические вопросы

- Twitch Terms широко запрещают доступ к Twitch Services посредством robot/spider/scraper/crawler или иных automated means; документированные Twitch API являются отдельным интерфейсом с собственными правилами. Fake Engagement policy запрещает viewership tampering/reward-system cheating. Разрешение unattended playback не найдено. Не реализовывать автоматизированный просмотр; при намерении сохранить эту цель требуется официальное разъяснение Twitch и документированный механизм. Это terms-оценка, не индивидуальное юридическое заключение.
- Для Drops Alerts, Badge Database, BadgeNotify и репозиторных snapshots отдельно проверить опубликованные terms/license перед автоматическим кэшированием или долговременным архивом; открытый URL не равен разрешению на массовое копирование. StreamDatabase не является целевым источником и его импорт не планируется.
- Не использовать scraping Twitch, private GraphQL, undocumented Twitch endpoints, CAPTCHA обход, autoplay, fake viewership, points farming, auto-claim или токены оригинального бота.

## Минимальный перечень проверок перед первым коммитом

1. Выбран источник кампаний, проверены его опубликованные условия и актуальная схема/лимиты; campaign provenance и gaps сохранены в данных как неизвестные. StreamDatabase не является обязательной проверкой.
2. До автоматического получения: Twitch подтвердил допустимость конкретного browserless viewing метода несмотря на Terms, документировал playback/progress/receipt интерфейс и scopes (если они нужны). Сейчас этот блокер не разрешён; OAuth scopes для chat или обычного API не заменяют его.
3. Примеры кампаний размечены по согласованному критерию free + global + watch objective; scope semantics не перепутана с обычным global badge definition.
4. Доступность Twitch API/app, режим токенов, rate limits и поля response проверены только по официальной документации.
5. Windows 11 data location/secrets/backup и Telegram allowlist определены. VPS и выбор размещения отложены до измерений.

Если пункты 1 или 2 остаются без решения, они блокируют первый коммит, направленный на автоматическое получение. Отдельная discovery-only версия требует явного изменения цели и не должна называться автоматическим получением значков.

## Основные источники

- [BADGE_DATA_SOURCES.md](BADGE_DATA_SOURCES.md) — сравнение официальных и сторонних источников, полей и ограничений.
- [Drops Alerts API docs](https://dropsalerts.com/docs), [Badge Database Timeline](https://badgedatabase.com/timeline/), [BadgeNotify Terms](https://www.badgenotify.com/terms) — текущие публичные кандидаты/сверочные источники; их условия и provenance остаются предметом проверки.
- [Twitch Helix Chat Badges](https://dev.twitch.tv/docs/api/reference/chat) и [Get Streams](https://dev.twitch.tv/docs/api/reference/streams) — официальные определения и live metadata.
- [Twitch Drops Campaign Guide](https://dev.twitch.tv/docs/drops/campaign-guide) и [Entitlements API](https://dev.twitch.tv/docs/api/reference/entitlements) — game-owner Drops setup/entitlement interface; не общий viewer API для badge collection.
- Официальный [How to Earn Drops](https://help.twitch.tv/s/article/mission-based-drops?language=en_US) и [Pokémon Chat Badge Drops](https://help.twitch.tv/s/article/pokemon-chat-badges) — пользовательский progress/claim UI и конкретные глобальные badge campaign rules, без API-протокола для стороннего клиента.
- [OAuth Scopes](https://dev.twitch.tv/docs/authentication/scopes/), [Twitch IRC](https://dev.twitch.tv/docs/chat/irc) — chat access scopes и протокол не обеспечивают watch-credit/progress; IRC сообщает текущий badge display state, не receipt/history.
- [Drop EventSub reference](https://dev.twitch.tv/docs/eventsub/reference/drop) — `drop.entitlement.grant` требует организации-владельца игры и не отправляется за Twitch-fulfilled badges/emotes.
- [Twitch Terms of Service](https://legal.twitch.com/en/legal/terms-of-service/), [Fake Engagement policy](https://help.twitch.tv/s/article/how-to-handle-view-follow-bots?language=en_US), [Community Guidelines](https://safety.twitch.tv/s/article/Community-Guidelines?language=en_US), [Embed docs](https://dev.twitch.tv/docs/embed/everything).
