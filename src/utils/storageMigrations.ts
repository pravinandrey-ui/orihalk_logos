import {
  DEFAULT_PIPELINE_ID,
  type PersistedPipelines,
  type Pipeline,
  type PipelineStage,
} from '../types/pipeline';
import { DEFAULT_EXTERNAL_CHAT_ID } from '../data/externalChats';
import { LEGACY_PIPELINES_V2 } from '../data/legacyPipelinesV2';
import { LEGACY_DEEP_V7 } from '../data/legacyPipelinesV7';
import { ARCHIVED_PIPELINE_IDS, PIPELINE_IDS } from '../data/pipelines';
import { canonicalizeGenre } from '../data/genreAliases';

/** Текущие версии схем по доменам. */
/**
 * v2 — форма конверта настроек (секреты вынесены в отдельный ключ). Шагов
 * миграции у настроек нет: архивный формат v1 (`ai_author_api_settings`) больше не
 * читается, v2 — базовая точка отсчёта.
 */
export const SETTINGS_SCHEMA_VERSION = 2;
/**
 * v2: конфиги агентов лежат по наборам промптов
 * (`{ sets: { base, collection }, __meta }`), а не плоским объектом. Миграция
 * формы живёт в `stores/agentConfigPersistence.ts` (`migrateAgentsV1ToV2`).
 * v3: у встроенных агентов русские имена без латинской скобки («Мастер прозы»
 *     вместо «Мастер прозы (Writer)»). Сохранённое имя равно старому канону —
 *     поле снимается, и агент берёт новое имя из дефолтов набора; правленый
 *     автором текст, температура и свои имена не трогаются (там же,
 *     `migrateAgentNamesV2ToV3`).
 */
export const AGENTS_SCHEMA_VERSION = 3;
export const THEME_SCHEMA_VERSION = 1;
/**
 * v2: у этапов появился режим выполнения (`mode`, `externalChatId`).
 * v3: «Мир» переехал в конец пайплайна, «Полностью бесплатный» стал без API.
 * v4: у пресета появился `workTypes`; добавляются отсутствующие встроенные
 *     пресеты (в т. ч. пресеты сборника), существующие не трогаются.
 * v5: «Редактура» переехала после «Ревизии» — чистовая полировка слога идёт
 *     последней правкой текста. Перестановка аддитивная: только встроенные
 *     пресеты (по id), пользовательские и `book.pipeline` не меняются.
 * v6: появился контур «Я пишу сам» (`assist`): пресет добавляется аддитивно, как
 *     когда-то пресеты сборника, — иначе у существующих установок его просто не
 *     было бы в списке.
 * v7: встроенные пресеты стали только для чтения. Если сохранённый встроенный
 *     пресет разошёлся с каноническим, его правки уезжают в пользовательскую
 *     копию `<id>_copy`, а канон восстанавливается: работа автора не теряется, и
 *     «стандартный» снова означает стандартный.
 * v8: «Глубокий (полный)» — это все восемь этапов (`fullStages()`), а не
 *     пятишаговый `DEFAULT_PIPELINE` со включёнными шагами. Нетронутый пресет
 *     заменяется каноном (сравнение — по снимку `LEGACY_DEEP_V7`), правленый
 *     остаётся как есть: его правки уже уехали в `deep_copy` шагом v7.
 * v9: у встроенных пресетов человеческие имена и короткие описания
 *     («Глубокий», «Премиум»), без скобочных пояснений и цепочек этапов.
 *     Меняются только `name`/`description` встроенных id: этапы, `workTypes` и
 *     копии `<id>_copy` не трогаются — правки автора живут в копиях с v7.
 * v11: в неизменённом базовом пресете снова включены критика и ревизия.
 * v12: полная ревизия пресетов. Разделены режим работы, пайплайн и канал;
 *     «Глубокий» → «Расширенный», «План, текст, …» → «Полный», «План и текст» →
 *     «Черновик», «Я пишу сам» → «Авторский», «Экономный» → «Смешанный канал»,
 *     «Бесплатный» → «Внешний чат». Добавлены «Проверка рукописи» и «Проверка
 *     мира». Дубли «Лёгкий 20/80» и «Премиум» помечаются архивными (скрыты из
 *     списка, но продолжают работать у старых книг), активный пресет с них
 *     переводится на канон с тем же составом. Этапы и пользовательские копии
 *     не трогаются.
 */
export const PIPELINES_SCHEMA_VERSION = 12;
/**
 * v4: расход считается по книге (`byBook`) и вызовы получают метку `bookId`.
 */
export const API_STATS_SCHEMA_VERSION = 4;
/**
 * v2: жанры оверлея приводятся к канонам единой таксономии.
 * v3: у оверлея появляются метаданные жанров (`genreDetails`) — свои жанры и
 *     обогащение встроенных (описание/ориентиры/семейство).
 */
export const LIBRARY_SCHEMA_VERSION = 3;

/**
 * Подпись этапа для сравнения пресета со снимком: учитываются все поля, которые
 * пользователь может поменять (агент, вид, режим, модель, промпт), и не
 * учитываются служебные. Порядок ключей внутри массива фиксирован, поэтому
 * сравнение не зависит от порядка полей в сохранении.
 */
function stageSignature(stage: PipelineStage): string {
  return JSON.stringify([
    stage.id,
    stage.agentId,
    stage.kind,
    stage.label,
    stage.icon,
    stage.enabled !== false,
    stage.mode ?? 'api',
    stage.externalChatId ?? DEFAULT_EXTERNAL_CHAT_ID,
    stage.systemPromptOverride ?? '',
    stage.model?.provider ?? '',
    stage.model?.model ?? '',
    stage.fallbackModel?.provider ?? '',
    stage.fallbackModel?.model ?? '',
    stage.temperature ?? null,
  ]);
}

/** Совпадает ли пресет со снимком этап за этапом (правки пользователя ловятся). */
export function samePresetStages(a: PipelineStage[], b: PipelineStage[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((stage, index) => stageSignature(stage) === stageSignature(b[index]));
}

/**
 * «Редактура» после «Ревизии» (v5).
 *
 * Ревизия переписывает текст по замечаниям, редактура полирует слог: если
 * редактура стоит раньше, ревизия затирает полировку. Переставляем **только**
 * порядок двух встроенных этапов: их поля, включённость и промпты не меняются,
 * поэтому миграция идемпотентна и переживает любую сохранённую версию.
 *
 * Функция чистая: если редактуры нет, ревизии нет или редактура уже после
 * ревизии — возвращается тот же массив.
 */
export function reorderEditorAfterReviser(stages: PipelineStage[]): PipelineStage[] {
  const editorIndex = stages.findIndex(stage => stage.agentId === 'editor');
  const reviserIndex = stages.findIndex(stage => stage.agentId === 'reviser');
  if (editorIndex < 0 || reviserIndex < 0 || editorIndex > reviserIndex) return stages;
  const next = stages.filter((_, index) => index !== editorIndex);
  const insertAfter = next.findIndex(stage => stage.agentId === 'reviser');
  next.splice(insertAfter + 1, 0, stages[editorIndex]);
  return next;
}

/**
 * Пайплайны, v1 -> v2 -> v3.
 *
 * v1 -> v2: у этапов появляется режим выполнения (смешанный контур «API + внешний
 * чат»). Старые сохранения не знали про режимы, поэтому все существующие этапы
 * становятся обычными API-этапами, а внешний чат по умолчанию (DeepSeek)
 * проставляется заранее — на случай переключения этапа в `external`.
 *
 * v2 -> v3: «Мир» обязан идти после последнего этапа, правящего текст, а
 * «Полностью бесплатный» не должен содержать API-этапов. Пресеты лежат в
 * `localStorage`, поэтому правки `initialPipelines` до старых установок иначе не
 * доезжают. Встроенный пресет заменяется только если он **не правился руками**:
 * этапы поэлементно совпадают с замороженным снимком (`LEGACY_PIPELINES_V2`).
 * Имя, данное пользователем, сохраняется.
 *
 * `currentPresets` — новые встроенные пресеты (поставляет стор: так миграция не
 * тянет стор в себя и не создаёт цикл импортов). Нет пресета — нет замены.
 */
export function migratePipelines(
  data: unknown,
  version: number = PIPELINES_SCHEMA_VERSION,
  currentPresets: Pipeline[] = []
): PersistedPipelines {
  // Будущая схема: набор мог быть записан более новой сборкой. Пропускать шаги
  // и штамповать её текущей версией — значит молча откатить данные; честнее
  // отказаться от миграции, оставив запись в покое.
  if (version > PIPELINES_SCHEMA_VERSION) {
    throw new Error(
      `Пресеты записаны схемой v${version}, приложение знает v${PIPELINES_SCHEMA_VERSION}`
    );
  }
  const persisted = (data && typeof data === 'object' ? data : {}) as Partial<PersistedPipelines>;
  const pipelines = (Array.isArray(persisted.pipelines) ? persisted.pipelines : []).map(
    pipeline => ({
      ...pipeline,
      stages: (Array.isArray(pipeline?.stages) ? pipeline.stages : []).map(stage => ({
        ...stage,
        mode: stage.mode ?? 'api',
        externalChatId: stage.externalChatId ?? DEFAULT_EXTERNAL_CHAT_ID,
      })),
    })
  );

  const upgraded =
    version < 3
      ? pipelines.map(pipeline => {
          const legacy = LEGACY_PIPELINES_V2[pipeline.id];
          const current = currentPresets.find(preset => preset.id === pipeline.id);
          if (!legacy || !current) return pipeline;
          if (!samePresetStages(pipeline.stages, legacy.stages)) return pipeline;
          // Имя автора переносим, а старое каноническое — нет: иначе шаг v7
          // увидел бы расхождение с каноном и породил лишнюю копию у пресета,
          // которого никто не трогал.
          const renamed =
            pipeline.name && pipeline.name !== legacy.name ? pipeline.name : current.name;
          return { ...current, name: renamed };
        })
      : pipelines;

  // v3 -> v4, v5 -> v6 и v9 -> v10: пресеты появляются аддитивно. Существующий
  // пресет (в том числе правленный пользователем) не перезаписывается — только
  // отсутствующий по id добавляется из текущих встроенных. Шаг идемпотентен,
  // поэтому «версия < 10» спокойно догоняет установки, пришедшие с любой старой.
  // v10 добавил «Лёгкий 20/80»: старые установки иначе не увидели бы новый
  // встроенный пресет — добавление по id это и есть весь шаг.
  const withMissing =
    version < 4 || version < 6 || version < 10
      ? [
          ...upgraded,
          ...currentPresets
            .filter(preset => !upgraded.some(pipeline => pipeline.id === preset.id))
            .map(preset => ({
              ...preset,
              // Новый пресет должен выглядеть так же, как тот же пресет,
              // прошедший верхнюю нормализацию: иначе второй прогон миграции
              // добавлял бы `externalChatId` и нарушал идемпотентность.
              stages: preset.stages.map(stage => ({
                ...stage,
                externalChatId: stage.externalChatId ?? DEFAULT_EXTERNAL_CHAT_ID,
              })),
            })),
        ]
      : upgraded;

  // v4 -> v5: «Редактура» после «Ревизии» — только у встроенных пресетов
  // (id приходят в `currentPresets`). Пользовательский пресет остаётся как есть,
  // а расхождение с новым порядком ловит панель здоровья
  // (`editor-before-revision`), а не молчаливая правка.
  const builtinIds = new Set(currentPresets.map(preset => preset.id));
  const ordered =
    version < 5
      ? withMissing.map(pipeline =>
          builtinIds.has(pipeline.id)
            ? { ...pipeline, stages: reorderEditorAfterReviser(pipeline.stages) }
            : pipeline
        )
      : withMissing;

  // v6 -> v7: встроенные пресеты — только для чтения. Ручные правки не
  // выбрасываем: расхождение с каноном уезжает в копию `<id>_copy`, а
  // канонический пресет восстанавливается. Книги с `pipelineId` на встроенный
  // продолжают работать: id тот же. Шаг идемпотентен — вторая копия не
  // создаётся, если `<id>_copy` уже есть.
  // v7 -> v8: канон «Глубокого» — восемь этапов. Заменяем только нетронутый
  // пресет (поэлементное совпадение со снимком v7) и только до восстановления
  // канона: тогда untouched-пресет не порождает лишнюю копию `deep_copy`, а
  // правленый доезжает до шага v7 как обычно. Шаг идемпотентен: у версии 8
  // сравнивать уже нечего.
  const deepCanon = currentPresets.find(preset => preset.id === LEGACY_DEEP_V7.id);
  const withDeepCanon =
    version < 8 && deepCanon
      ? ordered.map(pipeline =>
          pipeline.id === LEGACY_DEEP_V7.id &&
          samePresetStages(pipeline.stages, LEGACY_DEEP_V7.stages)
            ? {
                ...deepCanon,
                // Своё имя автора сохраняем, каноническое v7 — нет: иначе
                // нетронутый пресет разошёлся бы с каноном по имени и шаг v7
                // создал бы лишнюю копию. Своё имя при этом не теряется —
                // шаг v7 увозит его в `deep_copy` (как и любое другое).
                name:
                  pipeline.name && pipeline.name !== LEGACY_DEEP_V7.name
                    ? pipeline.name
                    : deepCanon.name,
                stages: deepCanon.stages.map(stage => ({ ...stage })),
              }
            : pipeline
        )
      : ordered;

  const canonicalById = new Map(currentPresets.map(preset => [preset.id, preset]));
  /**
   * Шаг восстановления канона — свойство v7: у записи текущей схемы встроенный
   * пресет уже канон, и расхождение в этапах переписывать нечем. Имя и описание
   * доезжают из канона всегда — их правки увозятся в копию, а не выбрасываются.
   */
  const restoresStages = version < 7;
  const restored: Pipeline[] = [];
  const copies: Pipeline[] = [];
  for (const pipeline of withDeepCanon) {
    const canonical = canonicalById.get(pipeline.id);
    if (!canonical) {
      restored.push(pipeline);
      continue;
    }
    // v11: включаем проверку и ревизию только у штатной тройки v10.
    if (version < 11 && pipeline.id === DEFAULT_PIPELINE_ID &&
        pipeline.name === 'План, текст, мир' &&
        samePresetStages(pipeline.stages, canonical.stages.map(stage => ({
          ...stage, enabled: stage.id !== 'critique' && stage.id !== 'revision',
        })))) {
      restored.push(structuredClone(canonical));
      continue;
    }
    const stagesDiverge = !samePresetStages(pipeline.stages, canonical.stages);
    if (!restoresStages && stagesDiverge) {
      // Правленый пресет текущей схемы остаётся как есть: это уже не «старая
      // запись до восстановления канона», а авторский контур.
      restored.push(pipeline);
      continue;
    }
    const diverged = pipeline.name !== canonical.name || stagesDiverge;
    if (!diverged) {
      restored.push(pipeline);
      continue;
    }
    const copyId = `${pipeline.id}_copy`;
    const copyExists =
      withDeepCanon.some(item => item.id === copyId) ||
      copies.some(item => item.id === copyId);
    if (!copyExists) {
      copies.push({
        ...pipeline,
        id: copyId,
        name: `${pipeline.name} (копия)`,
        workTypes: pipeline.workTypes ?? canonical.workTypes,
        stages: pipeline.stages.map(stage => ({ ...stage })),
      });
    }
    restored.push({
      ...canonical,
      stages: canonical.stages.map(stage => ({ ...stage })),
    });
  }
  const withCanon = [...restored, ...copies];

  // v8 -> v9: имена и описания встроенных пресетов — из канона. Копии
  // `<id>_copy` и пользовательские пресеты не трогаются: их имя дал автор.
  const withRenamed = version < 9
    ? withCanon.map(pipeline => {
        const canonical = canonicalById.get(pipeline.id);
        if (!canonical) return pipeline;
        if (
          pipeline.name === canonical.name &&
          pipeline.description === canonical.description
        ) {
          return pipeline;
        }
        return { ...pipeline, name: canonical.name, description: canonical.description };
      })
    : withCanon;

  // v11 -> v12: имена и описания встроенных пресетов — из нового канона.
  // Копии `<id>_copy`, свои пресеты и этапы не трогаются: authorship живёт в
  // копиях с v7, а здесь меняется только подпись стандартного контура.
  const archivedIds = new Set<string>(ARCHIVED_PIPELINE_IDS);
  const renamedToTarget =
    version < 12
      ? withRenamed.map(pipeline => {
          const canonical = canonicalById.get(pipeline.id);
          if (!canonical || canonical.archived || archivedIds.has(pipeline.id)) return pipeline;
          if (
            pipeline.name === canonical.name &&
            pipeline.description === canonical.description
          ) {
            return pipeline;
          }
          return { ...pipeline, name: canonical.name, description: canonical.description };
        })
      : withRenamed;

  // Новые пресеты («Проверка рукописи», «Проверка мира») добавляются аддитивно:
  // существующий пресет с тем же id не перезаписывается, повторный прогон
  // ничего не добавляет.
  const withTargetPresets =
    version < 12
      ? [
          ...renamedToTarget,
          ...currentPresets
            .filter(preset => !preset.archived && !archivedIds.has(preset.id))
            .filter(preset => !renamedToTarget.some(pipeline => pipeline.id === preset.id))
            .map(preset => ({
              ...preset,
              stages: preset.stages.map(stage => ({
                ...stage,
                externalChatId: stage.externalChatId ?? DEFAULT_EXTERNAL_CHAT_ID,
              })),
            })),
        ]
      : renamedToTarget;

  // Старые id остаются в хранилище: книги, которые на них ссылаются, должны
  // находить свой пресет. Помечаем их архивными — список выбора их не показывает.
  const withArchivedFlag =
    version < 12
      ? withTargetPresets.map(pipeline =>
          archivedIds.has(pipeline.id) && !pipeline.archived
            ? { ...pipeline, archived: true }
            : pipeline
        )
      : withTargetPresets;

  const persistedActive =
    typeof persisted.activePresetId === 'string' ? persisted.activePresetId : DEFAULT_PIPELINE_ID;
  const activePresetId =
    version < 12 && persistedActive === 'lean'
      ? PIPELINE_IDS.full
      : version < 12 && persistedActive === 'premium'
        ? PIPELINE_IDS.extended
        : persistedActive;

  // Восстановление канона подставляет этапы из `currentPresets`, где у части
  // этапов нет `externalChatId`. Нормализуем на выходе: иначе второй прогон
  // миграции добавил бы поле и «идемпотентность» оказалась бы ложью.
  const normalizedPipelines = withArchivedFlag.map(pipeline => ({
    ...pipeline,
    stages: pipeline.stages.map(stage => ({
      ...stage,
      externalChatId: stage.externalChatId ?? DEFAULT_EXTERNAL_CHAT_ID,
    })),
  }));

  return { pipelines: normalizedPipelines, activePresetId };
}

/**
 * Статистика API, v1 -> v2: тела запроса/ответа и история фаз добавлены
 * опциональными полями, поэтому миграция идентична — она только фиксирует
 * версию схемы и «переживает» старые записи без тела (рендерятся с плашкой).
 */
export function migrateApiStatsV1ToV2<T>(data: T): T {
  return data;
}

/**
 * Статистика API, v2 -> v3: у записей журнала появляется источник
 * (`source: 'api' | 'external'`), а у агрегатов — счётчики внешних этапов.
 * Старые записи не знали про внешние чаты, поэтому все они получают
 * `source: 'api'`, а счётчики инициализируются нулями.
 *
 * Денежных полей здесь больше нет: `externalSavedUsd` не нормализуется — суммы
 * в валюте перестали быть частью контракта статистики, и архивных миграций под
 * них проект не делает (лишние свойства при чтении просто игнорируются).
 */
export function migrateApiStatsV2ToV3<T>(data: T): T {
  const source = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const next: Record<string, unknown> = { ...source };

  if (typeof next.externalRequests !== 'number') next.externalRequests = 0;
  if (typeof next.externalTokens !== 'number') next.externalTokens = 0;

  if (Array.isArray(next.history)) {
    next.history = next.history.map(record => {
      const item = (record && typeof record === 'object' ? record : {}) as Record<string, unknown>;
      return item.source ? item : { ...item, source: 'api' };
    });
  }

  return next as T;
}

/**
 * Статистика API, v3 -> v4: появляется агрегат расхода по книге (`byBook`).
 *
 * Старые вызовы метки книги не имеют, поэтому восстановить расход по книгам
 * нельзя — агрегат стартует пустым, а не «додуманным» из общего итога. Записи
 * журнала сохраняются как были: карточка честно покажет «вызовов без привязки к
 * книге».
 */
function migrateApiStatsV3ToV4<T>(data: T): T {
  const source = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const next: Record<string, unknown> = { ...source };
  if (!next.byBook || typeof next.byBook !== 'object' || Array.isArray(next.byBook)) {
    next.byBook = {};
  }
  return next as T;
}

/**
 * Упорядоченная миграция статистики API: `migrate` у zustand `persist` получает
 * сохранённую версию схемы и достраивает данные до текущей.
 */
export function migrateApiStats<T>(data: T, version: number): T {
  if (version > API_STATS_SCHEMA_VERSION) {
    throw new Error(
      `Статистика записана схемой v${version}, приложение знает v${API_STATS_SCHEMA_VERSION}`
    );
  }
  let result = data;
  if (version < 2) result = migrateApiStatsV1ToV2(result);
  if (version < 3) result = migrateApiStatsV2ToV3(result);
  if (version < 4) result = migrateApiStatsV3ToV4(result);
  return result;
}

/**
 * Оверлей Библиотеки, v0 -> v1 -> v2 -> v3.
 *
 * Домена не существовало до v1, поэтому миграция сначала нормализует форму:
 * недостающие поля заполняются пустыми значениями (в т. ч. для записей,
 * сохранённых промежуточными сборками). Затем (v2) все жанровые токены приводятся
 * к канонам единой таксономии: старые метки («Космическая опера»,
 * «Попаданцы / Альтернативная история», «Ужасы / Мистика») больше не должны
 * дублировать каноны в пикере. Авторские ключи старого сохранения здесь не
 * переносятся: каталога авторов нет, а `normalizeOverlay` собирает объект заново.
 * На v3
 * добавляется `genreDetails` — метаданные своих и
 * обогащённых жанров (описание/ориентиры/семейство). Данные пользователя не
 * теряются: миграция идемпотентна и «переживает» любую версию записи.
 */
export function migrateLibrary(
  data: unknown,
  version: number = LIBRARY_SCHEMA_VERSION
): { overlay: unknown } {
  if (version > LIBRARY_SCHEMA_VERSION) {
    throw new Error(
      `Библиотека записана схемой v${version}, приложение знает v${LIBRARY_SCHEMA_VERSION}`
    );
  }
  const source = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const overlay = (
    source.overlay && typeof source.overlay === 'object' ? source.overlay : {}
  ) as Record<string, unknown>;

  const asArray = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  const asRecord = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

  /** Канонизирует значения-строки, не трогая остальные типы. */
  const canonList = (value: unknown): unknown[] =>
    asArray(value).map(item => (typeof item === 'string' ? canonicalizeGenre(item) : item));

  return {
    overlay: {
      customGenres: canonList(overlay.customGenres),
      hiddenGenres: canonList(overlay.hiddenGenres),
      popularGenres: Array.isArray(overlay.popularGenres)
        ? canonList(overlay.popularGenres)
        : null,
      stylePresets: asArray(overlay.stylePresets).map(preset => {
        const item = asRecord(preset);
        return typeof item.genre === 'string'
          ? { ...item, genre: canonicalizeGenre(item.genre) }
          : preset;
      }),
      // v3: метаданные жанров — канонизируем ключи и чистим пустые поля.
      genreDetails: (() => {
        const result: Record<string, unknown> = {};
        for (const [name, raw] of Object.entries(asRecord(overlay.genreDetails))) {
          const canonical = canonicalizeGenre(name);
          if (!canonical) continue;
          const detail = asRecord(raw);
          const entry: Record<string, unknown> = {};
          if (typeof detail.description === 'string' && detail.description.trim()) {
            entry.description = detail.description.trim();
          }
          const landmarks = asArray(detail.landmarks)
            .filter((item): item is string => typeof item === 'string' && !!item.trim())
            .map(item => item.trim());
          if (landmarks.length > 0) entry.landmarks = landmarks;
          if (typeof detail.family === 'string' && detail.family.trim()) {
            entry.family = detail.family.trim();
          }
          if (Object.keys(entry).length > 0) result[canonical] = entry;
        }
        return result;
      })(),
    },
  };
}
