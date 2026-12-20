# Техническое исследование @BadgesApp

> **Актуализация целевого проекта (19 декабря 2026 г.).** Исторические сведения ниже анализируют оригинального Telegram-бота и его заявленные функции. Текущая цель альтернативы — только бесплатные глобальные значки, получаемые за просмотр кампаний. Creator Badge Drops, игровые Drops, подписки, платные значки, Watch Streaks и прочие функции оригинала исключены. Ниже приведены оценка StreamDatabase только для сравнения, официальные Twitch API и browserless acquisition, а также отдельное исследование альтернативных источников; они уточняют, но не переписывают факты о UI @BadgesApp.

Дата подготовки: 19 декабря 2026 г.  
Основание: наблюдения интерфейса Telegram Desktop из `RESEARCH.md` и действующая официальная документация Twitch. Внутренние серверы, исходный код, сетевые запросы бота и OAuth scopes не изучались. Поэтому схема ниже — набор совместимых с наблюдениями вариантов, а не утверждение о реальной реализации @BadgesApp.

## Резюме

**Подтверждено интерфейсом:** бот предлагает Twitch Device Authorization; показывает Telegram-меню и сводку без аккаунтов; заявляет сбор значков, живой прогресс, уведомления, настройки Watch Streaks/баллов/автосбора и Mini App.

**Подтверждено официальными документами Twitch:** существуют OAuth Device Code Grant, Helix API для профилей, каналов, эфиров и обычных Twitch chat badge definitions, EventSub/IRC данные о некоторых Watch Streak milestones, а также Drops entitlements API для игровых организаций. Creator Badge Drops, игровые Drops и обычные chat badges — разные сущности; эти API не взаимозаменяемы.

**Не подтверждено:** что @BadgesApp использует именно Helix/EventSub, каким способом он находит пользовательские кампании и их прогресс, какие scopes запрашивает, получает ли он данные через веб-интерфейс Twitch/непубличные запросы и где хранит токены. Официальная Drops API, рассмотренная здесь, не описывает публичный каталог кампаний и прогресс просмотра для произвольного зрителя.

## Возможная архитектура — гипотеза

```mermaid
flowchart LR
    U[Пользователь Telegram] --> B[Telegram Bot: меню, кнопки, уведомления]
    U --> M[Telegram Mini App]
    B --> A[Сервис авторизации Twitch]
    A --> T[Twitch OAuth flow<br/>выбор зависит от типа приложения]
    T --> A
    A --> DB[(Хранилище связей аккаунта и токенов)]
    B --> C[Сервис каталога и прогресса]
    M --> C
    C --> H[Twitch Helix / EventSub / IRC]
    C -. возможный источник кампаний, не установлен .-> W[Twitch Drops & Rewards web UI / веб-данные]
    C --> DB
    C --> B
```

Схема описывает возможные компоненты, а не фактическую архитектуру @BadgesApp. Интерфейс демонстрирует Telegram Bot и Mini App, а также OAuth-подобный Device Authorization процесс. Twitch описывает Device Code Grant для приложений на автономном устройстве с ограниченными возможностями ввода (например, приставка/игровая консоль); сам факт наличия кода в Telegram не доказывает, что этот grant подходит собственной Telegram-бот application. Серверный worker, БД, polling и EventSub остаются гипотезами. Внутренние GraphQL/web endpoints не проверялись и не рассматриваются как допустимый способ реализации альтернативы.

## Сопоставление функций и официальных источников Twitch

| Функция из интерфейса @BadgesApp | Документированный источник/механизм Twitch | Что это позволяет получить | Граница применимости / неопределённость |
|---|---|---|---|
| Привязка Twitch | [OAuth flows](https://dev.twitch.tv/docs/authentication/getting-tokens-oauth/), [Register Your App](https://dev.twitch.tv/docs/authentication/register-app/) | Twitch описывает Device Code Grant для standalone device с ограниченным вводом; Authorization Code Grant — для серверного приложения, способного безопасно хранить client secret; PKCE-enhanced Authorization Code — для клиента без сервера. | Activation URL/код у @BadgesApp похожи на Device Code, но не устанавливают тип его приложения или соответствие правилам Twitch. Для собственной app нужно отдельно сверить тип регистрации и подходящий flow с фактической архитектурой и Twitch Developer Console. Не переносить выбор flow из оригинального бота автоматически. Scopes оригинала неизвестны. |
| Определение Twitch-профиля | [Get Users](https://dev.twitch.tv/docs/api/reference/users) | Идентификатор, login, display name, профильные поля; без ID/login user token возвращает пользователя токена. | Какие конкретно поля получает бот, неизвестно. Для email нужен отдельный `user:read:email`; нет признаков, что бот его запрашивает. |
| Поиск выбранных/активных стримеров | [Get Streams](https://dev.twitch.tv/docs/api/reference/streams), [Get Channel Information](https://dev.twitch.tv/docs/api/reference/channels) | Проверка, кто из заданных login/ID сейчас в эфире; метаданные каналов и категории. | Эти endpoints сами по себе не раскрывают кампании Drops, пользовательский прогресс или список рекомендуемых для пользователя стримеров. Возможность выбора стримеров в боте не проверена. |
| Список каналов, за которыми следует пользователь | [Get Followed Channels](https://dev.twitch.tv/docs/api/reference/channels) | Документированный endpoint каналов, за которыми следует указанный user; требует пользовательской авторизации и соответствующего scope. | Возможный способ сформировать исходный список каналов — только гипотеза. В сообщении бота выбор стримеров не уточнён; неизвестно, разрешает ли он ввод произвольного канала. |
| Chat badges / «значки» | [Get Global Chat Badges](https://dev.twitch.tv/docs/api/reference/chat), [Get Channel Chat Badges](https://dev.twitch.tv/docs/api/reference/chat) | Список глобальных и канал-специфичных **чатовых** badge sets/versions с изображениями. | Нельзя автоматически считать, что термин «значки» в боте означает именно chat badges. Эти endpoints не дают общего API каталога всех визуальных значков профиля/кампаний и не подтверждают механизм «получения» значка. |
| Управление кампаниями игровых Drops | [Drops Overview](https://dev.twitch.tv/docs/drops), [Drops Campaign Guide](https://dev.twitch.tv/docs/drops/campaign-guide) | Документация описывает настройку кампаний, требований, сроков, наград и creator allowlist в контексте владельца игры/кампании. | Это не API выдачи пользователю списка доступных кампаний. В просмотренной публичной Helix reference не найден документированный endpoint каталога активных кампаний произвольного зрителя. Эти документы не описывают Creator Badge Drops или ordinary chat badges. |
| Игровые Drops / entitlements | [Get Drops Entitlements](https://dev.twitch.tv/docs/api/reference/entitlements), [Drops Technical Guide](https://dev.twitch.tv/docs/drops/technical-guide) | API и техническая инструкция описывают игровые entitlements и выдачу наград в контексте игровой интеграции/организации. | Не является общим viewer API для доступных кампаний, текущего прогресса или личного inventory. Не использовать как источник Creator Badge Drops или обычных chat badges. |
| Creator Badge Drops | [Creator Badge Drops Help](https://help.twitch.tv/s/article/creator-badge-rewards?language=en_US) | Twitch Help описывает ограниченные по времени события и пользовательские значки канала с проверкой на Twitch surfaces. | В проверенных API reference не найден общий viewer endpoint каталога, доступности, прогресса или полученных Creator Badge Drops. Не подменять эти сущности игровыми entitlements или badge definitions. |
| Обычные chat badges | [Chat API](https://dev.twitch.tv/docs/api/reference/chat) | Helix возвращает глобальные и channel-specific наборы определений/изображений badge. | Это определения значков чата, не Creator Badge Drops, не игровые Drops и не личная коллекция пользователя. |
| Начало трансляции | [EventSub Stream Online](https://dev.twitch.tv/docs/eventsub/reference/stream) | `stream.online` сообщает о начале эфира выбранного broadcaster. | Это событие не показывает участие кампании, просмотр пользователя, watch progress или сохранение Watch Streak. Стоимость подписки зависит от авторизации broadcaster; для неавторизованного broadcaster указана стоимость 1. |
| Watch Streak milestones | [EventSub Chat Notification](https://dev.twitch.tv/docs/eventsub/reference/chat), [IRC USERNOTICE / viewermilestone](https://dev.twitch.tv/docs/chat/irc) | Отдельный тип `channel.chat.notification` может содержать `watch_streak` fields (`streak_count`, `channel_points_awarded`) в соответствующей chat notification. | Это не `stream.online`, не запрос текущей серии и не гарантия, что просмотр засчитан или серия сохранена. EventSub требует `user:read:chat` у user token, чей user ID совпадает с `condition.user_id`; app-token вариант и возможность для конкретной собственной app требуют отдельной проверки. Уведомление может затрагивать chat-join limits. Реальная доставка/полнота на выбранных каналах не проверена. |
| Баллы канала | [Channel Points API](https://dev.twitch.tv/docs/api/reference/channel-points) и [Channel Points EventSub](https://dev.twitch.tv/docs/eventsub/reference/channel-points) | Helix описывает custom rewards/redemptions, в основном доступные владельцу канала с `channel:read:redemptions` / `channel:manage:redemptions`; EventSub сообщает о redemption-событиях. | Это не документированное чтение личного viewer-баланса и не способ увеличить его через один из этих endpoints. «Баллы канала» в интерфейсе @BadgesApp, вероятно, означает именно viewer points, но точный смысл и источник не проверены. |
| Оповещения о новых кампаниях | [EventSub](https://dev.twitch.tv/docs/eventsub/eventsub-subscription-types) и [Drops Technical Guide](https://dev.twitch.tv/docs/drops/technical-guide) | EventSub в официальной Drops-схеме может уведомлять game organization о выдаче entitlement. | Документация описывает события для кампании/игры, а не универсальный push для зрителя о новой доступной кампании. Обещанные уведомления бота о значках не подтверждают использование EventSub. Возможен периодический опрос; это гипотеза. |

### Важное различие терминов

В UI бот использует бытовое слово «значки», тогда как Twitch различает как минимум:

- **Creator Badge Drops** — временные кампании создателей, наградой которых является связанный с каналом значок;
- **игровые Drops** — награды кампаний игр; entitlement — запись об игровой награде в контексте соответствующей интеграции;
- **обычные chat badges** — определения значков чата, глобальных или channel-specific;
- **viewer milestones / Watch Streaks** — события о последовательных просмотренных трансляциях.

Не установлено, какие именно сущности @BadgesApp называет «бесплатными значками Twitch». До подключения и изучения каталога подменять эти понятия нельзя.

## Предполагаемый процесс авторизации

1. Пользователь нажимает «Добавить Twitch-аккаунт».
2. Бот показывает Twitch activation URL с одноразовым кодом и просит пользователя пройти авторизацию на Twitch.
3. Наблюдаемый URL и код похожи на Device Code Grant; однако Twitch предназначает этот flow для standalone device с ограниченными возможностями ввода. Нельзя заключить, что он подходит собственной Telegram-бот app только по сходству UI. OAuth flow, тип приложения и требуемые scopes должны проверяться отдельно.
4. Интерфейс сообщает, что бот сам уведомит о подключении.

Пункты 1, 2 и пользовательское обещание в пункте 4 подтверждены наблюдением; соответствие OAuth-процесса @BadgesApp документации Twitch не доказано. Запрошенные scopes, тип клиента, тип/защита токенов и серверная граница неизвестны.

## Как могли бы обнаруживаться кампании и прогресс — гипотезы с ограничениями

1. **Официальный Helix Drops entitlements.** Предназначен для игровых entitlements в контексте game organization; конкретные ownership/статусы зависят от интеграции. Не даёт произвольному зрителю каталога доступных кампаний или поминутного прогресса.
2. **Twitch Drops & Rewards web UI.** Веб-страница Twitch показывает пользователю кампании/прогресс в описанных Twitch Help пределах. Для альтернативы использовать её только вручную; документация не подтверждает общий viewer API для получения этих данных.
3. **Внутренние web endpoints/GraphQL.** Не исследовались. Их существование/доступность и использование @BadgesApp неизвестны; не использовать scraping, private GraphQL или автоматическое взаимодействие с Twitch UI как план реализации.
4. **Выбор живых каналов через Helix.** Если бот знает ID/login выбранных стримеров, `GET /helix/streams` может проверить эфир, а `GET /helix/channels` — метаданные. Но эти вызовы не показывают, что канал участвует в Drops; нужна независимая информация о кампании.
5. **Watch Streak через chat events.** Отдельно: `stream.online` сообщает о старте трансляции; `channel.chat.notification` может нести milestone payload и требует установленной авторизации. Для WebSocket Twitch ограничивает суммарную стоимость подписок `max_total_cost` до 10, максимум 300 enabled subscriptions на одно WebSocket соединение и до 3 таких соединений на соответствующую пару client/user; есть также предел 3 подписок с одинаковыми type+condition. Фактический cost нужно читать из ответа подписки: например, неавторизованный broadcaster для `stream.online` стоит 1, а требующая user authorization подписка может иметь другую стоимость. Следовать EventSub reconnect URL до закрытия старого соединения, учитывать отключения, повторную доставку/повторную обработку и дедуплицировать по event ID. Ни событие, ни отсутствие события не гарантирует сохранение/потерю серии; пропуски остаются `unknown`.

## Подтверждённое / предположительное / не установлено

### Подтверждено наблюдением Telegram

- присутствуют кнопки привязки Twitch, аккаунтов, каталога значков, документов, Premium и Mini App;
- Device Authorization UI просит activation URL + восьмизначный код и сообщает 30 минут ожидания;
- без Twitch-профиля отображались тариф Free, пробный значок 0/1, лимит 0/1 аккаунта и нулевые счётчики;
- заявлены уведомления о каждом значке, живой прогресс, автосбор, Watch Streaks, баллы, локальные значки, игровые Drops;
- показаны тарифы и партнёрская программа; Mini App имеет два режима представления.

### Подтверждено официальными источниками Twitch

- Device Code Grant — официальный OAuth flow для пользовательского access token;
- Helix предоставляет endpoints пользователей, каналов, эфиров и чатовых значков;
- Drops API/guide документируют campaign setup для game owners и entitlements для игры;
- IRC/EventSub содержит Watch Streak milestone notification fields.

### Предположения

- что токены хранятся на сервере и обновляются автоматически;
- что каталог берётся из Twitch web UI, внутреннего GraphQL либо отдельной базы;
- что прогресс опрашивается планировщиком или перехватывается из web data;
- что пользователь может выбрать произвольных стримеров;
- что переключатели «автосбор», Watch Streak, points или уведомлений соответствуют конкретным Twitch scopes/API.

## Что нужно проверить в следующем исследовательском заходе

Для полного описания функции необходим отдельный Twitch-аккаунт, который можно привязать с согласия владельца, и доступ к аккаунту с активными кампаниями. Без этого остаются неизвестными:

- фактический экран каталога, фильтры, карточки и логика доступности значков;
- отображение активной кампании, нужного канала, требований и текущего прогресса;
- можно ли выбирать каналы вручную, следовать категориям или использовать список рекомендаций;
- какие данные Twitch запрашиваются и какие OAuth scopes реально показывает consent screen;
- список настроек аккаунта, значения по умолчанию и способы отключения уведомлений;
- точная семантика Watch Streak, баллов, автосбора, локальных значков и игровых дропсов;
- полная таблица бесплатных, Premium и Pro функций;
- отображаемый статус claimed/unclaimed и действия по завершению награды.

Неизвестные внутренние детали следует устанавливать отдельным наблюдением/документацией самого сервиса; по одному UI их нельзя достоверно восстановить.

## Источники Twitch

- [OAuth: Getting tokens (Device Code Grant)](https://dev.twitch.tv/docs/authentication/getting-tokens-oauth/)
- [Twitch: Register Your App](https://dev.twitch.tv/docs/authentication/register-app/)
- [Twitch: Revoking Access Tokens](https://dev.twitch.tv/docs/authentication/revoke-tokens)
- [Users API](https://dev.twitch.tv/docs/api/reference/users)
- [Streams API](https://dev.twitch.tv/docs/api/reference/streams)
- [Channels API](https://dev.twitch.tv/docs/api/reference/channels)
- [Chat API: Global and Channel Chat Badges](https://dev.twitch.tv/docs/api/reference/chat)
- [Channel Points API](https://dev.twitch.tv/docs/api/reference/channel-points)
- [Channel Points EventSub](https://dev.twitch.tv/docs/eventsub/reference/channel-points)
- [Twitch Drops Overview](https://dev.twitch.tv/docs/drops)
- [Drops Campaign Guide](https://dev.twitch.tv/docs/drops/campaign-guide)
- [Drops Technical Guide](https://dev.twitch.tv/docs/drops/technical-guide)
- [Entitlements API](https://dev.twitch.tv/docs/api/reference/entitlements)
- [EventSub Chat Reference](https://dev.twitch.tv/docs/eventsub/reference/chat)
- [EventSub WebSocket event handling and reconnect](https://dev.twitch.tv/docs/eventsub/handling-websocket-events)
- [IRC Concepts: Watch Streak USERNOTICE](https://dev.twitch.tv/docs/chat/irc)

## Новые данные из документов бота: заявления, не независимая верификация

При изучении «Пользовательского соглашения» и «Политики конфиденциальности» интерфейс перечислил конкретные модули, хранилища и категории данных. Это позволяет точнее описать **заявленную** архитектурную поверхность сервиса, но не подтверждает, что программная реализация соответствует документам.

- Соглашение утверждает вход через Device Code Flow и опциональный TV OAuth; политика называет `twitch_user_id`, login, display name, avatar и технические OAuth-токены среди Twitch-данных.
- Политика заявляет изоляцию по `telegram_id`, БД, `localStorage` и Telegram CloudStorage; сервисную обработку платежей через ЮKassa/RollyPay/Stars; технические логи и proxy/CDN; TLS/HTTPS/WSS. Это заявление оператора, не наблюдаемая архитектура.
- Документы упоминают Twitch API/PubSub/CDN как инфраструктуру передачи данных. Они не раскрывают конкретные Twitch API endpoints, scopes, версию PubSub/EventSub, формат сообщений или частоту запросов.
- Соглашение прямо предупреждает, что автоматизация может противоречить Twitch ToS и что пользователь принимает риск ограничений. Этот риск — текст самого сервиса; мы не делали юридическую оценку применимости ToS.
- Удаление аккаунта, отзыв токенов, выключение автоплатежа и удаление профиля перечислены как функции документа, но не запускались.

Соглашение предлагает следующие наборы функций: Premium — до 2 аккаунтов, автосбор значков, «покемоны», до 5 Watch Streaks и один канал баллов; Pro — до 5 аккаунтов, безлимитные streak, до 10 каналов баллов, игровые Drops и локальные значки. В тексте также названы ротация значков чата, «линейка» и ротатор. Термины «покемоны», «линейка», «ротатор» неоднозначны; без внутренних экранов им нельзя назначить точное техническое значение.

Политика перечисляет Twitch profile fields, наградную историю и настройки модулей, но не подтверждает наличие публичного API для чтения всех этих сведений. Для Drops и Watch Streak остаются применимы ограничения Twitch API, описанные выше; если сервис получает более подробные кампании/прогресс, конкретный источник в документах не раскрыт.

## Механики, заявленные в описании бота, и их техническая оценка

В стартовом тексте сервис утверждает, что круглосуточно смотрит трансляции на сервере от лица/для пользователя, отслеживает прогресс и автоматически забирает значки, а пользователь может выключить компьютер и телефон. Там же обещаны пропуск уже имеющихся значков и автопереключение Twitch-аккаунта на новый значок. Эти заявления не следует выводить из Helix `GET /streams`: список живых трансляций не даёт watch-time, право на награду, claim или переключение значка.

В пользовательском соглашении перечислены следующие тарифные возможности: Free — 1 аккаунт, 1 streak, 1 день «линейки» и 1 пробный игровой Drop; Premium — до 2 аккаунтов, автосбор значков, «покемоны», до 5 streak и 1 канал баллов; Pro — до 5 аккаунтов, безлимитные streak, до 10 каналов баллов, игровые Drops и локальные значки. В стартовом сообщении дополнительно описаны:

- «покемоны» — цепочка эволюции по 20 минут в день с суточным cooldown; автоэволюция запускает следующий шаг автоматически;
- Watch Streaks — продление серий для выбранных стримеров (до 5 в тарифном описании Premium) при начале эфира;
- баллы — сбор у выбранного канала; Pro использует список до 10 каналов с приоритетами и, по заявлению бота, параллельно собирает у первых двух live каналов;
- автосмена чатовочного значка по таймеру;
- локальные значки, игровые Drops и live карточка аккаунта.

Это клиентские маркетинговые/договорные заявления, не подтверждение API-вызовов или достижимого поведения. Особо важно: о «сборе баллов» и просмотре эфиров от имени пользователя нельзя заключать, что Twitch предоставляет публичный endpoint для автоматического увеличения viewer watch time/points. В официальных источниках, рассмотренных здесь, Helix streams даёт live-статус, EventSub/IRC — отдельные чатовые события, а Drops entitlement API — уже выданные игровые награды; ни один из этих описанных API сам по себе не подтверждает круглосуточный viewer watch automation.

## Официальный текст оператора о данных и рисках

Политика конфиденциальности @BadgesApp (редакция 3 декабря 2026 г.) утверждает обработку Twitch user ID, login/display name/avatar, технических OAuth-токенов, параметров модулей (badges, покемоны, streak до 12 недель, баллы, game/local Drops, rotator) и истории наград. Для Mini App названы `telegram_id`, username/имя/часовой пояс, app launch data, настройки интерфейса в БД/`localStorage`/Telegram CloudStorage. В платежной части названы ID/статус заказа, payment token `payment_method_id`, последние четыре цифры карты, referral code и TON wallet address. Документ заявляет, что сервис не запрашивает пароли, полные номера карт и приватные ключи; данные не продаются; получатели включают Twitch API/PubSub/CDN, Telegram Bot API/Stars/CloudStorage, ЮKassa, RollyPay, TON при выводе и proxy/CDN; заявлены изолированная БД и TLS/HTTPS/WSS. Все это — содержание политики, а не техническая проверка.

Пользовательское соглашение также прямо говорит, что автоматизация может противоречить Twitch ToS и что пользователь принимает риск ограничений. Это существенное заявление оператора, но его юридическая корректность здесь не оценивалась. В техническом выводе поэтому следует разделять возможную поддержку отдельных чтений (профиль/эфир/чатовые события/выданные Drops) и обещанную автоматизацию просмотров, claims или баллов: второе не следует из доступных в документах Helix endpoints.

## Актуализация: бесплатные глобальные значки, получаемые за просмотр

### Область и терминология

Целевой объект — бесплатный global chat badge, для которого внешняя карточка заявляет кампанию с целью просмотра трансляции. Термин global badge нельзя использовать как синоним «доступен всем»: StreamDatabase различает availability/scope, а Helix Global Chat Badges endpoint описывает наборы badge definitions. Creator Badge Drops (каналовые награды), игровые Drops/entitlements и обычные badge definitions без кампаний — отдельные сущности и исключены из целевой функции.

### StreamDatabase: первичная оценка до поиска альтернатив

Этот подраздел фиксирует прежнее наблюдение карточек только для исторического сравнения. Его вывод о том, что это основной внешний ориентир, заменён новым разделом «Дополнение: альтернативные источники global badge campaign data» ниже: проект не зависит от StreamDatabase и не планирует контакт с владельцем или автоматический импорт.

[StreamDatabase Global Badges](https://www.streamdatabase.com/twitch/global-badges) был исходным визуальным ориентиром каталога. Наблюдаемые страницы могут показывать title/description, set ID/version ID, image, cost Free/Paid, availability/scope, objective, category, participating channels, начало/конец и редакционный контекст. Сайт поясняет, что global badge может быть применим везде, только в канале разблокировки или не предназначен пользователям. Карточки [Frogjolnir](https://www.streamdatabase.com/twitch/global-badges/marvel-rivals-frogjolnir/1) и [Proto Man](https://www.streamdatabase.com/twitch/global-badges/proto-man/1) показывают разные примеры campaign fields, включая objective, период и каналы. Это подтверждает наличие полей у этих записей, но не полноту/единообразие каталога. StreamDatabase не является проектной зависимостью; его автоматический импорт и контакт с владельцем не планируются.

На просмотренном сайте не обнаружена официальная API-документация или описание происхождения всех campaign objectives, дат и каналов. Сайт приписывает пользовательские counts PotatBotat, но это не устанавливает источник campaign metadata. Наличие редакторских заметок/дат добавления допускает гипотезу о кураторской работе, однако метод сбора не установлен.

Публичный репозиторий [chrisvdev/mtmi-async-badges](https://github.com/chrisvdev/mtmi-async-badges) содержит код, который запрашивает api.streamdatabase.com/twitch/global-badges/ для badge definitions и использует поля definitions. Это независимое, ограниченное свидетельство, что сторонний код использовал такой endpoint. Оно не подтверждает текущую доступность, владельца/поддержку, стабильность, API terms, rate limits или право на использование; схематично упомянутый response содержит определения значков, а не доказанный полный feed кампаний, progress, eligibility или ownership. До подтверждения владельцем не закладывать этот URL как интеграционный контракт.

StreamDatabase ссылается на [Ravenbtw Terms of Service](https://www.ravenbtw.com/terms-of-service). Опубликованный текст ограничивает использование и запрещает копирование/производные работы и перенос/зеркалирование. Практическое следствие — не создавать регулярное локальное зеркало без письменного разрешения. Это осторожное чтение условий, не юридическое заключение.

### Официальные Twitch данные

| Требуемые сведения | Официальный источник | Что подтверждается | Чего источник не подтверждает |
|---|---|---|---|
| Badge definitions / images | [Helix Get Global Chat Badges](https://dev.twitch.tv/docs/api/reference/chat) | Badge sets/versions, IDs, images и описательные поля. Подходит для наблюдения изменений definitions. | Campaign dates/objective/cost/channel participation, user eligibility, owned inventory, viewing progress или claim. |
| Текущие трансляции | [Helix Get Streams](https://dev.twitch.tv/docs/api/reference/streams) | Live streams, broadcaster, game/category, title, tags, viewer_count, started_at и другие описанные поля. Может показать эфир заранее известного канала. | Участие в кампании global badge, viewer presence, watch-time пользователя и начисление награды. |
| Игровые Drops campaign metadata | [Drops Campaign Guide](https://dev.twitch.tv/docs/drops/campaign-guide) | Для game-owner workflow описан Drops Enabled indicator/tag для каналов в live game campaign. | Не доказывает участие в кампании глобального chat badge. Не применять к этой цели. |
| Viewer progress/inventory | [Twitch Help: How Drops Work](https://help.twitch.tv/s/article/mission-based-drops?language=en_US) | Twitch Help описывает пользовательские интерфейсы кампаний/прогресса для Drops в области этой справки. | Универсальный программный endpoint для progress/eligibility/claim именно глобальных watch badge campaigns. |

Отсутствие endpoint в рассмотренной публичной документации — «не найдено», а не доказательство отсутствия закрытой внутренней системы. Helix Entitlements и Drops API документированы для game-owner интеграций и не являются универсальным inventory viewer для глобальных chat badges.

### Обнаружение кампаний и подходящих эфиров

1. Twitch Global Chat Badges позволяет обнаруживать новые/изменившиеся definitions, например по set/version ID и diff снимков. Такое изменение само по себе не доказывает кампанию.
2. Отдельные сторонние источники содержат более богатые campaign entries; автоматический импорт зависит от опубликованной схемы, условий использования, происхождения и актуальности. До проверки отмечать эти сведения как внешние/непроверенные, отсутствующее значение — unknown. Текущий набор кандидатов см. в дополнении ниже.
3. Helix Get Streams может проверить, что список заранее известных candidate channels находится в эфире/нужной категории. Если список участвующих каналов не получен из подтверждённого источника, API не может восстановить кампанию из live metadata.
4. Twitch Drops Enabled tag относится к игровым Drops. Он не является валидатором целевой global badge campaign.
5. Ни live state, ни категория, ни длительность от начала эфира не дают viewer watch progress, eligible status или подтверждение завершения.

### Browserless automatic viewing: технический и нормативный предел

В просмотренных официальных Twitch API нет метода подключения viewer к видео/увеличения viewer watch time/чтения badge-campaign progress/claim. Официальный [Twitch Embed](https://dev.twitch.tv/docs/embed/everything) — web embedding player, не browserless reward API. Возможность autoplay у web embed не означает, что autoplay или unattended viewing разрешено для накопления наград. OAuth consent ограничивает API scopes, но сам по себе не даёт разрешения на произвольную автоматизацию сайта/просмотра.

Опубликованные [Twitch Terms of Service](https://legal.twitch.com/en/legal/terms-of-service/) ограничивают доступ к сервису автоматизированными средствами; [Fake Engagement policy](https://help.twitch.tv/s/article/how-to-handle-view-follow-bots?language=en_US) и [Community Guidelines](https://safety.twitch.tv/s/article/Community-Guidelines?language=en_US) запрещают artificial viewership, viewership tampering и cheating reward systems. Точный правовой статус отдельного частного unattended viewer без обходов не устанавливается одним этим обзором; необходим ответ Twitch/юриста. До него технически и нормативно допустимый способ не подтверждён. Не использовать scraping, private GraphQL, undocumented Twitch endpoints, hidden player, autoplay для reward earning, поддельный сигнал просмотра, CAPTCHA обход или auto-claim.

### Вывод и надёжность

- **Подтверждено, высокая уверенность:** Twitch публикует badge definitions и live-stream metadata по Helix; их поля перечислены в официальных reference docs.
- **Подтверждено для конкретных карточек, средняя уверенность по полноте:** StreamDatabase отображает свойства кампаний; альтернативные каталоги/API также публикуют campaign metadata, каждая со своими ограничениями.
- **Не установлено:** полнота всего внешнего campaign dataset, upstream provenance Drops Alerts, разрешения на автоматический импорт и полнота participating channels.
- **Не найдено в проверенной официальной API документации:** viewer campaign eligibility, progress, личная коллекция, claim и browserless viewing.
- **Правила:** текст Twitch ToS/политик первичен; оценка применимости к конкретной личной автоматизации требует отдельной правовой проверки.

Детальная матрица функций и блокеров находится в FEASIBILITY.md и OPEN_QUESTIONS.md; согласованный discovery-only срез и условия остановки — в ARCHITECTURE.md и IMPLEMENTATION_PLAN.md.

## Дополнение: альтернативные источники global badge campaign data (19 декабря 2026 г.)

Этот раздел уточняет прежнее описание StreamDatabase как основного внешнего ориентира: строить на нём план данных не требуется. Сравнение полей и source-by-source ограничения приведены в [BADGE_DATA_SOURCES.md](BADGE_DATA_SOURCES.md).

### Официальные данные Twitch: границы

- Официальный [Helix Chat API reference](https://dev.twitch.tv/docs/api/reference/chat) описывает `GET /helix/chat/badges/global` и `GET /helix/chat/badges` (channel context). Global endpoint даёт badge sets/versions, `set_id`, `version`, title/description, click metadata и image URLs. В его опубликованной схеме нет campaign ID, дат, free/watch objective, participating campaign channels, viewer inventory/eligibility/progress/claim.
- [Twitch Help: How to Use Badges](https://help.twitch.tv/s/article/how-to-use-badges?language=en_US) и [Chat Badges Guide](https://help.twitch.tv/s/article/twitch-chat-badges-guide?a=64D9M10G&language=en_US) дают категориальные пояснения и примеры временных/event badges, но это не единый структурированный каталог и не исторический campaign feed.
- Официальные [Twitch Blog announcements](https://blog.twitch.tv/en/2026/12/10/pokemon-winter-badges-winter-drops-fest/) могут подробно давать objective, сроки и квалифицирующие категории конкретного события; они распределены по отдельным публикациям и не образуют документированный API-feed.
- Официальные [Drops docs](https://dev.twitch.tv/docs/drops/campaign-guide) и [Entitlements API](https://dev.twitch.tv/docs/api/reference/entitlements) не являются универсальным viewer inventory/progress endpoint для целевых global chat badge viewing campaigns. Не смешивать global chat badges с игровыми Drops/items или Creator Badge Drops.
- [Twitch static CDN](https://static-cdn.jtvnw.net/badges/v1/d97c37bd-a6f5-4c38-8f57-4e4bef88af34/1) отдаёт картинку по уже известному URL, а не каталог/кампании. Официальное сообщение о shutdown legacy `badges.twitch.tv/v1/badges/global/display` указывает дату отключения 8 июня 2023; этот endpoint не использовать. В проверенном поиске не найден официальный Twitch repository/feed с полной историей глобальных кампаний; это ограниченный результат поиска, не доказательство отсутствия.
- В официальной [Twitch Developers GitHub organization](https://github.com/twitchdev) опубликованы, например, [Twitch CLI](https://github.com/twitchdev/twitch-cli) и [Drops C# sample](https://github.com/twitchdev/drops-csharp-sample). Это официальные tools/samples, но не полный каталог global badge campaigns; sample про Drops не следует трактовать как viewer campaign API.

### Машиночитаемые и архивные альтернативы

1. [Drops Alerts API documentation](https://dropsalerts.com/docs) описывает `/api/twitch/badges` как список global chat badge versions с `requirement`, если данные известны. Поля включают source marker, `watchTimeOnly`, required minutes/subs, category, dates, campaign ID/name, ограниченное число channel logins/count, repeat/collection и текущие live channels. `/api/twitch/rewards` отдельно перечисляет sitewide/chat-badge/partner reward campaigns; `/api/twitch/drops` отдельно относится к игровым Drops. Документация заявляет обновление badge definitions приблизительно каждые 5 минут, campaign/reward scan — чаще, публичный анонимный лимит и ETag. Это подтверждает опубликованные schema/заявления поставщика, но не гарантирует точность, полноту, SLA или то, что upstream для каждого поля — документированный Twitch API. Неизвестный requirement остаётся unknown; `watchTimeOnly` — лишь сторонняя классификация-кандидат, которую надо сверять.
2. Репозиторий [SunkwiBOT/twitch-drops-api](https://github.com/SunkwiBOT/twitch-drops-api) содержит JSON snapshots `badges.json`, `rewards.json`, `drops.json`; опубликованное описание говорит о GitHub Actions fetch каждые 10 минут и commits при изменении. Это позволяет наблюдать историю API snapshots с момента начала архива, но не является полным Twitch historical record. [TheLovinator/ttvdrops](https://git.lovinator.space/TheLovinator/ttvdrops) извлекает историю из тех же Git commits и потому не является независимым источником.
3. [Badge Database FAQ](https://badgedatabase.com/faq/) заявляет, что badge images/titles/descriptions происходят из публичного Twitch API и обновляются раз в 15 минут; campaign dates/objectives берутся из официальных объявлений, Twitch website и community badge trackers. [Timeline](https://badgedatabase.com/timeline/) документирует active/upcoming/date-unknown entries и подписной [ICS feed](https://badgedatabase.com/events.ics). Feed payload/schema не удалось инспектировать этим инструментом, поэтому точные поля, timezone, update/delete semantics и лицензия требуют проверки. Это вторичная календарная база, а не Twitch official feed.
4. [BadgeNotify archive/FAQ](https://www.badgenotify.com/faq) перечисляет active/upcoming/past campaigns и detail fields по claim type/category/channel/timing. Собственные [Terms](https://www.badgenotify.com/terms) предупреждают о возможной неполноте/устаревании, говорят, что Twitch выдаёт badges, и ограничивают abuse automated requests/site APIs. Публичная API схема не обнаружена; использовать как ручную/визуальную сверку, не как scraper integration.
5. [BadgeBase.co change archive](https://badgebase.co/updates/) и [BadgeNews global badge catalog](https://www.badgenews.com/twitch/global-badges/) могут перепроверять появление/наблюдаемые даты definitions. Campaign IDs/условия/все участники там не подтверждены как полный машинный формат; это не заменяет campaign database.
6. [chrisvdev/mtmi-async-badges](https://github.com/chrisvdev/mtmi-async-badges) нельзя считать независимым источником: проверенный код запрашивает StreamDatabase API для badge definitions, а не кампанийный независимый feed.

### Практическое следствие для исследования и будущего дизайна

Для definition каталога первичен Helix, с локальным snapshotting для наблюдаемой истории. В качестве кандидата campaign adapter можно рассматривать Drops Alerts `/badges` плюс `/rewards`, но только после отдельной проверки условий использования и схемы; Badge Database ICS/официальные announcements и BadgeNotify — вторичная сверка. Не подключать `StreamDatabase` и не планировать контакт с его владельцем. Ни один внешний каталог не подтверждает личную доступность, засчитанный watch time или receipt. Сопоставлять по Helix `setId`+`versionId` при наличии; title/image heuristic отмечать как низкую уверенность. Не смешивать `/drops` game rewards, Creator Badge Drops и global chat badge campaigns.

Подробная доступность/надежность источников и оставшиеся unknowns — в BADGE_DATA_SOURCES.md; обновлённые функциональные выводы — в FEASIBILITY.md, схема adapters — в ARCHITECTURE.md, проверки перед реализацией — в OPEN_QUESTIONS.md и IMPLEMENTATION_PLAN.md.
