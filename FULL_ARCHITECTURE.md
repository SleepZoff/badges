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

type ConfirmationMethod = "authoritative-observation" | "user-confirmation";

interface BadgeRef {
  setId: string;
  versionId: string;
}

type PrerequisiteType = "ownership" | "equipped-badge" | "other-supported";

interface PrerequisiteRequirement {
  requirementId: string;               // стабильный ID в рамках progression
  progressionId: string;
  type: PrerequisiteType;
  requiredBadge: BadgeRef | null;      // null допустим только для other-supported
  expected: "owned" | "equipped" | "satisfied";
  verificationPolicy: {
    acceptedMethods: ConfirmationMethod[];
    maxAgeSeconds: number | null;      // null — срок не задан; иначе validUntil обязателен
  };
  descriptionCode: string;             // стабильный код для UI, не свободный текст
}

interface PrerequisiteVerification {
  verificationId: string;
  requirementId: string;
  state: "satisfied" | "failed";
  method: ConfirmationMethod;
  source: string;                      // id авторитетного наблюдателя либо "user"
  observedAt: string;
  validUntil: string | null;
  eventId: string;                     // идемпотентность обработки
}

interface PrerequisiteEvaluation {
  requirement: PrerequisiteRequirement;
  currentState: "unknown" | "satisfied" | "failed";
  currentVerification: PrerequisiteVerification | null;
  reasonCode: "satisfied" | "not-confirmed" | "confirmed-failed" | "expired" | "invalidated";
}

interface RequiredConfirmation {
  requirementId: string;
  type: PrerequisiteType;
  requiredBadge: BadgeRef | null;
  action:
    | "confirm-owned"
    | "confirm-not-owned"
    | "acquire-and-confirm-owned"
    | "confirm-equipped"
    | "provide-supported-verification";
  acceptedMethods: ConfirmationMethod[];
}

interface WatchProgression {
  progressionId: string;
  badgeKey: string;                    // целевой значок, сериализованный (setId, versionId)
  sourceBadgeKey: string | null;       // экипированный предыдущий значок для эволюции
  requirementIds: string[];            // ссылки на PrerequisiteRequirement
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

`WatchProgression` хранит исходные факты задачи и не содержит сводного `state` или `ownershipStatus`: подтверждения принадлежат требованиям и истории, а отображаемые оси и статус вычисляются в `ProgressionTaskView` (раздел 10.2). `PrerequisiteVerification` — последнее допустимое подтверждение требования; при его отсутствии, истечении срока или инвалидации текущее состояние требования равно `unknown`. `local-assumption` не является подтверждением и не может дать `satisfied`.

Правила:

1. **Локальный таймер не является доказательством зачёта.** Он может дать только `estimatedProgressMinutes`; состояние `completed-observed` допустимо лишь при авторитетном наблюдении прогресса/награды.
2. Если источник прогресса отсутствует, планировщик может работать в режиме `planning-only`: рассчитывать окна, cooldown, очередь, приоритеты, расписание и уведомления, но не заявлять, что период завершён или награда получена.
3. По окончании окна без подтверждённого завершения период получает статус `reset`; `completedPeriods` не увеличивается.
4. Завершённые периоды и `completedPeriods` сохраняются при смене экипировки, переключении на другого Pokémon и перезапуске.
5. Каждый переход `Bulbasaur → Ivysaur` и `Ivysaur → Venusaur` имеет **отдельный `progressionId`**; счётчики не объединяются.
6. Неподтверждённое или истёкшее владение/экипировка дают требованию состояние `unknown`, а подтверждённое невыполнение — `failed`. Если все требования `satisfied`, `prerequisiteStatus = satisfied`; если есть `failed` — `blocked-prerequisite`; иначе при наличии `unknown` — `needs-verification`. `needs-verification` и `blocked-prerequisite` не проходят `prerequisiteConfirmed`, поэтому для них `planningEligible = false` и `executionEligible = false`, но задача всегда остаётся в полной read-model и интерфейсе. `requiredConfirmations[]` и `unmetPrerequisites[]` содержат конкретные требования и действия; свободный текст `caveats` не является их заменой.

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
4. **Владение ≠ экипировка.** `requiresOwnership` как признак механики выводится из `evolvesFrom` и условия «Already own …» с уверенностью не выше `candidate` для сторонних данных; это не подтверждает фактическое владение пользователем. `requiresEquipped` подтверждается официальной статьёй/блогом Twitch и хранится отдельно; из одного `evolvesFrom` он не выводится.
5. **Коулдаун не выводится из ребра.** Наличие `evolvesFrom` не создаёт 24-часовое ожидание. Параметры ожидания берутся из подтверждённого правила конкретной механики/кампании.
6. **Неизвестный предшественник.** Если `evolvesFrom` ссылается на значок, которого нет в кэше, создаётся узел-заглушка `unresolvedOwnership`. Это не ошибка классификации и не разрешение начать эволюцию.
7. **Циклы и несколько родителей.** Цикл переводит граф в `conflicting`, автоматический порядок не строится. Для узла с несколькими родителями сохраняются все рёбра; трактовка «И»/«ИЛИ» не угадывается и помечается `unknown`, пока не появится подтверждение.
8. **Историчность.** Рёбра и значки завершившихся кампаний сохраняются: владение базовой формой не исчезает после окончания кампании, а новая эволюция может появиться позже в другой кампании.
9. **Отсутствие доказанной экипировки.** Если экипировка не подтверждена для незнакомой механики, ребро не получает `requiresEquipped=true`; оно остаётся `unknown`, и исполнитель не должен делать вывод «достаточно просто владеть».
10. **Статус владения пользователя отделён от ребра.** `requiresOwnership` описывает наличие предусловия в механике, а не факт владения пользователем. Фактическое подтверждение хранится в `ownership_confirmations` и оценивается как `PrerequisiteRequirement(type="ownership")` для конкретной progression: `owned` (валидное подтверждение) → `satisfied`; `not-owned` → `failed` (`BLOCKED_PREREQUISITE`); отсутствие/истечение подтверждения → `unknown` (`NEEDS_VERIFICATION`). Только `satisfied` допускает `planningEligible` и `executionEligible`; `failed` и `unknown` всегда видимы в `ProgressionTaskView` и не допускают запуск watch progression.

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
  desiredBadge: BadgeRef | null;
  observedBadge: BadgeRef | null;
  verification: "observed-authoritative" | "user-confirmed" | "local-assumption" | "unknown";
  confirmationMethod: ConfirmationMethod | null; // заполнен только для подтверждённого состояния
  source: string | null;                         // id наблюдателя либо "user"
  updatedAt: string;
  validUntil: string | null;
  caveats: string[];
}
```

`EquippedBadgeState` не является частью `WatchProgression`:

- прогрессия `bulbasaur → ivysaur` хранит свои периоды и минуты, даже когда экипирован другой значок;
- экипировка — отдельное глобальное состояние аккаунта;
- переключение экипировки не сбрасывает и не переносит прогресс;
- при исчезновении/неизвестности состояния экипировки все зависящие от неё действия блокируются, а не считаются выполненными;
- требованию экипировки удовлетворяет только подтверждённое состояние: `observed-authoritative` (метод `authoritative-observation`) либо `user-confirmed` (метод `user-confirmation`) для требуемого `BadgeRef`; `local-assumption` и `unknown` не проходят `prerequisiteConfirmed` и дают `NEEDS_VERIFICATION` (`requiredConfirmations` содержит `confirm-equipped`), `planningEligible = false` и `executionEligible = false`;
- изменения экипировки и подтверждения порождают события `EquippedBadgeConfirmed`/`EquippedBadgeChanged` и добавляются в `equipped_state_history`; это не даёт API Twitch на чтение или изменение экипировки, а лишь фиксирует локальное подтверждение пользователя или будущее авторитетное наблюдение.

### 9.3. Независимость и отсутствие смешивания

Инварианты:

- каждый переход `A → B` имеет собственный `progressionId` и собственные `WatchPeriod[]`;
- открытие Poké Ball исходной формы — ещё один отдельный прогресс, не равный прогрессу первой эволюции;
- минуты, периоды и `completedAt` никогда не копируются между прогрессиями;
- дублирующее наблюдение с тем же `observationId` идемпотентно и не увеличивает прогресс дважды;
- одна и та же запись наблюдения может быть связана с несколькими прогрессиями только через явные аллокации, если это подтверждено механикой;
- `completedPeriods` одной задачи не влияет на счётчик другой.

### 9.4. Представление пользователю

UI показывает **все** строки `ProgressionTaskView`, построенные из всех `WatchProgression`, включая исключённые из `planningEligible`: `READY`, `WAITING_COOLDOWN`, `NEEDS_VERIFICATION`, `BLOCKED_PREREQUISITE`, задачи с execution-overlay `BLOCKED_CAPABILITY`, `IN_PROGRESS_SALVAGEABLE`, `IN_PROGRESS_AT_RISK`, а также завершённые и истёкшие для истории. Исключение из очереди планирования никогда не означает исключение из пользовательского представления; планировщик применяет свои фильтры отдельно, но UI получает полный набор задач.

Для каждой задачи показываются:

- цель и предыдущая форма;
- основной `displayStatus` и все вторичные причины из `blockingReasons[]`, включая `BLOCKED_CAPABILITY`, если capability или режим не позволяют исполнение;
- `unmetPrerequisites[]` с типом требования, требуемым `(setId, versionId)`, состоянием `unknown`/`failed` и причиной (`not-confirmed`, `confirmed-failed`, `expired`, `invalidated`);
- `requiredConfirmations[]` — конкретное действие пользователя (`confirm-owned`, `confirm-not-owned`, `acquire-and-confirm-owned`, `confirm-equipped`, `provide-supported-verification`) и допустимый способ подтверждения;
- для `WAITING_COOLDOWN` — `nextPeriodAvailableAt` и время возобновления;
- подтверждённое или расчётное время, источник данных о прогрессе и пометку локальной оценки/плана;
- причину текущего приоритета, если задача участвует в планировании;
- доступные действия и, для `BLOCKED_CAPABILITY`, чего именно не хватает: capability или разрешения режима.

Свободный текст `caveats` может дополнять объяснение, но не заменяет `requiredConfirmations[]`, `unmetPrerequisites[]` и `blockingReasons[]`. В текущих условиях без официального API чтения прогресса интерфейс обязан помечать прогресс как локальную оценку/план, а не как подтверждённый Twitch.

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

Планировщик **не** является доказательством начисления watch time. Планировщик читает полную `ProgressionTaskView`, но применяет собственные фильтры `planningEligible`, `periodReady` и `executionEligible`; его очередь не является источником для пользовательского списка задач. В режиме `planning-only` он формирует рекомендации, очередь, расписание, cooldown и приоритеты по `planningEligible` задачам независимо от `executionCapabilityAvailable`. Исполнение возможно только через `CapabilityGateway`, если задача одновременно удовлетворяет `executionEligible`, а текущий режим разрешает действие. Отсутствие capability ограничивает исполнение, но не отключает планировщик и не скрывает задачи из read-model.

### 10.2. Допуск задачи, оси состояния и `ProgressionTaskView`

`ProgressionTaskView` — единая вычисляемая read-model, которая строится из **всех** `WatchProgression`, а не только из `planningEligible`. Она не является вторым источником истины и после перезапуска полностью пересобирается из сохранённых фактов. Планировщик применяет свои фильтры к этой read-model, но UI всегда получает полный набор задач; исключение из `planningEligible` никогда не означает исключение из пользовательского представления.

```ts
type PrerequisiteStatus = "satisfied" | "needs-verification" | "blocked-prerequisite";
type TemporalStatus = "ready" | "waiting-cooldown" | "in-progress" | "terminal";
type ProgressStatus =
  | "not-started"
  | "in-progress-salvageable"
  | "in-progress-at-risk"
  | "period-complete"
  | "completed-observed"
  | "completed-estimated"
  | "reset"
  | "expired"
  | "unknown";
type ExecutionConstraint = "none" | "blocked-capability";
type DisplayStatus =
  | "READY"
  | "WAITING_COOLDOWN"
  | "NEEDS_VERIFICATION"
  | "BLOCKED_PREREQUISITE"
  | "IN_PROGRESS_SALVAGEABLE"
  | "IN_PROGRESS_AT_RISK"
  | "COMPLETED"
  | "EXPIRED";

type BlockingReasonCode =
  | "PREREQUISITE_UNKNOWN"
  | "PREREQUISITE_FAILED"
  | "VERIFICATION_EXPIRED"
  | "COOLDOWN_ACTIVE"
  | "ROLLING_WINDOW_BLOCKS_START"
  | "CAPABILITY_UNAVAILABLE"
  | "EXECUTION_MODE_DISALLOWED"
  | "PERIOD_NOT_STARTABLE";

interface BlockingReason {
  code: BlockingReasonCode;
  axis: "prerequisite" | "temporal" | "execution";
  requirementId: string | null;
  availableAt: string | null;          // например, nextPeriodAvailableAt для cooldown
}

interface ProgressionTaskView {
  progressionId: string;
  badge: BadgeRef;
  sourceBadge: BadgeRef | null;

  prerequisiteStatus: PrerequisiteStatus;
  temporalStatus: TemporalStatus;
  progressStatus: ProgressStatus;
  executionConstraint: ExecutionConstraint;
  displayStatus: DisplayStatus;

  planningEligible: boolean;
  periodReady: boolean;
  executionEligible: boolean;

  unmetPrerequisites: PrerequisiteEvaluation[];
  requiredConfirmations: RequiredConfirmation[];
  blockingReasons: BlockingReason[];   // все актуальные причины, не только главная
  nextPeriodAvailableAt: string | null;
  riskSlackSeconds: number | null;
  derivedAt: string;
}
```

**Что хранится, а что вычисляется.** В SQLite как факты сохраняются `WatchProgression`, `WatchPeriod`, `PrerequisiteRequirement`, подтверждения/события и `EquippedBadgeState`/его история. `prerequisiteStatus`, `temporalStatus`, `progressStatus`, `executionConstraint`, `displayStatus`, `planningEligible`, `periodReady`, `executionEligible`, `unmetPrerequisites`, `requiredConfirmations` и `blockingReasons` являются вычисляемыми полями `ProgressionTaskView`; их кэш допустим только как производный и всегда пересобирается. Отдельного поля `WatchProgression.state` больше нет.

Различаются независимые понятия и формулы:

- `candidate(p,t)` — задача допустима как потенциальная: не завершена, не истекла, окно цели ещё не закрыто;
- `prerequisiteConfirmed(p,t)` — все `PrerequisiteRequirement` задачи имеют `currentState = satisfied` по действующим подтверждениям; `unknown`, истёкшее подтверждение, `local-assumption` и `failed` не проходят проверку;
- `planningEligible(p,t)` — задача может участвовать в очереди, расписании и расчёте приоритетов; не зависит от `periodReady` и `executionCapabilityAvailable`;
- `periodReady(p,t)` — временные условия позволяют начинать следующий период;
- `executionEligible(p,t)` — задача может быть передана исполнителю через `CapabilityGateway`.

```text
candidate(p, t) =
  не завершена
  и не истекла
  и окно цели ещё не закрыто

prerequisiteConfirmed(p, t) =
  для каждого requirement ∈ p.requirements:
    requirement.currentState = satisfied

planningEligible(p, t) =
  candidate(p, t)
  и prerequisiteConfirmed(p, t)

periodReady(p, t) =
  (период ещё не начинался или предыдущий период завершён)
  и следующий период ещё не начат
  и (nextPeriodAvailableAt отсутствует или nextPeriodAvailableAt <= t)
  и rollingWatchWindowAllowsPeriodStart(p, t)
  и остальные временные ограничения соблюдены

executionModeAllowed(t) =
  режим ∈ {observed, acting}
  и политика разрешает исполнение

executionEligible(p, t) =
  planningEligible(p, t)
  и periodReady(p, t)
  и executionCapabilityAvailable(p, t)
  и executionModeAllowed(t)

executionConstraint(p, t) =
  blocked-capability, если не executionCapabilityAvailable(p, t)
                       или не executionModeAllowed(t)
  иначе none
```

Пояснения к условиям:

- `prerequisiteStatus`: `satisfied`, если все требования `satisfied`; `blocked-prerequisite`, если хотя бы одно требование `failed`; `needs-verification`, если нет `failed`, но есть `unknown`/истёкшее/инвалидированное подтверждение. При конфликте равноприоритетных подтверждений требование остаётся `unknown`; авторитетное наблюдение имеет приоритет над пользовательским подтверждением. `unmetPrerequisites[]`, `requiredConfirmations[]` и `blockingReasons[]` перечисляют **все** невыполненные требования, а не только главное.
- `planningEligible` не требует `periodReady` и не зависит от наличия execution capability. Задача с подтверждёнными предусловиями, но активным cooldown остаётся доступной планировщику.
- `periodReady` учитывает cooldown (`nextPeriodAvailableAt`) и отдельно проверяет, допускает ли начало периода соответствующее rolling watch window. Это разные временные ограничения: `nextPeriodAvailableAt` задаёт ожидание после завершения (для Pokémon — 24 часа **[ПО]**), а rolling window определяет допустимость начала периода по правилам награды. Невыполнение любого из них даёт `periodReady = false` и соответствующую причину в `blockingReasons[]`.
- `executionEligible` — единственное условие передачи задачи исполнителю. Отсутствие execution capability или запрет режима делают его `false` и дают execution-overlay `BLOCKED_CAPABILITY`, но не влияют на `planningEligible`, `periodReady` или расчёт приоритетов.
- `executionModeAllowed(t)` истинно только в режимах `observed` и `acting` при разрешающей политике. В `discovery-only` и `planning-only` оно `false`, поэтому `executionEligible = false` и выставляется execution-overlay, но полная read-model и планирование в `planning-only` продолжают работать.
- В режимах `observed` и `acting` перед исполнением дополнительно проверяются: актуальность подтверждения владения (`satisfied`); актуальность и допустимость подтверждения экипировки (`observed-authoritative` или `user-confirmed`, соответствие требуемому значку `(setId, versionId)`); наличие `executionCapabilityAvailable`; разрешение `executionModeAllowed`; для `acting` — документированность и разрешённость конкретного действия `CapabilityGateway`. Неуспех любой проверки даёт `executionEligible = false`; планирование и read-model при этом продолжают работать.

Правило владения и экипировки:

- `OwnershipConfirmed` с валидным подтверждением (`owned`) → требование `satisfied`; `OwnershipDenied` (`not-owned`) → `failed`, что даёт `prerequisiteStatus = blocked-prerequisite` и `BLOCKED_PREREQUISITE`;
- отсутствие подтверждения, `VerificationExpired` или непринятый метод (`local-assumption`) → `unknown`, что даёт `prerequisiteStatus = needs-verification` и `NEEDS_VERIFICATION`;
- `EquippedBadgeConfirmed` для требуемого `BadgeRef` → требование `satisfied`; иной экипированный значок, `EquippedBadgeChanged` или `unknown` → `unknown`; `local-assumption` не является подтверждением;
- для типа `other-supported` действуют те же правила состояния и подтверждения; неизвестный тип не фабрикуется.

**Отображаемые состояния и execution-overlay:**

| Состояние | Как вычисляется и что означает |
|---|---|
| `NEEDS_VERIFICATION` | `prerequisiteStatus = needs-verification`; задача всегда видима, даже если одновременно активен cooldown или идёт период; `planningEligible = false`, `executionEligible = false`; `requiredConfirmations[]` содержит конкретные действия |
| `BLOCKED_PREREQUISITE` | `prerequisiteStatus = blocked-prerequisite`; подтверждённое невыполнение требования; задача всегда видима, `planningEligible = false`, `executionEligible = false`; `unmetPrerequisites[]` и `blockingReasons[]` объясняют причину |
| `WAITING_COOLDOWN` | предусловия подтверждены, `temporalStatus = waiting-cooldown`, `nextPeriodAvailableAt > t`; `planningEligible = true`, `periodReady = false`, `executionEligible = false`; задача остаётся в очереди планирования с временем возобновления |
| `READY` | `prerequisiteStatus = satisfied`, `temporalStatus = ready`, `planningEligible = true`, `periodReady = true`; базовое состояние сохраняется даже при execution-overlay `BLOCKED_CAPABILITY` |
| `IN_PROGRESS_SALVAGEABLE` | период начат, `slack >= riskMarginSeconds`; предусловия подтверждены, задача остаётся `planningEligible`; `periodReady = false` для следующего периода |
| `IN_PROGRESS_AT_RISK` | период начат, `slack < riskMarginSeconds` (включая отрицательный `slack`, когда период уже не спасается); `riskMarginSeconds` — конфигурируемый параметр, `R = 0` сигнализирует о невозможности завершить период; остальные условия те же |
| `COMPLETED` | цель подтверждённо завершена (`progressStatus = completed-observed`); история сохраняется |
| `EXPIRED` | целевое окно закрыто; `candidate = false`, `planningEligible = false`, `executionEligible = false`; история сохраняется |
| `BLOCKED_CAPABILITY` (execution-overlay) | `executionConstraint = blocked-capability` из-за отсутствия capability или запрета режима; **не является** значением `displayStatus` и не заменяет `READY`/`IN_PROGRESS_*`; отражается в `executionConstraint`, `blockingReasons[]` и вторичной метке интерфейса; planning readiness и `periodReady` сохраняются |

`BLOCKED_CAPABILITY` может присутствовать одновременно с любым базовым состоянием, включая `WAITING_COOLDOWN`, но никогда не подменяет его и не удаляет задачу из read-model. `IN_PROGRESS_SALVAGEABLE`/`IN_PROGRESS_AT_RISK` вычисляются из сохранённых `WatchPeriod` и текущего времени; `COMPLETED`/`EXPIRED` остаются в read-model для истории.

**Порядок вычисления `displayStatus`.** Сначала вычисляются все оси и полный список `blockingReasons[]`, затем главный статус:

1. Если цель подтверждённо завершена → `COMPLETED`; если целевое окно закрыто без завершения → `EXPIRED`.
2. Иначе если `prerequisiteStatus = blocked-prerequisite` → `BLOCKED_PREREQUISITE`.
3. Иначе если `prerequisiteStatus = needs-verification` → `NEEDS_VERIFICATION`.
4. Иначе если идёт активный период → `IN_PROGRESS_AT_RISK` при `slack < riskMarginSeconds`, иначе `IN_PROGRESS_SALVAGEABLE`.
5. Иначе если `temporalStatus = waiting-cooldown` → `WAITING_COOLDOWN`.
6. Иначе если `planningEligible = true` и `periodReady = true` → `READY`.
7. `executionConstraint = blocked-capability` не участвует в выборе главного `displayStatus`; он всегда добавляется в `blockingReasons[]` наряду с остальными причинами.

**Комбинации состояний.** Вторичные причины не теряются:

| Условия | Главный `displayStatus` | Оси и eligibility | Причины и поведение |
|---|---|---|---|
| `unknown ownership` + будущий cooldown | `NEEDS_VERIFICATION` | `prerequisiteStatus = needs-verification`, `temporalStatus = waiting-cooldown`; `planningEligible = false`, `periodReady = false`, `executionEligible = false` | `blockingReasons`: `PREREQUISITE_UNKNOWN` и `COOLDOWN_ACTIVE` с `availableAt = nextPeriodAvailableAt`; `nextPeriodAvailableAt` сохраняется. После `OwnershipConfirmed`: при ещё будущем cooldown → `WAITING_COOLDOWN`, после его истечения и допустимого rolling window → `READY` |
| `not-owned` + будущий cooldown | `BLOCKED_PREREQUISITE` | `prerequisiteStatus = blocked-prerequisite`, `temporalStatus = waiting-cooldown`; `planningEligible = false`, `periodReady = false`, `executionEligible = false` | `blockingReasons`: `PREREQUISITE_FAILED` и `COOLDOWN_ACTIVE`; cooldown не теряется. После получения значка и подтверждения → `WAITING_COOLDOWN` либо сразу `READY`, если cooldown уже прошёл и rolling window разрешает старт |
| Активный период + `unknown equipped state` | `NEEDS_VERIFICATION` | `prerequisiteStatus = needs-verification`, `temporalStatus = in-progress`; `planningEligible = false`, `periodReady = false`, `executionEligible = false` | `blockingReasons`: `PREREQUISITE_UNKNOWN` для экипировки; периоды, минуты и окна не стираются. После `EquippedBadgeConfirmed`: если окно ещё позволяет завершить период → `IN_PROGRESS_SALVAGEABLE/AT_RISK`; если окно истекло → пересчёт даёт `reset`/`EXPIRED` без фабрикации завершения |
| `in-progress` + отсутствие capability | `IN_PROGRESS_SALVAGEABLE` или `IN_PROGRESS_AT_RISK` | `temporalStatus = in-progress`, `executionConstraint = blocked-capability`; `planningEligible = true`, `periodReady = false`, `executionEligible = false` | `blockingReasons`: `CAPABILITY_UNAVAILABLE` (и/или `EXECUTION_MODE_DISALLOWED`); overlay не заменяет базовый статус и не исключает задачу из планирования |
| `READY` + отсутствие capability | `READY` | `prerequisiteStatus = satisfied`, `temporalStatus = ready`, `executionConstraint = blocked-capability`; `planningEligible = true`, `periodReady = true`, `executionEligible = false` | `blockingReasons`: `CAPABILITY_UNAVAILABLE` (и/или `EXECUTION_MODE_DISALLOWED`); задача сохраняет приоритет и место в плане, но не передаётся исполнителю |
| Несколько одновременно невыполненных prerequisites | `BLOCKED_PREREQUISITE`, если хотя бы одно `failed`; иначе `NEEDS_VERIFICATION` | `prerequisiteStatus` по правилу выше; `planningEligible = false`, `executionEligible = false` | `unmetPrerequisites[]`, `requiredConfirmations[]` и `blockingReasons[]` содержат все требования; при наличии `failed` и `unknown` главный статус — `BLOCKED_PREREQUISITE`, а необходимость подтверждения остаётся видимой как вторичная причина |

### 10.3. Формула приоритета

Оценка приоритета вычисляется для `planningEligible` задач, включая задачи в `WAITING_COOLDOWN`, чтобы планировать очередь и расчётное время возобновления. Наличие или отсутствие execution capability на оценку не влияет. Задачи `NEEDS_VERIFICATION` и `BLOCKED_PREREQUISITE` не входят в `planningEligible` и не участвуют в расчёте.

`WAITING_COOLDOWN` может оставаться в очереди ожидания с рассчитанным временем возобновления, но не выбирается как активная задача для немедленного исполнения, пока `periodReady = false` и `executionEligible = false`. Передача исполнителю дополнительно фильтруется по `executionEligible`:

```text
score(p, t) =
    3.0 * R(p, t)      // риск потери незавершённого периода
  + 1.5 * D(p, t)      // срочность ближайшего жёсткого дедлайна
  + 1.0 * N(p, t)      // бонус недавно открывшегося периода
  + 0.5 * C(p, t)      // ценность открытия следующих форм/этапов
  + 0.3 * F(p, t)      // антиголодание
  - 1.2 * S(p, t)      // стоимость переключения и риск лишней ротации
```

Правило одновременности: планировщик может хранить и оценивать несколько `planningEligible` задач, но исполнитель выбирает не более одной задачи с `executionEligible = true`, а один интервал просмотра не начисляется нескольким Pokémon одновременно без подтверждённой аллокации.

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
6. Если состояние экипировки неизвестно, соответствующий `PrerequisiteRequirement` имеет `currentState = unknown`, `prerequisiteStatus = needs-verification`, отображается `NEEDS_VERIFICATION`; для неё `planningEligible = false` и `executionEligible = false`, но задача остаётся в полной read-model. Исполнение блокируется до подтверждения, планировщик не считает переключение успешным.
7. Задача в `WAITING_COOLDOWN` не выбирается как активная для немедленного исполнения; её cooldown сохраняется в `nextPeriodAvailableAt` и `blockingReasons[]`. После наступления `nextPeriodAvailableAt` и при `periodReady = true` она может быть выбрана как активная для исполнения только при подтверждённых предусловиях и `executionEligible = true`; её участие в планировании и расчёт приоритета определяются `planningEligible`. Если одновременно есть `NEEDS_VERIFICATION` или `BLOCKED_PREREQUISITE`, главный статус и планировочная недопустимость определяются prerequisite-осью, а cooldown остаётся вторичной причиной.

### 10.5. Пример ротации

1. `bulbasaur → ivysaur`: период 2/3 завершён, начинается ожидание 24 часа. Задача остаётся `planningEligible`, но `periodReady = false`, `executionEligible = false`.
2. `pichu → pikachu`: предусловия подтверждены, `periodReady = true`; задача получает приоритет в планировании и может быть исполнена только при `executionEligible = true`.
3. Через 24 часа и при допустимом rolling window `bulbasaur → ivysaur` переходит в `READY` (`planningEligible = true`, `periodReady = true`) независимо от наличия execution capability; фактический запуск дополнительно требует `executionEligible = true`.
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
            ├─ PrerequisiteRequirement[] + confirmation events/history
            ▼
ProgressionTaskView (полная вычисляемая read-model всех WatchProgression)
            │
            ├──────────────────────────────► Windows host: tray/UI (полный набор задач)
            ▼
Planner/Scheduler → фильтры planningEligible/periodReady/executionEligible,
                    очередь, приоритет и объяснение
            │
            ▼
Capability Gateway ──► ProposalOnlyExecutor (сейчас)
            │          └─ DocumentedExecutor (только при наличии API)
            ▼
Observation Gateway + confirmation events: прогресс/владение/экипировка
            │
            ▼
SQLite event log + history + projections + wake-up queue
            │
            ▼
Windows host: tray/UI, уведомления, автозапуск, single-instance
```

### 11.2. Режимы работы

- **`discovery-only`** — сбор, сохранение и классификация кандидатов; `ProgressionTaskView` строится для всех существующих прогрессий и показывает причины блокировок, но планировочные рекомендации и исполнение не выполняются; `executionModeAllowed = false`, `executionEligible = false`.
- **`planning-only`** — полная read-model, расчёт окон, cooldown, приоритетов, очереди, расписания и уведомлений по `planningEligible` задачам независимо от `executionCapabilityAvailable`; `executionModeAllowed = false`, `executionEligible = false`, `CapabilityGateway` не вызывается; задачи с `NEEDS_VERIFICATION`/`BLOCKED_PREREQUISITE` остаются видимыми, но не входят в очередь планирования.
- **`observed`** — доступен официальный источник подтверждённого прогресса/владения/экипировки; read-model и планирование работают так же, а исполнение возможно только при `executionEligible = true`.
- **`acting`** — доступно документированное действие; включается только по возможностям, а не по названию игры, и требует `executionEligible = true`.

Текущая архитектура может безопасно реализовать первые два режима. Третий и четвёртый зависят от отсутствующих API. Отсутствие `CapabilityGateway` или execution capability не отключает планировщик и не скрывает задачи из read-model: `CapabilityGateway` проверяется отдельно перед исполнением. Пользовательское подтверждение владения/экипировки доступно как локальный источник и не выдаётся за API Twitch.

### 11.3. Основной цикл

Событийно-временной цикл:

1. Восстановить состояние из SQLite по разделу 12.3 и проверить незавершённые транзакции.
2. Просчитать ближайшее событие: конец окна, `nextPeriodAvailableAt`, `validUntil` подтверждения, дедлайн, время следующего опроса источника, а также входящее событие подтверждения.
3. Обработать поступившие `OwnershipConfirmed`, `OwnershipDenied`, `EquippedBadgeConfirmed`, `EquippedBadgeChanged`, `VerificationExpired` немедленно, не дожидаясь сетевого опроса, по разделу 11.4.
4. Получить/обновить сырые данные с учётом ETag, `Retry-After` и лимитов.
5. Переклассифицировать только изменившиеся сущности, сохранив неизменённые сырые поля.
6. Обновить граф и прогрессии; при необходимости создать/обновить `PrerequisiteRequirement` для зависимых задач.
7. Пересчитать все оси, `requiredConfirmations`, `unmetPrerequisites`, `blockingReasons`, `planningEligible`, `periodReady`, `executionEligible` и полную `ProgressionTaskView` для всех `WatchProgression`, включая завершённые и истёкшие.
8. Планировщик применяет свои фильтры к read-model, рассчитывает приоритеты и определяет задачу для плана и, при необходимости, кандидата на исполнение.
9. Если `executionEligible = true` и режим разрешает действие — выполнить одно действие через `CapabilityGateway`; иначе записать предложение, сохранить ожидание или уведомление.
10. Принять только подтверждённое наблюдение/подтверждение, сохранить его как событие/факт и немедленно запустить пересчёт по разделу 11.4.
11. Заснуть до ближайшего запланированного события или сигнала ОС.

Все таймеры — в UTC; локальное время только для отображения. Перевод часов и пробуждение после сна обнаруживаются и помечают локальные оценки как требующие пересчёта; после такого пробуждения read-model и подтверждения пересчитываются заново.

### 11.4. События подтверждения и автоматический пересчёт

Подтверждения существуют в двух не смешиваемых формах: `authoritative-observation` (будущий документированный наблюдатель) и `user-confirmation` (явное действие пользователя). Пользовательское подтверждение не выдаётся за API Twitch; архитектура не предполагает API Twitch для чтения или изменения владения/экипировки.

```ts
interface ConfirmationEventBase {
  eventId: string;                     // глобально уникальный ID события
  occurredAt: string;
  method: ConfirmationMethod;
  source: string;                      // "user" либо id авторитетного наблюдателя
  validUntil: string | null;
}

interface OwnershipConfirmed extends ConfirmationEventBase {
  type: "OwnershipConfirmed";
  badge: BadgeRef;                     // подтверждено владение (state = satisfied)
}

interface OwnershipDenied extends ConfirmationEventBase {
  type: "OwnershipDenied";             // эквивалент подтверждённого отсутствия
  badge: BadgeRef;                     // state = failed
}

interface EquippedBadgeConfirmed extends ConfirmationEventBase {
  type: "EquippedBadgeConfirmed";
  badge: BadgeRef;                     // подтверждено экипирование (state = satisfied)
}

interface EquippedBadgeChanged extends ConfirmationEventBase {
  type: "EquippedBadgeChanged";
  badge: BadgeRef | null;              // null — состояние экипировки неизвестно
  verification: "observed-authoritative" | "user-confirmed" | "unknown";
}

interface VerificationExpired {
  type: "VerificationExpired";
  requirementId: string;
  verificationId: string;
  expiredAt: string;
}
```

Обработка любого события выполняется немедленно и идемпотентно:

1. Сохранить событие в `processed_events` и в соответствующую историю (`ownership_confirmations`, `equipped_state_history` или `other_prerequisite_confirmations`); при уже существующем `eventId` вернуть сохранённый результат и не повторять изменения.
2. Обновить действующее подтверждение затронутых требований: `OwnershipConfirmed` → `satisfied` для ownership-требований этого `BadgeRef`; `OwnershipDenied` → `failed`; `EquippedBadgeConfirmed` → `satisfied` для equipped-badge-требований этого `BadgeRef`; `EquippedBadgeChanged` инвалидирует несовпадающие экипировочные требования или переводит их в `unknown`; `VerificationExpired` переводит конкретное требование в `unknown`.
3. Найти все зависимые `WatchProgression` через `requirementIds`/`prerequisite_requirements` (индекс по типу и `BadgeRef`) — одно событие может затронуть несколько независимых задач.
4. Пересчитать затронутые задачи: `PrerequisiteEvaluation`, `prerequisiteStatus`, `temporalStatus`, `progressStatus`, `executionConstraint`, `planningEligible`, `periodReady`, `executionEligible`.
5. Обновить `ProgressionTaskView` для затронутых и, при изменении глобальной экипировки, для всех экипировочно-зависимых задач; UI получает новый полный набор без ожидания следующего опроса.
6. Пересчитать очередь `PokemonRotationScheduler` и `scheduler_decisions` с новой read-model; задачи, ставшие `READY` или `WAITING_COOLDOWN`, учитываются по своим фильтрам.
7. Создать/обновить `wake_queue`: для ожидающей cooldown задачи сохранить/обновить wake-up на `nextPeriodAvailableAt`; для ставшей `READY` — ближайшее событие/пробуждение; устаревшие wake-up от инвалидированных состояний удалить идемпотентным upsert/delete.

Транзакционно сохраняются событие, история подтверждений и изменения `wake_queue`; вычисляемая read-model строится из согласованного состояния после применения события. Событие подтверждения будит runtime сразу (сигнал ОС/очередь событий), а не ждёт случайного следующего опроса источника.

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
| `watch_progressions` | Канонические факты задачи: identity, target, правила, периоды, `completedPeriods`, `nextPeriodAvailableAt`; без сводного `state` и без `ownershipStatus` |
| `watch_periods` | Периоды каждой progression; отдельные строки, минуты и окна не переносятся между progression |
| `prerequisite_requirements` | Определения `PrerequisiteRequirement`: `requirementId`, `progressionId`, тип, `BadgeRef`, ожидаемое условие и политика подтверждения |
| `ownership_confirmations` | Append-only история `OwnershipConfirmed`/`OwnershipDenied`: уникальный `eventId`, `BadgeRef`, состояние, метод, источник, `observedAt`, `validUntil` |
| `equipped_state_history` | Append-only история `EquippedBadgeConfirmed`/`EquippedBadgeChanged`, желаемое/наблюдаемое состояние, метод, источник, `observedAt`, `validUntil` |
| `other_prerequisite_confirmations` | Append-only подтверждения для реально поддержанных типов `other-supported`; неизвестные типы не создаются |
| `processed_events` | Реестр обработанных `eventId` и результата обработки для идемпотентности |
| `progress_observations` | Подтверждённые и расчётные наблюдения с `observation_id` |
| `scheduler_decisions` | Append-only вход, формула, версия/watermark read-model, победитель, причины, режим |
| `wake_queue` | Материализованные ближайшие события; идемпотентный upsert по progression/причине/времени, пересобирается из фактов |
| `schema_migrations` | Версия схемы и применённые миграции |

`ProgressionTaskView` не обязательна как физическая таблица: она вычисляется из перечисленных фактов. Если используется материализованный кэш, он помечается производным, не считается источником истины и полностью пересобирается после перезапуска. Для владения не создаётся отдельная изменяемая колонка в `watch_progressions`: история `ownership_confirmations` и `prerequisite_requirements` достаточны для вычисления текущего состояния.

### 12.2. Транзакционность и идемпотентность

- Сырой ответ и метаданные сохраняются до нормализации.
- Нормализация идёт транзакцией; проекции можно перестроить из сырого журнала.
- Наблюдение прогресса содержит уникальный `observationId`; повторная обработка не увеличивает счётчики.
- Завершение периода и начисление `completedPeriods` выполняются одной транзакцией; периоды и минуты принадлежат только своей `progressionId`.
- Событие подтверждения сохраняется в `processed_events` и типовой истории один раз; повторный `eventId` не добавляет запись, не меняет состояние и не дублирует wake-up/решение планировщика.
- Событие, подтверждение в истории и изменение `wake_queue` сохраняются транзакцией; вычисляемая `ProgressionTaskView` и очередь планировщика пересчитываются из согласованного состояния.
- `VerificationExpired` генерируется детерминированно при `validUntil <= t`, получает стабильный `eventId` и обрабатывается идемпотентно; повторный таймер не создаёт повторных изменений.
- Перед записью snapshot — временный файл, `fsync`, атомарная замена.
- При падении посреди действия состояние остаётся `equip_pending`/`unknown`, а не «успешно экипировано».

### 12.3. Восстановление после перезапуска Windows

Восстановление сначала загружает исходные факты и только затем вычисляет производные статусы. Сохранённые `state`/eligibility из кэша не принимаются на веру.

1. Загрузить все `WatchProgression` и `WatchPeriod` (включая завершённые, истёкшие и приостановленные).
2. Загрузить историю ownership/equipped confirmations (`ownership_confirmations`, `equipped_state_history`, `other_prerequisite_confirmations`, `processed_events`).
3. Проверить актуальность подтверждений на текущее UTC-время: `validUntil <= t` пометить истёкшими, `VerificationExpired` применить идемпотентно; `local-assumption` подтверждением не считать.
4. Восстановить `EquippedBadgeState` из последней валидной записи истории; если подтверждения нет или оно истекло — `unknown`, а не предположение о старой экипировке.
5. Пересчитать все `PrerequisiteRequirement` и `PrerequisiteEvaluation` из требований и валидной истории; получить `prerequisiteStatus`, `unmetPrerequisites[]` и `requiredConfirmations[]` для каждой задачи.
6. Пересчитать `temporalStatus` и cooldown по периодам, `nextPeriodAvailableAt`, rolling window и текущему времени; cooldown сохраняет `availableAt`, но не делает задачу планировочно допустимой без подтверждённых prerequisites.
7. Пересчитать `executionConstraint`, `executionEligible` и `blockingReasons` по capability и режиму; `BLOCKED_CAPABILITY` остаётся только execution-overlay.
8. Сформировать полную `ProgressionTaskView` для всех `WatchProgression`: восстановить `READY`, `WAITING_COOLDOWN`, `NEEDS_VERIFICATION`, `BLOCKED_PREREQUISITE`, `IN_PROGRESS_SALVAGEABLE`/`IN_PROGRESS_AT_RISK`, `COMPLETED`, `EXPIRED` и все вторичные причины. Если prerequisites неизвестны или подтверждённо не выполнены, главный статус не может быть `WAITING_COOLDOWN`/`READY`, даже если `nextPeriodAvailableAt` в будущем.
9. Восстановить/пересобрать `wake_queue` из вычисленных временных состояний: cooldown wake-up создаётся для задачи с cooldown, но не делает её `planningEligible`; устаревшие записи удаляются, дубликаты не создаются.
10. Пересчитать очередь и решения `PokemonRotationScheduler` из полной read-model; планировщик получает только свои отфильтрованные наборы, а UI — полный набор задач. Объяснить пользователю, что изменилось за время простоя.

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
| Начисление watch time без обычного клиента | Заблокировано | Поддерживаемый публичный API для такого сценария в изученной документации не обнаружен; подтверждённый технический способ отсутствует. Юридическая/договорная допустимость отдельно не оценивалась |
| Эмуляция просмотра/headless-браузер | Не подтверждено | Не является документированным способом получения credit; подтверждения зачёта watch time нет. Юридическая/договорная оценка не проводилась |
| Embed как замена | Не подтверждено | Не даёт API прогресса и не гарантирует, что Twitch зачтёт время |
| Чтение прогресса | Заблокировано | Нет viewer API; локальный таймер — только оценка |
| Чтение владения | Заблокировано | IRC показывает отображаемые значки, но не является инвентарём |
| Автоматическая экипировка | Заблокировано | Нет write API; официально действие выполняется пользователем в Drops-панели |
| Автоматическое переключение Pokémon | Заблокировано | Нельзя надёжно сменить экипировку и подтвердить результат |

Следует различать три вопроса:

1. отсутствие документированного API;
2. отсутствие подтверждённого технического способа;
3. юридическую или договорную оценку допустимости.

Первые два не являются доказательством третьего. В этом документе категоричный вывод о нарушении Twitch Terms of Service не делается, поскольку точная авторитетная ссылка на конкретный пункт действующих условий не проверялась. Поддерживаемый публичный API для такого сценария в изученной документации не обнаружен. Поэтому реализация browserless watch-time accrual остаётся неподтверждённой и не должна считаться доступной функцией.

Следствие: полноценный автономный цикл «сам смотрит → сам получает → сам экипирует → сам эволюционирует» **не реализуем на текущих документированных возможностях**. Реализуемы обнаружение, классификация, моделирование, планирование, объяснения, уведомления и восстановление локального состояния. Любая реализация, обещающая остальное без подтверждённого механизма, не имела бы документированного основания.

---

## 16. Существующие файлы: текущие изменения и предполагаемая модификация

В рамках этой задачи **никакие файлы не изменялись**: ни `src/*`, ни документация, ни `data/*`, ни конфигурация. `sync`, сетевые вызовы API, коммиты и push не выполнялись. Ранее существовавшее несвязанное удаление `.env.example` не затрагивалось.

При будущей реализации (после отдельного разрешения) предполагаются:

| Файл | Что потребуется |
|---|---|
| `src/types.ts` | Заменить/дополнить `CandidateKind`, добавить `MechanicKind`, `RequirementComponent`, `WatchProgression`, `WatchPeriod`, `BadgeRef`, `PrerequisiteRequirement`, `PrerequisiteVerification`, `PrerequisiteEvaluation`, `ProgressionTaskView`, события подтверждения, `BadgeSequence`, `BadgeEvolution`, provenance, raw-поля, `EquippedBadgeState`, схему snapshot v2 |
| `src/classify.ts` | Структурный классификатор с несколькими механиками и компонентами; удалить/переработать неверную трактовку `N days` как `N×24ч` и признак пустого `collection` как коллекции |
| `src/sync.ts` | Сохранение сырых `requirement`/`availability`/`badge`, новый snapshot, миграция/совместимость, вызов новых стадий |
| `src/classify.test.ts` | Заменить/расширить 24 текущих теста под 67 обязательных сценариев и структурные свойства |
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
    prerequisites.ts       PrerequisiteRequirement, PrerequisiteVerification,
                           PrerequisiteEvaluation, BadgeRef
    confirmation-events.ts OwnershipConfirmed/Denied, EquippedBadgeConfirmed/Changed,
                           VerificationExpired; идемпотентная обработка
    watch-progression.ts   WatchProgression, WatchPeriod, исходные факты задачи
    task-view.ts           ProgressionTaskView, оси состояний, порядок displayStatus,
                           blockingReasons, read-model всех задач
    sequences.ts           BadgeSequence
    evolution.ts           BadgeEvolution, построение графа
    equipped-state.ts      EquippedBadgeState
  classify/
    structural-classifier.ts   Признаки и компоненты без названий игр
    precedence.ts               Правила конфликтов и caveats
  planner/
    priority.ts            Формула и объяснение score
    rotation-scheduler.ts  Выбор следующей задачи, anti-thrash guards; фильтры read-model
    wake-queue.ts          Ближайшие события; идемпотентный upsert/rebuild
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
7. **Производные поля не восстанавливаются как факты.** Если в промежуточных данных встречаются сохранённые `state`, `ownershipStatus`, `planningEligible` или иные вычисляемые поля, они отбрасываются как кэш и пересчитываются из `WatchPeriod`, `PrerequisiteRequirement` и истории подтверждений. При отсутствии истории владения/экипировки требования получают `unknown` и отображаются как `NEEDS_VERIFICATION`, а не как подтверждённые.

Старый snapshot не должен использоваться как единственный источник для планирования эволюций или GTA-этапов.

---

## 19. План тестирования: 67 обязательных сценариев

Тесты используют fake clock, fake source/observer/executor и временные каталоги; реальные Twitch/Drops Alerts не вызываются. «Завершение» в тестах исполнения подтверждается только через fake authoritative observation; тесты планирования проверяют `estimated`.

### Pokémon — 13 сценариев

| № | Сценарий | Ожидаемый результат |
|---:|---|---|
| 1 | Бесплатная база (`pichu`, `piplup`) | `daily-watch`, нет subscription-компонента; 20 мин × 3 периода |
| 2 | Платная база (`bulbasaur`, `charmander`, `squirtle`, `munchlax`, `psyduck`, `slowpoke`, `gastly`) | `mixed`/`subscription`+`daily-watch`; подписка не покупается автоматически |
| 3 | Предусловие владения | `confirmed not owned` → `BLOCKED_PREREQUISITE`; `unknown ownership` → `NEEDS_VERIFICATION`, `prerequisiteConfirmed = false`, `planningEligible = false`, `executionEligible = false`; только `confirmed ownership` проходит проверку предусловия |
| 4 | Предусловие экипировки | `unknown`/`local-assumption` → `NEEDS_VERIFICATION`, `planningEligible = false`, `executionEligible = false`; подтверждённая обязательная экипировка требуется для `prerequisiteConfirmed`; экипировка хранится отдельно от прогресса |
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
| 15 | Ожидание | Задача в `WAITING_COOLDOWN` не выбирается как активная для немедленного исполнения, но остаётся доступной планировщику; создаётся wake-up на `nextPeriodAvailableAt` |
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

### Готовность к планированию, cooldown и исполнению — 8 сценариев

| № | Сценарий | Ожидаемый результат |
|---:|---|---|
| 44 | Активный cooldown в планировании | При подтверждённых prerequisites и `nextPeriodAvailableAt > t`: `planningEligible = true`, задача остаётся в очереди планирования, но `periodReady = false` и состояние `WAITING_COOLDOWN` |
| 45 | Истечение cooldown | При `nextPeriodAvailableAt <= t`, допустимом rolling window и остальных выполненных условиях: `periodReady = true`, состояние `READY`, `planningEligible = true` независимо от наличия execution capability |
| 46 | `planning-only` без capability | Execution capability отсутствует, режим `planning-only`: задача с подтверждёнными prerequisites и `periodReady = true` имеет `planningEligible = true`, входит в очередь и получает приоритет; `executionEligible = false`, `CapabilityGateway` не вызывается |
| 47 | Расписание без execution capability | Отсутствие execution capability не блокирует расчёт расписания, окон, очереди, времени возобновления и уведомлений; оно влияет только на `executionEligible` |
| 48 | Запрет исполнения без capability или в `planning-only` | При `planningEligible = true`, `periodReady = true`, но `executionCapabilityAvailable = false` (или capability есть, а режим `planning-only`/`executionModeAllowed = false`) `executionEligible = false`, исполнитель не вызывается |
| 49 | Неизвестное владение или экипировка | `unknown ownership`, а также `unknown` или `local-assumption` для обязательной экипировки не проходят `prerequisiteConfirmed`: `NEEDS_VERIFICATION`, `planningEligible = false`, `executionEligible = false`; watch progression не запускается |
| 50 | `WAITING_COOLDOWN` не выбирается для исполнения | При `nextPeriodAvailableAt > t` задача остаётся в очереди ожидания с wake-up на `nextPeriodAvailableAt`, не выбирается как активная для немедленного исполнения и не получает `executionEligible = true` |
| 51 | Выбор после cooldown | После наступления `nextPeriodAvailableAt` при подтверждённых prerequisites и допустимом rolling window задача переходит в `READY` и может быть выбрана планировщиком как активная для исполнения; при наличии capability и разрешающего режима `executionEligible = true`, иначе остаётся готовой к планированию, но не к исполнению |

### Полная read-model, подтверждения и recovery — 16 сценариев

| № | Сценарий | Ожидаемый результат |
|---:|---|---|
| 52 | Видимость всех категорий | `ProgressionTaskView` содержит все `WatchProgression`: `READY`, `WAITING_COOLDOWN`, `NEEDS_VERIFICATION`, `BLOCKED_PREREQUISITE`, задачи с `BLOCKED_CAPABILITY`, `IN_PROGRESS_SALVAGEABLE`, `IN_PROGRESS_AT_RISK`, завершённые и истёкшие; исключение из `planningEligible` не исключает строку из read-model, а планировщик получает только свой отфильтрованный набор |
| 53 | Несколько причин и несколько unmet prerequisites | При одновременных `unknown ownership`, `unknown equipped`, активном cooldown и отсутствии capability главный статус `NEEDS_VERIFICATION` (или `BLOCKED_PREREQUISITE`, если есть `failed`), но `unmetPrerequisites[]`, `requiredConfirmations[]` и `blockingReasons[]` перечисляют все причины, включая `COOLDOWN_ACTIVE`, `CAPABILITY_UNAVAILABLE` и оба требования |
| 54 | Подтверждение ownership | `unknown ownership` → пользовательское `OwnershipConfirmed` → событие сохранено, затронутые требования `satisfied`, пересчёт выполняется сразу без ожидания опроса источника; при остальных выполненных условиях задача переходит в `READY` |
| 55 | Подтверждение equipped badge | `unknown equipped state` → пользовательское `EquippedBadgeConfirmed` для требуемого `BadgeRef` → немедленный пересчёт; `local-assumption` и `unknown` не считаются подтверждением, а после валидного подтверждения задача может перейти в `READY` |
| 56 | Снятие `BLOCKED_PREREQUISITE` после получения значка | `not-owned` + будущий cooldown → `BLOCKED_PREREQUISITE`, cooldown виден вторичной причиной; после получения значка и `OwnershipConfirmed` задача автоматически теряет prerequisite-блокировку, переходит в `WAITING_COOLDOWN` с сохранённым `nextPeriodAvailableAt`, затем в `READY` |
| 57 | Разделение источников подтверждения | `user-confirmation` и `authoritative-observation` сохраняются разными методами/источниками; авторитетное наблюдение имеет приоритет при конфликте, равноприоритетный конфликт оставляет требование `unknown`; тест не обращается к несуществующему API Twitch для владения/экипировки |
| 58 | `READY` + отсутствие capability | `displayStatus = READY`, `planningEligible = true`, `periodReady = true`, `executionConstraint = blocked-capability`, `executionEligible = false`; `blockingReasons` содержит `CAPABILITY_UNAVAILABLE`, приоритет и место в плане сохраняются, overlay не заменяет `READY` |
| 59 | `IN_PROGRESS` + отсутствие capability | `displayStatus` остаётся `IN_PROGRESS_SALVAGEABLE` или `IN_PROGRESS_AT_RISK`, `planningEligible = true`, `periodReady = false`, `executionConstraint = blocked-capability`, `executionEligible = false`; overlay не заменяет базовый статус |
| 60 | Активный период + неизвестная экипировка | `displayStatus = NEEDS_VERIFICATION`, периоды/минуты/окна сохраняются; после `EquippedBadgeConfirmed` до конца окна задача возвращается в `IN_PROGRESS_*`, а если окно истекло — период становится `reset`/`EXPIRED` без фабрикации завершения |
| 61 | Recovery всех комбинаций | После перезапуска с сохранёнными `NEEDS_VERIFICATION`, `BLOCKED_PREREQUISITE`, `WAITING_COOLDOWN`, `READY` и capability-overlay recovery выполняет шаги 1–10 раздела 12.3: пересобирает `PrerequisiteEvaluation`, оси и полную read-model; `WAITING_COOLDOWN` с неизвестными/невыполненными prerequisites не становится `planningEligible` |
| 62 | Recovery истории, wake-up и очереди | После перезапуска история подтверждений и `equipped_state_history` сохраняются, `wake_queue` пересобирается с cooldown wake-up без дублей, `PokemonRotationScheduler` пересчитывает очередь из read-model; кэш `state`/eligibility не используется как истина |
| 63 | Несколько Pokémon с независимыми progressions | Несколько Pokémon одновременно находятся в разных состояниях (`READY`, `WAITING_COOLDOWN`, `NEEDS_VERIFICATION`, `IN_PROGRESS_*`); подтверждение или блокировка одного не меняет периоды, минуты и счётчики другого; все строки остаются в read-model |
| 64 | Одно подтверждение влияет на несколько задач | `OwnershipConfirmed` для одного значка удовлетворяет ownership-требования нескольких независимых `WatchProgression`; пересчитываются все зависимые задачи, но их периоды и прогресс остаются раздельными |
| 65 | Повторная обработка события | Повторный `eventId` для `OwnershipConfirmed`, `EquippedBadgeConfirmed` или `VerificationExpired` не добавляет запись в историю, не меняет read-model/периоды, не дублирует `wake_queue` и `scheduler_decisions`; результат обработки идемпотентен |
| 66 | Истечение подтверждения | При `validUntil <= t` генерируется `VerificationExpired`; требование становится `unknown`, задача переходит в `NEEDS_VERIFICATION` с `requiredConfirmations`, удаляется из очереди планирования, но остаётся в read-model; до истечения статус не меняется |
| 67 | История подтверждений и изоляция прогрессий | `ownership_confirmations` и `equipped_state_history` сохраняют тип, метод, источник, `observedAt`, `validUntil` и `eventId`; повторная запись не дублируется; периоды и минуты не переносятся между `progressionId`, а `watch_progressions` не содержит сводного `state` |

Дополнительно к 67 сценариям: property-based проверки идемпотентности, отсутствия переноса минут между прогрессиями, сохранения raw-данных, монотонности завершённых периодов; контрактные тесты адаптеров на 200/304/429/5xx; тесты аварийного завершения транзакций.

---

## 20. Последовательность реализации

До отдельного разрешения реализация не начинается. Предлагаемая последовательность:

| Этап | Содержание | Критерий готовности |
|---:|---|---|
| 0 | ADR по границам возможностей, режимам и разделению технической и юридической оценки; фиксация блокеров | Неподтверждённые возможности не считаются доступными; обходы и фиктивные начисления не проектируются |
| 1 | Domain-типы, provenance, raw-хранение, snapshot v2 и миграция v1 | Старые данные читаются, raw не теряется; производные `state`/eligibility не восстанавливаются как факты |
| 2 | Универсальный структурный классификатор и компоненты | Сценарии 30–43 зелёные |
| 3 | Граф последовательностей и эволюций | Сценарии 9–13, 27–29 зелёные |
| 4 | `WatchProgression`, `WatchPeriod`, `PrerequisiteRequirement`/`PrerequisiteVerification`, события подтверждения, оси и `ProgressionTaskView` | Сценарии 1–8, 44–45, 49, 52–57 зелёные на fake observations, подтверждениях и fake clock |
| 5 | `PokemonRotationScheduler` и планировщик в `planning-only` поверх полной read-model | Сценарии 14–24, 25–26, 44–51, 58–60, 64–66 зелёные; очередь и приоритеты работают без execution capability, а UI получает полный набор |
| 6 | SQLite, история подтверждений, восстановление, очередь пробуждений | Сценарии 20, 61–63, 65, 67 зелёные; read-model пересобирается после перезапуска, cooldown не делает задачу planningEligible без prerequisites |
| 7 | Windows host, адаптеры источников, уведомления и полное представление задач | Приложение работает без ручного ввода кампаний/каналов в пределах доступных данных; сценарии 46–48, 50–53, 58–63 проходят без execution capability и показывают все категории и причины блокировок |
| 8 | Исполнители/наблюдатели прогресса | Только при появлении официально документированного API; передача исполнителю требует `executionEligible = true`, иначе этап остаётся заблокированным; пользовательское подтверждение не подменяет API |

Этапы 1–7 дают полезный, честный продукт: обнаружение, классификацию, моделирование и планирование. Этап 8 не подменяется браузерной автоматизацией: она не является подтверждённым способом получения watch credit.

---

## 21. Открытые вопросы и риски

1. **Взаимодействие rolling-окна и 24-часового ожидания.** Официальные материалы говорят о 20 минутах в день 3 дня и rolling-окне; 24 часа после завершения периода подтверждены пользователем. Нужно ли `nextPeriodAvailableAt = completedAt + 24ч` или `periodEndsAt + ...`, пока не подтверждено официально.
2. **Непрерывность 20 минут.** Help Troubleshooting упоминает «20 continuous minutes»; неясно, сбрасывается ли прогресс при паузе до конца окна или только по истечении окна.
3. **Несколько задач в одном интервале.** Подтверждено ли, что просмотр может одновременно двигать несколько прогрессий, и при каких условиях.
4. **Источник прогресса, владения и экипировки.** Официального API не найдено; без него статус остаётся локальной оценкой.
5. **Начисление без браузера.** Ключевой продуктовый блокер: поддерживаемый публичный API не обнаружен; юридическая/договорная допустимость отдельно не оценивалась.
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
| Проверка live-state | Реализуемо частично | Helix streams подтверждает live и категорию | Не подтверждает, имеет ли конкретный пользователь право на участие в кампании |
| Чтение пользовательского прогресса | Заблокировано | Нет документированного viewer API; локальный таймер — только оценка | Нет официального API Daily Watch Progress |
| Начисление watch time без браузера | Заблокировано | Поддерживаемый публичный API в изученной документации не обнаружен; подтверждённый технический способ отсутствует; юридическая/договорная допустимость не оценивалась | Не обнаружен документированный API/механизм начисления без реального просмотра через предусмотренный Twitch механизм |
| Чтение принадлежащих значков | Заблокировано | IRC показывает отображаемое состояние, не инвентарь | Нет API инвентаря глобальных chat badges |
| Автоматическая экипировка | Заблокировано | Официально экипировка выполняется пользователем в панели | Нет документированного write API |
| Переключение Pokémon | Заблокировано | Требует смены экипировки и подтверждения | Нет API экипировки/чтения состояния; возможно только планирование и локальное подтверждение |
| Полная read-model и подтверждения | Реализуемо локально | `ProgressionTaskView` строится из всех `WatchProgression`; `ownership_confirmations`/`equipped_state_history`, события подтверждения и recovery пересобирают оси, причины блокировок и очередь | Авторитетное подтверждение владения/экипировки через Twitch API не найдено; пользовательское подтверждение остаётся локальным и явно отличается от наблюдения |
| Автоматический планировщик | Реализуемо как планировщик | `ProgressionTaskView`, `planningEligible`, `periodReady`, очередь, приоритеты и расписание работают без execution capability; исключённые из планирования задачи остаются видимыми | Реальное исполнение требует `executionEligible = true`, подтверждённых ownership/equip и доступного capability; автоначисление и подтверждение прогресса заблокированы |
| Восстановление после перезапуска | Реализуемо для локального состояния | SQLite-факты и история подтверждений загружаются первыми, затем пересчитываются prerequisites, temporal/execution-оси, полная read-model, `wake_queue` и очередь; `WAITING_COOLDOWN` без подтверждённых prerequisites не становится planningEligible | Удалённое состояние Twitch нельзя подтвердить без API; после простоя возможны только оценки, а истёкшие подтверждения требуют нового подтверждения |
