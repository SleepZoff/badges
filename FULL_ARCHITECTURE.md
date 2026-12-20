# Архитектурный отчёт: Twitch Badges Tracker

**Режим работы:** только исследование и проектирование. Исходный код, тесты, документация, конфигурация и `data/` не изменялись; `sync`, Twitch API, OAuth, Drops Alerts, коммиты и push не запускались. Ветка осталась `discovery-only-first-stage` (`ahead 3`, ранее существовавшее удаление `.env.example` не затрагивалось).

Для обязательной сверки официальной статьи Twitch открывались только публичные справочные страницы `help.twitch.tv` и `blog.twitch.tv`; API-запросов к Twitch/Drops Alerts не было. Статья Help загружается динамически, поэтому её положения ниже подтверждены официальными blog-постами Twitch и доступными цитатами Help/Troubleshooting. Это отмечено в разделе рисков.

**Обозначения достоверности:**

- **[ОФ]** — подтверждено официальной документацией/публикацией Twitch.
- **[СТ]** — сторонний источник, в основном Drops Alerts; не является подтверждением Twitch.
- **[ПО]** — подтверждено пользователем на основании опыта.
- **[НЕ]** — не подтверждено, требует исследования.

---

## 1. Подтверждённая механика Pokémon по официальной документации Twitch

По официальной статье Twitch Help «Pokémon Chat Badge Drops Campaign» и официальным анонсам Twitch Blog **[ОФ]**:

1. **Poké Ball — промежуточная награда.** В зависимости от окна и конкретного Pokémon Poké Ball можно получить:
   - просмотром участвующих каналов;
   - подпиской или подарочной подпиской на участвующий канал.
2. **Открытие Poké Ball — это Daily Watch Progress:**
   - 20 минут просмотра в день;
   - 3 разных дня;
   - дни не обязаны идти подряд;
   - можно смотреть разные участвующие каналы, не обязательно один и тот же;
   - «день» — не календарные сутки, а rolling 24-hour window, который начинается, когда пользователь начинает набирать прогресс к этой награде;
   - один такой день может охватывать две календарные даты;
   - если 20 минут не набраны до конца окна, прогресс этого дня сбрасывается;
   - уже завершённые дни сохраняются.
3. **Формулировка Drops Troubleshooting:** для Pokémon Chat Badge Drops требуется «full 20 continuous minutes in a single day»; частичный прогресс не переносится, даже если не хватило минуты. Точный внутренний алгоритм зачёта Twitch не опубликован **[ОФ + НЕ]**.
4. **Эволюция:**
   - нужно владеть предыдущей формой;
   - предыдущий значок нужно экипировать: Drops & More → Watch Drops → Swap → выбрать значок;
   - прогресс эволюции учитывается только пока значок экипирован;
   - затем снова 20 минут в день в течение 3 дней;
   - после выполнения появляется следующая форма как **отдельный дополнительный значок**;
   - предыдущая форма сохраняется;
   - для эволюции **не требуется повторная покупка подписки**.
5. **Официальные примеры цепочек:** Pichu → Pikachu; Bulbasaur → Ivysaur → Venusaur; Squirtle → Wartortle → Blastoise; Charmander → Charmeleon → Charizard; Gastly → Haunter → Gengar; Psyduck → Golduck; Slowpoke → Slowbro; Munchlax → Snorlax; Piplup → Prinplup → Empoleon.
6. **Официальный Help является описанием пользовательского поведения и правил кампаний, но не API-спецификацией.** В нём нет viewer API для чтения прогресса, владения, экипировки или начисления watch time.

---

## 2. Получение исходного Pokémon и эволюция: принципиальная разница

| Аспект | Получение исходного Pokémon | Эволюция |
|---|---|---|
| Что требуется | Poké Ball: бесплатный просмотр или покупка/подарок подписки — зависит от кампании | Владение предыдущей формой + её экипировка + просмотр |
| Подписка | Может требоваться для получения Poké Ball; Prime и существующие recurring-подписки могут исключаться условиями кампании **[ОФ]** | Не требуется; эволюция — только просмотр при наличии предыдущего значка **[ОФ]** |
| Просмотр | 20 минут в день × 3 дня для открытия шара | 20 минут в день × 3 дня для каждой следующей формы |
| Что появляется | Исходный значок | Новый значок; предыдущий остаётся |
| Прогресс | Отдельный прогресс открытия Poké Ball | Отдельный `WatchProgression` для **каждого перехода** |
| Связь между значками | Может отсутствовать | `evolvesFrom` / `availability.evolvesFrom` + objective «Already own …» **[СТ]** |
| Пример в локальных данных | `pichu` — free; `bulbasaur` — paid + watch | `bulbasaur → ivysaur → venusaur` |

Критично: **владение и экипировка — разные состояния**. `evolvesFrom` подтверждает предусловие владения, но сам по себе не доказывает кулдаун и не описывает экипировку. Необходимость экипировки подтверждена официальной статьёй **[ОФ]** и должна храниться отдельным компонентом `equipped-badge`, а не выводиться из `evolvesFrom`.

---

## 3. Полный разбор Pokémon из локальных данных

Источник: `data/drops-alerts-cache.json` → `response.badges[]`, поля `requirement.*`, `availability.*`, `description`. Всего **23 значка** в **7 `campaignId`**. Одинаковые названия кампаний имеют разные ID, поэтому группировка только по `campaignName` недопустима.

| Кампания и `campaignId` | Значки | Поля `requirement` / `availability` | Окно `startAt..endAt` и статус |
|---|---|---|---|
| `Pokemon Evolutions` `3e7f0c98-893c-47a7-9044-1c61173b8f94` | 9: `blastoise`, `charizard`, `charmeleon`, `gengar`, `haunter`, `ivysaur`, `pikachu`, `venusaur`, `wartortle` | `cost=FREE`, `requiredMinutes=20`, `requiredSubs=0`, `watchTimeOnly=true`, `repeat={everyHours:24,times:3}`, `collection={chestSize:null,completeAll:false}`, `evolvesFrom` задан, `watch={days:3,minutes:20}`, objectives: «Already own X badge» + «Watch … 20 minutes across 3 days» | `2026-10-16T17:00Z..2027-01-30T22:59:59.999Z`, active |
| `Pokémon Holiday Collection` `668eb1c7-2ad8-4727-83c7-31103733ed55` | 5: `empoleon`, `golduck`, `prinplup`, `slowbro`, `snorlax` | То же: `FREE`, 20 мин, `watchTimeOnly=true`, `repeat 24×3`, `evolvesFrom` задан, `watch={days:3,minutes:20}` | `2026-12-10..2027-03-02`, active |
| `Pokémon Holiday Collection` `5d5b49b2-0522-4e40-910a-787248c32b5d` | 3: `munchlax`, `psyduck`, `slowpoke` | `PAID`, `requiredSubs=1`, `requiredMinutes=20`, `watchTimeOnly=false`, `repeat 24×3`, `collection={chestSize:3,completeAll:false}`, `evolvesFrom=null`, `watch={days:3,minutes:20}`, objectives: подписка + просмотр 20 мин | `2026-12-10..2027-01-31`, active |
| `Pokémon Holiday Collection` `6486fb39-c89d-48bb-9523-61b45b0edc8a` | 1: `piplup` | `FREE`, 20 мин, `watchTimeOnly=true`, `repeat 24×3`, `collection={chestSize:null,completeAll:false}`, `evolvesFrom=null`, `watch={days:3,minutes:20}` | `2026-12-10..2027-01-01`, active |
| `First Partners Collection` `19f00aac-6679-4e10-b36c-881beb654e52` | 3: `bulbasaur`, `charmander`, `squirtle` | `PAID`, `requiredSubs=1`, `requiredMinutes=20`, `watchTimeOnly=false`, `repeat 24×3`, `collection={chestSize:3,completeAll:false}`, `evolvesFrom=null`, `watch={days:3,minutes:20}` | `2026-08-24T17:00Z..2026-11-01T07:00Z`, ended |
| `First Partners Collection` `92f516f7-f6d5-4fa6-909a-48c5b94d2a43` | 1: `pichu` | `FREE`, 20 мин, `watchTimeOnly=true`, `repeat 24×3`, `collection={chestSize:null,completeAll:false}`, `evolvesFrom=null`, `watch={days:3,minutes:20}` | `2026-08-24T17:00Z..2026-10-01T07:00Z`, ended |
| `Pokémon Night Out Campaign` `26547ffd-3b53-474c-b9ba-766fe4dfca83` | 1: `gastly` | `PAID`, `requiredSubs=1`, `requiredMinutes=20`, `watchTimeOnly=false`, `repeat 24×3`, `collection={chestSize:null,completeAll:false}`, `evolvesFrom=null`, `watch={days:3,minutes:20}` | `2026-10-16..2026-11-23`, ended |

Итого: **14 эволюционных** значков (`evolvesFrom != null`) и **9 исходных** (`evolvesFrom = null`): 7 платных и 2 бесплатных.

### Эволюционные цепочки по `evolvesFrom`

- `bulbasaur` (`19f00aac`, PAID) → `ivysaur` (`3e7f0c98`) → `venusaur` (`3e7f0c98`)
- `charmander` → `charmeleon` → `charizard`
- `squirtle` → `wartortle` → `blastoise`
- `pichu` (`92f516f7`, FREE) → `pikachu` (`3e7f0c98`)
- `gastly` (`26547ffd`, PAID) → `haunter` (`3e7f0c98`) → `gengar` (`3e7f0c98`)
- `piplup` (`6486fb39`, FREE) → `prinplup` (`668eb1c7`) → `empoleon` (`668eb1c7`)
- `psyduck` (`5d5b49b2`, PAID) → `golduck` (`668eb1c7`)
- `slowpoke` (`5d5b49b2`, PAID) → `slowbro` (`668eb1c7`)
- `munchlax` (`5d5b49b2`, PAID) → `snorlax` (`668eb1c7`)

Ключевые наблюдения:

1. **Цепочки пересекают `campaignId`.** Например, `piplup` находится в `6486fb39…`, а `prinplup` — в `668eb1c7…`; `gastly` — в `26547ffd…`, а `haunter` — в `3e7f0c98…`. Строить эволюцию по кампании или её имени нельзя.
2. **`repeat={everyHours:24,times:3}` присутствует у всех 23 Pokémon-значков**, включая одиночные кампании и двухшаговую `pichu → pikachu`. Следовательно, `repeat.times=3` нельзя трактовать как число форм в цепочке. В Pokémon-кампаниях это скорее согласуется с тремя периодами Daily Watch Progress, но для классификатора — только кандидатный признак.
3. **У платных исходных значков `collection.chestSize=3`** — это три возможных награды в группе, а не три этапа. Официальный блог First Partners уточняет: три подписки гарантируют все три значка; один шар не гарантирует конкретный. Drops Alerts не моделирует эту случайность явно **[ОФ + СТ]**.
4. **`collection={chestSize:null,completeAll:false}` — пустой объект.** Он присутствует у большинства Pokémon-значков и не должен классифицироваться как коллекционная механика.
5. **`gastly` имеет `endAt=2026-11-23`, но официальный блог разделяет окно получения шара (16–24 октября) и окно открытия (до 23 ноября).** В Drops Alerts сохранена только одна пара дат. Это доказывает необходимость хранить несколько фазовых дедлайнов (`acquisitionDeadline`, `unlockDeadline`, `evolutionDeadline`), а не только `startAt/endAt`.
6. **Официальные окна Winter Drops Fest:** получить исходный значок до 31 декабря, открыть шар до 30 января 2027, завершить эволюцию до 1 марта 2027 **[ОФ]**. Drops Alerts отражает лишь часть этих границ в `startAt`/`endAt`.

---

## 4. Модель трёх периодов и rolling 24-hour windows

### 4.1. Что именно подтверждено и кем

| Параметр | Значение | Источник |
|---|---|---|
| Минут на период | 20 | **[ОФ]**, `requiredMinutes=20`, `availability.watch.minutes=20` **[СТ]** |
| Периодов на эволюцию/открытие шара | 3 | **[ОФ]**, `availability.watch.days=3`, objectives «20 minutes across 3 days» **[СТ]** |
| Rolling window | 24 часа от момента начала набора прогресса к награде | **[ОФ]** |
| Один период может пересекать две календарные даты | Да | **[ОФ]** |
| Незавершённый период | Сбрасывается по окончании окна | **[ОФ]** |
| Завершённые периоды | Сохраняются | **[ОФ]** |
| Дни идут подряд | Не обязательно | **[ОФ]** |
| Экипировка предыдущего значка | Обязательна для прогресса эволюции | **[ОФ]** |
| Следующий период открывается через 24 часа после завершения этапа | Подтверждено пользователем | **[ПО]** |
| Старт следующего периода привязан к завершению, а не к концу rolling window | Не следует из официальной статьи; возможное расхождение | **[НЕ]** |

### 4.2. Почему нельзя смешивать временные параметры

Нужно раздельно хранить как минимум:

- `rollingWindowSeconds` = длительность окна (24 ч) **[ОФ]**;
- `periodStartedAt` — когда начат текущий период (первое засчитанное действие/по локальной оценке);
- `periodEndsAt` = `periodStartedAt + rollingWindowSeconds`;
- `completedAt` — момент завершения периода;
- `cooldownAfterCompletionSeconds` = 24 ч **[ПО]**;
- `nextPeriodAvailableAt` — по пользовательскому правилу `completedAt + cooldownAfterCompletionSeconds`; по официальной формулировке может быть связано с rolling window; это должно быть **отдельным правилом** `nextPeriodRule`;
- `nextPeriodAvailableAt` ≠ `periodEndsAt` ≠ `completedAt` ≠ временем просмотра.

Если период завершён в `t0 + 20 мин`, то:

- `completedAt ≈ t0 + 20 мин`;
- `periodEndsAt = t0 + 24 ч`;
- `nextPeriodAvailableAt` при пользовательском правиле = `t0 + 24 ч 20 мин`;
- при альтернативной трактовке «следующее окно после конца предыдущего» = `t0 + 24 ч`.

Разница мала по масштабу суток, но принципиальна для честного планирования. В модели нельзя молча выбирать одну трактовку: для текущих Pokémon-кампаний надо использовать правило **[ПО]**, отображать его источник и фиксировать расхождение с официальной формулировкой **[ОФ]** как caveat до эмпирического подтверждения.

### 4.3. `WatchProgression`

Одна сущность на **каждую отдельную цель**: открытие конкретного Poké Ball или эволюцию конкретного перехода. Поля:

```ts
type Confidence = "official" | "user-confirmed" | "corroborated" | "candidate" | "conflicting" | "unknown";
type SourceClass = "official-twitch" | "third-party" | "user-confirmed" | "local-estimate" | "unverified";

interface WatchProgression {
  progressionId: string;
  badgeKey: string;                    // целевой значок
  sourceBadgeKey: string | null;       // экипированный предыдущий значок для эволюции
  sequenceId: string | null;
  evolutionId: string | null;
  mode: "direct-watch" | "staged-watch" | "daily-watch" | "unknown";

  requiredMinutesPerPeriod: number | null;
  requiredPeriods: number | null;
  completedPeriods: number;
  rollingWindowSeconds: number | null;
  cooldownAfterCompletionSeconds: number | null;

  periodStartedAt: string | null;
  periodEndsAt: string | null;
  completedAt: string | null;
  nextPeriodAvailableAt: string | null;

  periodStartRule: {
    value: "first-credited-watch" | "other" | null;
    sourceClass: SourceClass;
    source: string;
    confidence: Confidence;
  };
  nextPeriodRule: {
    value: "completion-plus-cooldown" | "after-rolling-window" | "unknown";
    sourceClass: SourceClass;
    source: string;
    confidence: Confidence;
  };
  incompletePeriodBehavior: {
    value: "reset-current-period" | "preserve-partial" | "unknown";
    sourceClass: SourceClass;
    source: string;
    confidence: Confidence;
  };
  progressPersistence: {
    value: "completed-periods-preserved" | "unknown";
    sourceClass: SourceClass;
    source: string;
    confidence: Confidence;
  };

  periods: WatchPeriod[];
  state:
    | "not-started"
    | "in-progress"
    | "period-complete-waiting"
    | "ready-next-period"
    | "reward-pending-observation"
    | "completed-observed"
    | "expired"
    | "blocked-capability"
    | "blocked-prerequisite"
    | "unknown";

  source: SourceClass[];
  confidence: Confidence;
  caveats: string[];
}

interface WatchPeriod {
  index: number;
  windowStartedAt: string | null;
  windowEndsAt: string | null;
  status: "not-started" | "in-progress" | "completed-observed" | "completed-estimated" | "reset" | "expired" | "unknown";
  completedAt: string | null;

  // Авторитетное наблюдение прогресса, если когда-либо появится допустимый источник.
  observedProgressMinutes: number | null;
  observationSource: string | null;

  // Только для планирования; никогда не считается зачётом Twitch.
  estimatedProgressMinutes: number | null;
  localEstimateStartedAt: string | null;

  caveats: string[];
}
```

Правила:

1. **Локальный таймер не является доказательством зачёта.** Он может дать только `estimatedProgressMinutes`; состояние `completed-observed` допустимо лишь при авторитетном наблюдении прогресса/награды.
2. Если источник прогресса отсутствует, планировщик может работать в режиме `planning-only`: рассчитывать окна, очередь и уведомления, но не заявлять, что период завершён или награда получена.
3. По окончании окна без подтверждённого завершения период получает статус `reset`; `completedPeriods` не увеличивается.
4. Завершённые периоды и `completedPeriods` сохраняются при смене экипировки, переключении на другого Pokémon и перезапуске.
5. Каждый переход `Bulbasaur → Ivysaur` и `Ivysaur → Venusaur` имеет **отдельный `progressionId`**; счётчики не объединяются.

---

## 5. GTA VI Launch Celebration

Источник: `data/drops-alerts-cache.json` → `response.badges[]`, `requirement.campaignId = b7669f9e-c69c-4a9b-a3b2-36266c1bdfc0`. Кампания содержит 10 значков.

### 5.1. Шесть бесплатных этапов

| Этап-кандидат | Значок | Описание (номер дня) | Ключевые поля |
|---:|---|---|---|
| 1 | `purple-chain:1` | watching 1 day | `cost=FREE`, `requiredMinutes=60`, `requiredSubs=0`, `watchTimeOnly=true`, `repeat={everyHours:24,times:6}`, `collection={chestSize:6,completeAll:false}`, `watch={days:6,minutes:60}`, objective «Watch … 60 minutes across 6 days» |
| 2 | `bronze-chain:1` | watching 2 days | то же |
| 3 | `silver-chain:1` | watching 3 days | то же |
| 4 | `gold-chain:1` | watching 4 days | то же |
| 5 | `diamond-chain:1` | watching 5 days | то же |
| 6 | `miami-chain:1` | watching 6 days | то же |

Интерпретация:

- `requiredMinutes=60` — минуты просмотра **одного этапа**, а не всей цепочки.
- `repeat.everyHours=24` — 24-часовое ожидание после выполнения этапа, по подтверждению пользователя отсчитываемое **от момента завершения этапа** **[ПО]**; это не время просмотра.
- `repeat.times=6`, `watch.days=6`, `collection.chestSize=6` и наличие шести бесплатных `*-chain` значков согласуются между собой, но каждый из этих признаков по отдельности не доказывает этапность.
- Порядок 1–6 — **кандидатный**, восстановленный из `description`; отдельного машинного поля `stageIndex` в сырых данных нет.
- «2 days» у `bronze-chain` — номер/метка этапа, а не «2 × 24 часа просмотра». Поэтому текущая логика `findDayWatchConflict` (`src/classify.ts:52–64`), сравнивающая `N days` с `N × 24 × 60` минут, для GTA неверна и должна быть заменена.
- Нет подтверждения, что к GTA применим Pokémon-механизм сброса незавершённого периода или rolling window. Для GTA подтверждены шесть этапов по 60 минут и 24-часовое ожидание **[ПО]**; остальное — **[НЕ]**.

### 5.2. Отдельные награды GTA

| Значок | Роль | Поля |
|---|---|---|
| `golden-iguana:1` | Награда за завершение коллекции + подписка + watch-условие | `cost=PAID`, `requiredSubs=3`, `watchTimeOnly=false`, `requiredMinutes=60`, `repeat={everyHours:24,times:6}`, `collection={chestSize:null,completeAll:true}`, `watch={days:6,minutes:60}`, objectives: подписка/подарок 3 подписок + просмотр 60 минут; description: «securing all the Emotes and Badges» |
| `bleed-miami:1` | Платная подписочная награда | `cost=PAID`, `requiredSubs=3`, `requiredMinutes=0`, `watchTimeOnly=false`, `repeat=null`, `collection={chestSize:3,completeAll:false}`, objective только про подписки |
| `scored-big:1` | То же | то же |
| `welcome-2-miami:1` | То же | то же |

`golden-iguana` **не является седьмым бесплатным этапом**: она платная, требует `completeAll=true`, имеет подписочное условие и watch-компонент. Её механика — `mixed` (collection + subscription + watch requirement), а не `staged-watch`. Три подписочных значка — отдельные `subscription`/`collection` награды; программа не должна автоматически покупать подписки.

---

## 6. Универсальная модель данных

### 6.1. Отказ от одного взаимоисключающего `candidateKind`

Тип `CandidateKind` (`src/types.ts:113`) содержит только `direct-watch | evolution | collection | unknown` и не подходит для смешанных и многосоставных условий. Вместо него:

```ts
type MechanicKind =
  | "direct-watch"
  | "staged-watch"
  | "daily-watch"
  | "evolution"
  | "collection"
  | "subscription"
  | "mixed"
  | "unknown";

type ComponentType =
  | "watch"
  | "subscription"
  | "evolution-prerequisite"
  | "equipped-badge"
  | "collection"
  | "repeat"
  | "rolling-window"
  | "cooldown"
  | "badge-sequence"
  | "unknown";

interface RequirementComponent {
  componentId: string;
  badgeKey: string;
  type: ComponentType;
  raw: unknown;              // исходное значение поля или фрагмента
  normalized: unknown | null; // нормализованная трактовка, если она есть
  source: {
    class: SourceClass;
    ref: string;             // например requirement.repeat.everyHours
    observedAt: string;
  };
  confidence: Confidence;
  caveats: string[];
}

interface BadgeClassification {
  primaryMechanic: MechanicKind;
  mechanics: MechanicKind[];   // все применимые механики, без схлопывания
  components: RequirementComponent[];
  classificationStatus: "complete" | "partial" | "conflicting" | "unknown";
  caveats: string[];
}
```

Примеры:

- `bronze-chain`: `primaryMechanic="staged-watch"`, `mechanics=["staged-watch"]`, компоненты watch, repeat, cooldown, collection, badge-sequence.
- `blastoise`: `primaryMechanic="evolution"`, `mechanics=["evolution","daily-watch"]`, компоненты evolution-prerequisite, equipped-badge, watch, rolling-window, repeat, cooldown.
- `pichu`: `primaryMechanic="daily-watch"`.
- `bulbasaur`: `primaryMechanic="mixed"`, `mechanics=["subscription","daily-watch"]`.
- `golden-iguana`: `primaryMechanic="mixed"`, `mechanics=["collection","subscription"]` + watch-компонент; не этап цепочки.
- `bleed-miami`: `primaryMechanic="subscription"`, `mechanics=["subscription","collection"]`.

### 6.2. Доверительность и происхождение полей

Каждое важное утверждение должно быть `Provenanced<T>`:

```ts
interface Provenanced<T> {
  value: T | null;
  sourceClass: SourceClass;
  source: string;          // URL, имя источника, путь поля
  observedAt: string;
  confidence: Confidence;
  caveats: string[];
}
```

Это позволяет отличить:

- официальное правило Twitch (`official-twitch`);
- поле Drops Alerts (`third-party`);
- подтверждение пользователя (`user-confirmed`);
- локальную оценку (`local-estimate`);
- неизвестное (`unverified`).

### 6.3. Stage-поля

Сохраняем предложенные поля, но с явной семантикой и без выдумывания:

```ts
interface StageMetadata {
  sequenceId: string | null;
  stageCount: number | null;
  stageIndex: number | null;
  stageRequiredMinutes: number | null;
  stageCooldownSeconds: number | null;
  stageMechanic: "watch-then-cooldown" | "evolution-daily-watch" | "daily-watch-period" | null;
  stageMetadataSource: string[];
  stageMetadataConfidence: "confirmed" | "user-confirmed" | "candidate" | "conflicting" | "unknown";
}
```

- `stageCount` — только подтверждённое/согласованное число этапов; при расхождении `repeat.times`, `watch.days`, `chestSize` и числа значков — `null` + `conflicting`.
- `stageIndex` — только при доказуемом порядке; иначе `null`.
- `stageRequiredMinutes` — минуты одного этапа; при разных значениях у этапов на уровне последовательности `null`, значения хранятся у каждого badge.
- `stageCooldownSeconds` — ожидание между этапами, а не время просмотра; для GTA `86400` из `everyHours=24` + **[ПО]**.
- `stageMechanic` не должен смешивать глубину эволюции и номер этапа просмотра.
- `stageMetadataSource` перечисляет конкретные поля/источники, например `requirement.repeat.everyHours`, `requirement.repeat.times`, `availability.watch`, `description`, `official-twitch-help`, `user-confirmed`.
- Для сырых данных Drops Alerts верхняя достижимая уверенность — `candidate`; `user-confirmed` — при подтверждении пользователя; `confirmed` — только при прямом официальном/машинном подтверждении.

### 6.4. Сохранение сырых данных

У каждого значка и кампании сохранять целиком:

```ts
rawRequirement: unknown;
rawAvailability: unknown;
rawBadge: unknown;
```

Неизвестные поля должны:

- сохраняться при классификации, записи snapshot и stale-копировании;
- не теряться при `304 Not Modified`;
- обнаруживаться как `RequirementComponent { type: "unknown" }`;
- переводить классификацию в `partial`/`unknown` с caveat, если неизвестное поле может влиять на условие получения.

---

## 7. Разделение `WatchProgression` и `BadgeSequence`

| Сущность | Что описывает | Пример |
|---|---|---|
| `WatchProgression` | Процесс выполнения watch-условия для одной конкретной цели: периоды, окна, прогресс, ожидание, завершение | Открытие шара `pichu`; эволюция `bulbasaur → ivysaur`; этап `golden-iguana` нет, а этап `bronze-chain` — да, со своим 60-минутным условием |
| `BadgeSequence` | Упорядоченная или неупорядоченная последовательность различных наград | 6 этапов GTA; эволюционная цепочка `bulbasaur → ivysaur → venusaur`; набор из 3 подписочных наград |

```ts
interface BadgeSequence {
  sequenceId: string;
  sequenceType: "staged-watch" | "evolution-chain" | "collection-set" | "unknown";
  orderedBadgeKeys: string[];
  campaignIds: string[];
  stageCount: number | null;        // только для staged-watch
  evolutionEdgeIds: string[];       // только для evolution-chain
  ordering: {
    rule: "description-stage-label" | "explicit-metadata" | "evolution-links" | "unknown";
    source: string[];
    confidence: Confidence;
  };
  confidence: Confidence;
  caveats: string[];
}
```

- В `staged-watch` `stageCount` — число этапов; `stageIndex` — позиция этапа.
- В `evolution-chain` порядок задаётся `evolvesFrom`; глубина — это глубина эволюции, а не `stageIndex` просмотра; `stageCount` = `null`.
- В `collection-set` порядок не предполагается; `chestSize` не превращается в `stageCount`.

---

## 8. Модель `EvolutionChain`

Рёбра эволюции строятся только из явных структурных признаков: `requirement.evolvesFrom` и/или `availability.evolvesFrom`, а не из названия кампании, названия Pokémon или предположения о порядке потребительских цепочек.

```ts
interface BadgeEvolution {
  evolutionId: string;
  fromBadgeKey: string;              // стабильный ключ предыдущей формы
  toBadgeKey: string;                // стабильный ключ следующей формы
  fromCampaignId: string | null;
  toCampaignId: string | null;

  requiresOwnership: Provenanced<boolean>;
  requiresEquipped: Provenanced<boolean>;

  watchProgressionId: string;        // отдельный прогресс именно этого перехода
  source: SourceRef[];
  confidence: Confidence;
  caveats: string[];
}
```

Правила построения и использования:

1. **Стабильная идентичность.** Узел — конкретный badge `(setId, versionId)`, а не отображаемое имя. Названия используются только для UI.
2. **Связи через кампании.** `fromCampaignId` и `toCampaignId` могут различаться. Например, `piplup` из `6486fb39…` и `prinplup` из `668eb1c7…` образуют одно ребро; `gastly` из `26547ffd…` и `haunter` из `3e7f0c98…` — другое.
3. **Несколько цепочек.** Цепочка — это компонент графа, а не группа кампании. Несколько независимых цепочек могут ссылаться на значки из одной кампании.
4. **Владение ≠ экипировка.** `requiresOwnership` подтверждается `evolvesFrom` и условием «Already own …» с уверенностью не выше `candidate` для сторонних данных. `requiresEquipped` подтверждается официальной статьёй/блогом Twitch и хранится отдельно; из одного `evolvesFrom` он не выводится.
5. **Коулдаун не выводится из ребра.** Наличие `evolvesFrom` не создаёт 24-часовое ожидание. Параметры ожидания берутся из подтверждённого правила конкретной механики/кампании.
6. **Неизвестный предшественник.** Если `evolvesFrom` ссылается на значок, которого нет в кэше, создаётся узел-заглушка `unresolvedOwnership`. Это не ошибка классификации и не разрешение начать эволюцию.
7. **Циклы и несколько родителей.** Цикл переводит граф в `conflicting`, автоматический порядок не строится. Для узла с несколькими родителями сохраняются все рёбра; трактовка «И»/«ИЛИ» не угадывается и помечается `unknown`, пока не появится подтверждение.
8. **Историчность.** Рёбра и значки завершившихся кампаний сохраняются: владение базовой формой не исчезает после окончания кампании, а новая эволюция может появиться позже в другой кампании.
9. **Отсутствие доказанной экипировки.** Если экипировка не подтверждена для незнакомой механики, ребро не получает `requiresEquipped=true`; оно остаётся `unknown`, и исполнитель не должен делать вывод «достаточно просто владеть».

---

## 9. Одновременное сопровождение нескольких незавершённых эволюций

### 9.1. Что означает «одновременно»

Приложение одновременно **хранит и планирует** произвольное число независимых `WatchProgression`. Это не означает, что Twitch одновременно начисляет прогресс всем им.

Официально для Pokémon:

- прогресс эволюции учитывается, только пока соответствующий значок экипирован **[ОФ]**;
- значит, модель должна поддерживать много отслеживаемых задач, но не более одной **активно выбранной** задачи для реального начисления в рамках механики, требующей экипировки;
- для других механик правило одновременного начисления не предполагается без доказательств.

Если в будущем появится подтверждённый источник, показывающий начисление нескольким задачам в одном интервале, наблюдение можно распределить между несколькими прогрессиями через явную таблицу аллокаций. Без такого подтверждения суммарное время не дублируется между задачами.

### 9.2. Раздельные сущности состояния

```ts
interface EquippedBadgeState {
  desiredBadgeKey: string | null;
  observedBadgeKey: string | null;
  verification: "observed-authoritative" | "user-confirmed" | "local-assumption" | "unknown";
  updatedAt: string;
  caveats: string[];
}
```

`EquippedBadgeState` не является частью `WatchProgression`:

- прогрессия `bulbasaur → ivysaur` хранит свои периоды и минуты, даже когда экипирован другой значок;
- экипировка — отдельное глобальное состояние аккаунта;
- переключение экипировки не сбрасывает и не переносит прогресс;
- при исчезновении/неизвестности состояния экипировки все зависящие от неё действия блокируются, а не считаются выполненными.

### 9.3. Независимость и отсутствие смешивания

Инварианты:

- каждый переход `A → B` имеет собственный `progressionId` и собственные `WatchPeriod[]`;
- открытие Poké Ball исходной формы — ещё один отдельный прогресс, не равный прогрессу первой эволюции;
- минуты, периоды и `completedAt` никогда не копируются между прогрессиями;
- дублирующее наблюдение с тем же `observationId` идемпотентно и не увеличивает прогресс дважды;
- одна и та же запись наблюдения может быть связана с несколькими прогрессиями только через явные аллокации, если это подтверждено механикой;
- `completedPeriods` одной задачи не влияет на счётчик другой.

### 9.4. Представление пользователю

Для каждой задачи показываются:

- цель и предыдущая форма;
- статус: не начата, идёт период, период завершён и ждёт, готов следующий период, завершена, истекла, заблокирована;
- подтверждённое или расчётное время;
- источник данных о прогрессе;
- причина текущего приоритета;
- блокирующая возможность, если она отсутствует.

В текущих условиях без официального API чтения прогресса интерфейс обязан помечать прогресс как локальную оценку/план, а не как подтверждённый Twitch.

---

## 10. `PokemonRotationScheduler`

### 10.1. Назначение и границы

Планировщик выбирает, какая задача должна быть активной следующей, когда:

- текущая задача ждёт 24 часа **[ПО]**;
- текущий период завершён;
- текущий период просрочен или стал неспасаемым;
- появилась новая доступная задача;
- приближается жёсткий дедлайн кампании;
- после перезапуска восстановлено несколько задач.

Планировщик **не** является доказательством начисления watch time. В режиме `planning-only` он формирует рекомендации и расписание. Исполнение возможно только через `CapabilityGateway`, если соответствующая возможность документирована и разрешена.

### 10.2. Допуск задачи

Задача `p` может рассматриваться как кандидат на активность в момент `t`, только если:

```text
eligible(p, t) =
  не завершена
  и не истекла
  и подтверждённое/неизвестное владение не опровергает предусловие
  и необходимые предусловия выполнены или проверяемы
  и окно цели ещё не закрыто
```

Дополнительные состояния:

| Состояние | Значение |
|---|---|
| `BLOCKED_PREREQUISITE` | Нет предыдущей формы, владение неизвестно/опровергнуто |
| `BLOCKED_CAPABILITY` | Механика понятна, но нет API/наблюдения/исполнения |
| `WAITING_COOLDOWN` | Период завершён, `nextPeriodAvailableAt > t` |
| `READY` | Следующий период можно начинать |
| `IN_PROGRESS_SALVAGEABLE` | Период начат, оставшегося окна достаточно для завершения |
| `IN_PROGRESS_AT_RISK` | Период начат, запас окна близок к исчерпанию |
| `EXPIRED` | Целевое окно закрыто |

### 10.3. Формула приоритета

Для допустимых задач вычисляется безразмерная оценка:

```text
score(p, t) =
    3.0 * R(p, t)      // риск потери незавершённого периода
  + 1.5 * D(p, t)      // срочность ближайшего жёсткого дедлайна
  + 1.0 * N(p, t)      // бонус недавно открывшегося периода
  + 0.5 * C(p, t)      // ценность открытия следующих форм/этапов
  + 0.3 * F(p, t)      // антиголодание
  - 1.2 * S(p, t)      // стоимость переключения и риск лишней ротации
```

Компоненты:

- **`R` — риск периода.** Для активного незавершённого периода:
  - `0`, если прогресс невозможен или период уже не спасается;
  - `0.5 + 0.5 * (1 − slack / rollingWindow)`, если период можно завершить, где `slack = periodEndsAt − t − оставшиеся_минуты`;
  - чем меньше запас до конца окна, тем выше значение.
- **`D` — дедлайн.** Берётся ближайший значимый срок: конец текущего окна, дата окончания получения/открытия/эволюции, срок следующей формы. Например, `D = exp(−max(0, deadline − t) / T_ref)`, где `T_ref` настраивается (по умолчанию 72 часа). Для далёких кампаний вклад мал, для ближайших — близок к 1.
- **`N` — новизна.** `exp(−(t − readySince) / 30 мин)`. Бонус быстро затухает и не может постоянно вытеснять давно идущую задачу.
- **`C` — ценность цепочки.** Доля ещё не завершённых потомков, которые откроются после этой формы, с учётом их дедлайнов.
- **`F` — ожидание.** `min(1, (t − waitingSince) / 24 ч)`.
- **`S` — переключение.** `0`, если задача уже активна; `0.5` для обычного переключения с waiting-задачи; `1.0`, если требуется уйти с ещё спасаемого активного периода; дополнительный штраф при недавней ошибке экипировки.

Веса вынесены в конфигурацию и не зависят от названий игр или кампаний.

### 10.4. Защита от вредной ротации

Одной формулы недостаточно. Действуют жёсткие правила:

1. **Не прерывать спасаемый активный период** ради просто «новой доступной» задачи или небольшого изменения счёта.
2. Исключение: планировщик может предложить переключение, только если расчёт показывает, что иначе будет пропущен более близкий жёсткий дедлайн другой задачи, а текущий период всё равно нельзя завершить вовремя.
3. Завершённый период никогда не переигрывается.
4. При равных оценках — детерминированные тай-брейкеры: раньше дедлайн, больше завершённых периодов, раньше `waitingSince`, стабильный `progressionId`.
5. После ошибки экипировки/переключения — экспоненциальная задержка и отсутствие шквала попыток.
6. Если состояние экипировки неизвестно, исполнение блокируется до подтверждения; планировщик не считает переключение успешным.

### 10.5. Пример ротации

1. `bulbasaur → ivysaur`: период 2/3 завершён, начинается ожидание 24 часа.
2. `pichu → pikachu`: готов и имеет более близкий дедлайн — становится активным кандидатом.
3. Через 24 часа `bulbasaur → ivysaur` возвращается в `READY`.
4. Если `pichu → pikachu` в этот момент находится в спасаемом периоде, он не прерывается без дедлайнового исключения.
5. После успешного завершения обоих периодов счётчики и окна остаются раздельными.

---

## 11. Архитектура автономного планировщика

### 11.1. Поток данных

```text
Источники сырых данных
  ├─ Drops Alerts /api/twitch/badges (сторонний, кэш/ETag)
  ├─ Twitch Helix global badges / streams (официальный)
  └─ будущие документированные адаптеры
            │
            ▼
Raw Vault: неизменяемые сырые ответы + источник + время + ETag
            │
            ▼
Universal Classifier → RequirementComponent[]
            │
            ▼
Domain Graph: badges, campaigns, sequences, evolutions, progressions
            │
            ▼
Planner/Scheduler → решение и объяснение приоритета
            │
            ▼
Capability Gateway ──► ProposalOnlyExecutor (сейчас)
            │          └─ DocumentedExecutor (только при наличии API)
            ▼
Observation Gateway: подтверждённый прогресс/владение/экипировка
            │
            ▼
SQLite event log + projections + wake-up queue
            │
            ▼
Windows host: tray/UI, уведомления, автозапуск, single-instance
```

### 11.2. Режимы работы

- **`discovery-only`** — сбор, сохранение и классификация кандидатов.
- **`planning-only`** — расчёт окон, приоритетов, очереди и уведомлений без утверждения, что Twitch начислил прогресс.
- **`observed`** — доступен официальный источник подтверждённого прогресса/владения/экипировки.
- **`acting`** — доступно документированное действие; включается только по возможностям, а не по названию игры.

Текущая архитектура может безопасно реализовать первые два режима. Третий и четвёртый зависят от отсутствующих API.

### 11.3. Основной цикл

Событийно-временной цикл:

1. Восстановить состояние из SQLite и проверить незавершённые транзакции.
2. Просчитать ближайшее событие: конец окна, `nextPeriodAvailableAt`, дедлайн, время следующего опроса источника.
3. Получить/обновить сырые данные с учётом ETag, `Retry-After` и лимитов.
4. Переклассифицировать только изменившиеся сущности, сохранив неизменённые сырые поля.
5. Обновить граф и прогрессии.
6. Определить активную задачу и сформировать объяснимое решение.
7. Если исполнение разрешено — выполнить одно действие через capability adapter; иначе записать предложение.
8. Принять только подтверждённое наблюдение и обновить состояние.
9. Заснуть до ближайшего запланированного события или сигнала ОС.

Все таймеры — в UTC; локальное время только для отображения. Перевод часов и пробуждение после сна обнаруживаются и помечают локальные оценки как требующие пересчёта.

---

## 12. Персистентность и восстановление

### 12.1. Хранилище

Рекомендуется SQLite в WAL-режиме как единое локальное хранилище. Секреты — только в Windows DPAPI/Credential Manager, не в SQLite и не в логах.

Основные таблицы:

| Таблица | Назначение |
|---|---|
| `raw_observations` | Неизменяемые ответы, URL/источник, ETag, `fetched_at`, хэш |
| `source_state` | ETag, `Last-Modified`, backoff, лимиты |
| `campaigns`, `badges` | Нормализованные проекции с `raw_requirement`, `raw_availability`, `raw_badge` |
| `classifications` | `primaryMechanic`, `mechanics[]`, версия классификатора, caveats |
| `requirement_components` | Независимые компоненты с происхождением |
| `badge_sequences`, `sequence_members` | Этапы и цепочки |
| `evolution_edges` | Рёбра `evolvesFrom` |
| `watch_progressions`, `watch_periods` | Отдельные задачи и периоды |
| `progress_observations` | Подтверждённые и расчётные наблюдения с `observation_id` |
| `equipped_state_history` | Желаемое/наблюдаемое состояние экипировки |
| `scheduler_decisions` | Вход, формула, победитель, причина, режим |
| `wake_queue` | Материализованные ближайшие события |
| `schema_migrations` | Версия схемы и применённые миграции |

### 12.2. Транзакционность и идемпотентность

- Сырой ответ и метаданные сохраняются до нормализации.
- Нормализация идёт транзакцией; проекции можно перестроить из сырого журнала.
- Наблюдение прогресса содержит уникальный `observationId`; повторная обработка не увеличивает счётчики.
- Завершение периода и начисление `completedPeriods` выполняются одной транзакцией.
- Перед записью snapshot — временный файл, `fsync`, атомарная замена.
- При падении посреди действия состояние остаётся `equip_pending`/`unknown`, а не «успешно экипировано».

### 12.3. Восстановление после перезапуска Windows

1. Загрузить схему и проекции.
2. Проверить незавершённые операции по журналу.
3. Для подтверждённых прогрессий сохранить завершённые периоды и `completedAt`.
4. Для периода, который был в процессе:
   - при наличии свежего подтверждённого наблюдения — продолжить по нему;
   - без источника прогресса — пересчитать локальное окно; если оно истекло, пометить период `reset`, не увеличивая завершённые;
   - если `nextPeriodAvailableAt` уже прошёл — перевести в `READY`.
5. Восстановить `equipped_state`: если нет подтверждения, установить `unknown`, а не предполагать старую экипировку.
6. Пересобрать `wake_queue` и объяснить пользователю, что изменилось за время простоя.

Приложение может восстановиться только после того, как Windows загрузилась, пользователь вошёл в систему и приложение/задача автозапуска стартовала. Спящий или выключенный ПК не начисляет watch time.

---

## 13. Обнаружение будущих кампаний

Поскольку официального каталога кампаний с правилами не найдено, обнаружение строится как многоэтапный конвейер:

1. **Наблюдение источника.** Периодический условный GET с ETag; сырой ответ и provenance сохраняются всегда. При `304` используется сохранённая копия без перезаписи полей.
2. **Дельта.** Новые/изменённые badge set/version, кампании, даты, условия.
3. **Структурная классификация.** Используются поля `availability`, `repeat`, `requiredMinutes`, `requiredSubs`, `watchTimeOnly`, `collection`, `evolvesFrom`, objectives, описание и наличие неизвестных ключей. Названия игр и кампаний не являются сигналами.
4. **Сборка графа.** Отдельные кампании с одинаковыми именами различаются по `campaignId`; эволюции связываются только через `evolvesFrom`; последовательности — только при достаточных признаках.
5. **Проверка противоречий.** Расхождения `requiredMinutes` с `availability.watch.minutes` и текстом, `repeat.times` с `watch.days`, неизвестные версии схемы переводят объект в `partial`/`conflicting`/`unknown`.
6. **Регистрация нового кандидата.** Событие «новая кампания», «новая форма», «изменились даты/условия», «неизвестное поле».
7. **Допуск в планирование.** Только после прохождения структурных проверок и с явными caveats. Неизвестные поля не блокируют хранение, но блокируют уверенное исполнение.

Полезные структурные признаки:

- `evolvesFrom` → ребро эволюции;
- `cost=FREE|PAID`, `requiredSubs`, `watchTimeOnly` → компоненты просмотра/подписки;
- `repeat.everyHours` + `repeat.times` → только кандидатный повторяющийся паттерн;
- `availability.watch={days,minutes}` → кандидатная периодическая watch-механика;
- `collection.chestSize`/`completeAll` → коллекционный компонент, но пустой объект `{chestSize:null,completeAll:false}` сигналом не является;
- objective «Already own …» + `evolvesFrom` → предусловие владения;
- описание с нумерацией «watching N days» → кандидатный номер этапа, а не длительность.

---

## 14. Документированные возможности и ограничения Twitch API

По проверенным официальным материалам на декабрь 2026:

| Механизм | Что даёт | Чего не даёт |
|---|---|---|
| Helix `GET /helix/chat/badges/global` | Глобальные badge definitions, версии, изображения | Кампании, даты, бесплатность, условия, прогресс, владение, экипировку |
| Helix `GET /helix/streams` | Live-статус, категория, зрители, метаданные стрима | Участие канала в кампании, drops-enabled, прогресс |
| EventSub | События каналов/стримов | Watch credit и прогресс Drops |
| IRC / chat | Отображаемые в чате значки | Полный инвентарь, подтверждение владения, экипировку, прогресс |
| Drops / Entitlements | Игровые Drops и выданные игровые предметы в рамках интеграции | Глобальные Twitch chat badges, просмотр, автоматическую экипировку |
| OAuth | Идентификация и scopes | Scope для начисления watch time или управления глобальными значками |
| Embed | Встроенный плеер | Гарантированный watch credit и API прогресса |

Ограничения:

- официального каталога всех кампаний и их правил не найдено;
- в проверенной документации нет API чтения пользовательского прогресса Daily Watch Progress;
- нет API чтения полного списка принадлежащих пользователю глобальных chat badges;
- нет API экипировки/смены значка;
- нет документированного способа начислять watch time без клиента просмотра;
- Helix имеет rate limits; адаптер должен уважать заголовки лимитов, `429` и `Retry-After`;
- Drops Alerts — сторонний источник с ETag/лимитами и недокументированным upstream; его данные не являются официальным подтверждением Twitch.

Формулировка «не найден в проверенной документации» точнее, чем утверждение о невозможности навсегда: если Twitch позже опубликует API, архитектура сможет подключить новый adapter без изменения модели.

---

## 15. Почему начисление watch time без браузера заблокировано

| Требуемая возможность | Статус | Причина |
|---|---|---|
| Начисление watch time без обычного клиента | Заблокировано | Нет документированного API; автоматизация просмотра contradicts Terms and is not a supported mechanism |
| Эмуляция просмотра/headless-браузер | Не допускается | Не является документированным способом получения credit; риск нарушения правил и недостоверного результата |
| Embed как замена | Не подтверждено | Не даёт API прогресса и не гарантирует, что Twitch зачтёт время |
| Чтение прогресса | Заблокировано | Нет viewer API; локальный таймер — только оценка |
| Чтение владения | Заблокировано | IRC показывает отображаемые значки, но не является инвентарём |
| Автоматическая экипировка | Заблокировано | Нет write API; официально действие выполняется пользователем в Drops-панели |
| Автоматическое переключение Pokémon | Заблокировано | Нельзя надёжно сменить экипировку и подтвердить результат |

Следствие: полноценный автономный цикл «сам смотрит → сам получает → сам экипирует → сам эволюционирует» **не реализуем на текущих документированных возможностях**. Реализуемы обнаружение, классификация, моделирование, планирование, объяснения, уведомления и восстановление локального состояния. Любая реализация, обещающая остальное без нового официального API, была бы вводящей в заблуждение.

---

## 16. Существующие файлы: текущие изменения и предполагаемая модификация

В рамках этой задачи **никакие файлы не изменялись**: ни `src/*`, ни документация, ни `data/*`, ни конфигурация. `sync`, сетевые вызовы API, коммиты и push не выполнялись. Ранее существовавшее несвязанное удаление `.env.example` не затрагивалось.

При будущей реализации (после отдельного разрешения) предполагаются:

| Файл | Что потребуется |
|---|---|
| `src/types.ts` | Заменить/дополнить `CandidateKind`, добавить `MechanicKind`, `RequirementComponent`, `WatchProgression`, `WatchPeriod`, `BadgeSequence`, `BadgeEvolution`, provenance, raw-поля, `EquippedBadgeState`, схему snapshot v2 |
| `src/classify.ts` | Структурный классификатор с несколькими механиками и компонентами; удалить/переработать неверную трактовку `N days` как `N×24ч` и признак пустого `collection` как коллекции |
| `src/sync.ts` | Сохранение сырых `requirement`/`availability`/`badge`, новый snapshot, миграция/совместимость, вызов новых стадий |
| `src/classify.test.ts` | Заменить/расширить 24 текущих теста под 43 обязательных сценария и структурные свойства |
| `src/sync.test.ts` | Проверки raw preservation, `304`, миграции и атомарной записи |
| `src/index.ts` | Режимы CLI/службы: discovery, planning, обслуживание; без скрытого исполнения |
| `README.md` | Актуализировать границы возможностей и режимы |
| `FEASIBILITY.md`, `OPEN_QUESTIONS.md` | Синхронизировать с принятой архитектурой и capability-матрицей |
| `ARCHITECTURE.md`, `IMPLEMENTATION_PLAN.md` | В текущем виде ориентированы на старую концепцию; требуют переработки, а не частичной подгонки |

`data/latest-snapshot.json` и `data/drops-alerts-cache.json` не следует править вручную; миграция должна выполняться приложением/тестами на копиях.

---

## 17. Новые модули и ответственность

```text
src/
  domain/
    provenance.ts          SourceClass, Confidence, Provenanced<T>
    mechanics.ts           MechanicKind, RequirementComponent
    watch-progression.ts   WatchProgression, WatchPeriod, переходы состояний
    sequences.ts           BadgeSequence
    evolution.ts           BadgeEvolution, построение графа
    equipped-state.ts      EquippedBadgeState
  classify/
    structural-classifier.ts   Признаки и компоненты без названий игр
    precedence.ts               Правила конфликтов и caveats
  planner/
    priority.ts            Формула и объяснение score
    rotation-scheduler.ts  Выбор следующей задачи, anti-thrash guards
    wake-queue.ts          Ближайшие события
  capability/
    registry.ts            Что подтверждено/недоступно
    gateway.ts             Единая точка исполнения/наблюдения
    proposal-only.ts       Безопасный исполнитель по умолчанию
  sources/
    drops-alerts-adapter.ts
    twitch-helix-adapter.ts
    source-normalizer.ts
  persistence/
    sqlite-store.ts
    migrations/
    snapshots.ts           Атомарная запись и чтение v1/v2
    recovery.ts
  runtime/
    app-loop.ts
    clock.ts               Тестируемые часы, детект скачков
    single-instance.ts
    windows-host.ts        Автозапуск/трей, без обхода ОС
```

Ключевой принцип: `planner`, `domain` и `persistence` не знают о Pokémon или GTA VI. Все особенности приходят из классифицированных компонентов и подтверждённых правил.

---

## 18. Миграция snapshot и старых данных

Текущий `data/latest-snapshot.json` — schema v1. В нём есть только ограниченный набор полей (`badgeDescription`, `badgeTitle`, `campaignId`, `campaignName`, `category`, `channelCount`, `channelListComplete`, `channelLogins`, `confidence`, `endAt`, `evidence`, `key`, `liveChannels`, `reasons`, `requiredMinutes`, `requiredSubs`, `setId`, `startAt`, `status`, `versionId`, `watchTimeOnly`). В нём отсутствуют `repeat`, `collection`, `evolvesFrom`, `availability`, `objectives`, raw-поля, `caveats`, `campaignGroups`.

Правила миграции:

1. **Версионирование.** Новый snapshot получает `schemaVersion: 2`; чтение поддерживает v1.
2. **Никакой фабрикации.** Недостающие поля из v1 не восстанавливаются догадками. Механика без доказательств получает `unknown`/`partial` и caveat «данные из старого snapshot».
3. **Сохранение исходника.** Перед миграцией создаётся резервная копия; старые поля не удаляются из сырого представления.
4. **Повторная классификация из кэша.** Если доступен `data/drops-alerts-cache.json`, проекции можно построить заново из сырых `requirement`/`availability` с provenance `third-party`, не выдавая это за официальное подтверждение.
5. **Идемпотентность.** Повторный запуск миграции не создаёт дубликатов и не перезаписывает более новые данные.
6. **Проверка.** После миграции snapshot валидируется: версия, обязательные raw-поля, отсутствие потерянных неизвестных ключей, корректность ссылок графа.

Старый snapshot не должен использоваться как единственный источник для планирования эволюций или GTA-этапов.

---

## 19. План тестирования: 43 обязательных сценария

Тесты используют fake clock, fake source/observer/executor и временные каталоги; реальные Twitch/Drops Alerts не вызываются. «Завершение» в тестах исполнения подтверждается только через fake authoritative observation; тесты планирования проверяют `estimated`.

### Pokémon — 13 сценариев

| № | Сценарий | Ожидаемый результат |
|---:|---|---|
| 1 | Бесплатная база (`pichu`, `piplup`) | `daily-watch`, нет subscription-компонента; 20 мин × 3 периода |
| 2 | Платная база (`bulbasaur`, `charmander`, `squirtle`, `munchlax`, `psyduck`, `slowpoke`, `gastly`) | `mixed`/`subscription`+`daily-watch`; подписка не покупается автоматически |
| 3 | Предусловие владения | Эволюция заблокирована без подтверждённого владения предыдущей формой |
| 4 | Предусловие экипировки | Без экипировки прогресс эволюции не считается; экипировка хранится отдельно от прогресса |
| 5 | 3 периода × 20 минут | `completedPeriods` растёт только после каждого полного периода; 60 минут не засчитываются одним блоком |
| 6 | Rolling 24h | Окно начинается с первого засчитанного просмотра, а не с полуночи; может пересекать две даты |
| 7 | Сброс незавершённого периода | По истечении окна без 20 минут период `reset`, `completedPeriods` не увеличивается |
| 8 | Сохранение завершённых периодов | Сброс/переключение/перезапуск не уменьшают уже завершённые периоды |
| 9 | Двухформная цепочка | `pichu→pikachu`, `psyduck→golduck`, `slowpoke→slowbro`, `munchlax→snorlax`: одно ребро, последняя форма завершает цепочку |
| 10 | Трёхформная цепочка | `bulbasaur→ivysaur→venusaur` и др.: второе ребро доступно только после получения/экипировки следующей формы |
| 11 | Межкампанийная цепочка | `piplup→prinplup`, `gastly→haunter` связываются через `evolvesFrom` при разных `campaignId` |
| 12 | Независимость прогрессий | Прогресс `bulbasaur→ivysaur` не меняет `ivysaur→venusaur` и другие задачи |
| 13 | Нет повторной покупки | Эволюция не создаёт новое subscription-требование даже при платной базе |

### Ротация — 11 сценариев

| № | Сценарий | Ожидаемый результат |
|---:|---|---|
| 14 | Несколько доступных Pokémon | Все хранятся независимо; активной выбирается одна по правилам механики |
| 15 | Ожидание | Задача в `WAITING_COOLDOWN` не активна; создаётся wake-up на `nextPeriodAvailableAt` |
| 16 | Переключение | После завершения/перехода в ожидание выбирается готовая другая задача |
| 17 | Возврат | После истечения ожидания прежняя задача снова доступна без потери своих периодов |
| 18 | Приоритеты | Проверяются дедлайн, риск периода, новая доступность, антиголодание; нет жёстко зашитых имён |
| 19 | Независимость при ротации | Переключение не переносит минуты/периоды между прогрессиями |
| 20 | Перезапуск | Состояние, ожидания и очередь событий восстанавливаются; локальные оценки не становятся подтверждёнными |
| 21 | Ошибка экипировки | Состояние не становится «экипировано», прогресс не растёт, backoff, нет бесконечных попыток |
| 22 | Ошибка переключения | Сохраняется прежнее подтверждённое состояние либо `unknown`; прогресс не теряется и не выдумывается |
| 23 | Нет повторов | Завершённый период/этап не планируется снова; повторное наблюдение идемпотентно |
| 24 | Следующая форма | Новая форма добавляется только после подтверждённого завершения предыдущей эволюции |

### GTA VI — 5 сценариев

| № | Сценарий | Ожидаемый результат |
|---:|---|---|
| 25 | 6 × 60 минут | Каждый бесплатный `*-chain` — отдельный этап с 60 минутами, а не 360 минут одним условием |
| 26 | 24h cooldown | Ожидание 24 часа начинается от `completedAt` этапа; ожидание не является просмотром; правило помечено `user-confirmed` |
| 27 | Порядок | Этапы 1–6 не пропускаются; `stageIndex` имеет кандидатную уверенность, пока не подтверждён машинно |
| 28 | Исключение `golden-iguana` | Не считается 7-м этапом; классифицируется как `mixed` с subscription/collection/watch-компонентами |
| 29 | Платные значки | `bleed-miami`, `scored-big`, `welcome-2-miami` — отдельные subscription/collection-награды, не этапы бесплатной цепочки |

### Универсальная модель — 14 сценариев

| № | Сценарий | Ожидаемый результат |
|---:|---|---|
| 30 | `direct-watch` | Простое watch-условие классифицируется без выдуманных периодов/ожиданий |
| 31 | `staged-watch` | Этапная цепочка распознаётся по структуре, а не по названию игры |
| 32 | Альтернативный интервал | `repeat.everyHours`, отличный от 24, сохраняется как параметр; 24 не зашито |
| 33 | Разные минуты этапов | Значения хранятся на уровне этапа; нет ложного единого `stageRequiredMinutes` |
| 34 | Независимые значки | Несколько наград одной кампании без доказанной последовательности не выстраиваются в этапы |
| 35 | Пустой `collection` | `{chestSize:null,completeAll:false}` не даёт коллекционного сигнала |
| 36 | Эволюция без cooldown | `evolvesFrom` без правила ожидания не создаёт 24-часовой cooldown |
| 37 | `repeat` без доказательства | Один `repeat` не доказывает ни этапность, ни cooldown; результат `unknown`/`partial` с caveat |
| 38 | Неизвестные поля | Неизвестный ключ сохраняется как `RequirementComponent(unknown)`, не удаляется, переводит в `partial`/`unknown` |
| 39 | Противоречия | Расхождения `repeat`/`watch`/описания дают `conflicting` и caveats без молчаливого выбора |
| 40 | Неизвестные имена | Переименованная кампания/игра классифицируется так же структурно |
| 41 | Дублирующиеся имена кампаний | Разные `campaignId` с одинаковым именем остаются разными; связи только по `evolvesFrom` |
| 42 | Сохранение сырых данных | `rawRequirement`, `rawAvailability`, `rawBadge` побайтно/структурно сохраняются при классификации, snapshot и `304` |
| 43 | Старый snapshot v1 | Читается без падения; отсутствующие поля помечаются `unknown`, механика не фабрикуется; возможна переклассификация из raw-кэша |

Дополнительно к 43 сценариям: property-based проверки идемпотентности, отсутствия переноса минут между прогрессиями, сохранения raw-данных, монотонности завершённых периодов; контрактные тесты адаптеров на 200/304/429/5xx; тесты аварийного завершения транзакций.

---

## 20. Последовательность реализации

До отдельного разрешения реализация не начинается. Предлагаемая последовательность:

| Этап | Содержание | Критерий готовности |
|---:|---|---|
| 0 | ADR по границам возможностей и режимам; фиксация блокеров | Явно запрещены обходы и фиктивные начисления |
| 1 | Domain-типы, provenance, raw-хранение, snapshot v2 и миграция v1 | Старые данные читаются, raw не теряется |
| 2 | Универсальный структурный классификатор и компоненты | Сценарии 30–43 зелёные |
| 3 | Граф последовательностей и эволюций | Сценарии 9–13, 27–29 зелёные |
| 4 | `WatchProgression` и переходы состояний | Сценарии 1–8 зелёные на fake observations |
| 5 | `PokemonRotationScheduler` и планировщик в `planning-only` | Сценарии 14–24, 25–26 зелёные в симуляции |
| 6 | SQLite, восстановление, очередь пробуждений | Тесты перезапуска и сбоев зелёные |
| 7 | Windows host, адаптеры источников, уведомления | Приложение работает без ручного ввода кампаний/каналов в пределах доступных данных |
| 8 | Исполнители/наблюдатели прогресса | Только при появлении официально документированного API; иначе этап остаётся заблокированным |

Этапы 1–7 дают полезный, честный продукт: обнаружение, классификацию, моделирование и планирование. Этап 8 нельзя заменить браузерной автоматизацией.

---

## 21. Открытые вопросы и риски

1. **Взаимодействие rolling-окна и 24-часового ожидания.** Официальные материалы говорят о 20 минутах в день 3 дня и rolling-окне; 24 часа после завершения периода подтверждены пользователем. Нужно ли `nextPeriodAvailableAt = completedAt + 24ч` или `periodEndsAt + ...`, пока не подтверждено официально.
2. **Непрерывность 20 минут.** Help Troubleshooting упоминает «20 continuous minutes»; неясно, сбрасывается ли прогресс при паузе до конца окна или только по истечении окна.
3. **Несколько задач в одном интервале.** Подтверждено ли, что просмотр может одновременно двигать несколько прогрессий, и при каких условиях.
4. **Источник прогресса, владения и экипировки.** Официального API не найдено; без него статус остаётся локальной оценкой.
5. **Начисление без браузера.** Ключевой продуктовый блокер; обходы недопустимы.
6. **Полнота Drops Alerts.** Возможны задержки, неполные поля, изменение upstream и ограничения использования; нужна юридическая/лицензионная проверка.
7. **Семантика дат.** Одна пара `startAt/endAt` не выражает отдельные сроки получения шара, открытия и завершения эволюции; значения из блогов и Drops Alerts могут расходиться.
8. **Случайность платных Poké Ball.** Официально три подписки гарантируют три значка; как именно распределяются награды, в машинных данных не выражено.
9. **Порядок GTA-этапов.** Восстанавливается из описаний и названий `*-chain`; отдельного машинного `stageIndex` нет.
10. **Неизвестные механики.** Новые поля и правила должны давать `unknown`, а не молчаливую неверную классификацию.
11. **Время и ОС.** Сон, смена часового пояса и ручная корректировка часов влияют на локальные окна; подтверждённые серверные timestamps имеют приоритет.
12. **Сроки кампаний.** Часть кампаний уже завершилась; эволюции и зимние кампании имеют разные даты окончания в разных источниках.
13. **Юридические ограничения.** Условия Twitch и сторонних источников должны проверяться до любого автоматического исполнения.

### Итоговая оценка реализуемости

| Возможность | Реализуемость | Основание | Что блокирует |
|---|---|---|---|
| Обнаружение кампаний | Реализуемо частично | Helix даёт определения значков, Drops Alerts — кандидатов кампаний; есть raw-кэш | Нет официального каталога кампаний; сторонний источник не гарантирует полноту и стабильность |
| Классификация механик | Реализуемо | Структурные поля и официальные описания позволяют строить компоненты, последовательности и caveats | Неполная документированность семантики; неизвестные поля требуют `unknown` |
| Поиск подходящих каналов | Реализуемо частично | Helix streams даёт live/категорию; список каналов есть в источнике | Нет официального API участия канала в кампании и drops-enabled |
| Проверка live-state | Реализуемо частично | Helix streams подтверждает live и категорию | Не подтверждает eligibility конкретного пользователя и кампании |
| Чтение пользовательского прогресса | Заблокировано | Нет документированного viewer API; локальный таймер — только оценка | Нет официального API Daily Watch Progress |
| Начисление watch time без браузера | Заблокировано | Нет документированного механизма; автоматизация просмотра недопустима | Нет API и поддержки со стороны Twitch; ограничения правил |
| Чтение принадлежащих значков | Заблокировано | IRC показывает отображаемое состояние, не инвентарь | Нет API инвентаря глобальных chat badges |
| Автоматическая экипировка | Заблокировано | Официально экипировка выполняется пользователем в панели | Нет документированного write API |
| Переключение Pokémon | Заблокировано | Требует смены экипировки и подтверждения | Нет API экипировки/чтения состояния; возможно только планирование |
| Автоматический планировщик | Реализуемо как планировщик | Модель, приоритеты, окна, очередь и восстановление не требуют API начисления | Реальное исполнение и подтверждение прогресса зависят от заблокированных возможностей |
| Восстановление после перезапуска | Реализуемо для локального состояния | SQLite-журнал, проекции, очередь событий и пересчёт окон | Удалённое состояние Twitch нельзя подтвердить без API; после простоя возможны только оценки |
