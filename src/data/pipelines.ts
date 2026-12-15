/**
 * Встроенные пресеты пайплайнов и их принадлежность типам произведения.
 *
 * Пресеты описаны данными, а не кодом: стор (`usePipelineStore`) владеет
 * состоянием, а этот модуль — единственное место, где объявлены встроенные
 * наборы этапов. Новый тип произведения приносит **свои** пресеты через
 * `workTypes` и не меняет базовые: миграция схемы только добавляет отсутствующие
 * пресеты по id (см. `storageMigrations.migratePipelines`).
 *
 * Инвариант «Мир последним» действует и для сборника: он обязан идти после
 * последнего этапа, правящего текст.
 */
import type { BookKind } from '../types/book';
import {
  DEFAULT_PIPELINE,
  DEFAULT_PIPELINE_ID,
  type Pipeline,
  type PipelineStage,
  type PipelineStageIcon,
  type PipelineStageKind,
  type StageMode,
} from '../types/pipeline';
import { DEFAULT_EXTERNAL_CHAT_ID } from './externalChats';
import { COLLECTION_PIPELINE_FAST, COLLECTION_PIPELINE_FULL, workTypeProfile } from './workTypes';

/**
 * Собирает этап с дефолтным режимом API и внешним чатом «про запас»: если
 * пользователь переключит этап в `external`, чат уже выбран.
 */
function stage(
  id: string,
  agentId: string,
  kind: PipelineStageKind,
  label: string,
  icon: PipelineStageIcon,
  enabled = true,
  mode: StageMode = 'api'
): PipelineStage {
  return {
    id,
    agentId,
    kind,
    label,
    icon,
    enabled,
    mode,
    externalChatId: DEFAULT_EXTERNAL_CHAT_ID,
  };
}

/** Агенты, которым подходит бесплатный внешний чат (текстовые этапы). */
const TEXT_AGENT_IDS = new Set(['outliner', 'writer', 'editor', 'betaReader', 'reviser']);

/**
 * Полный набор этапов (все восемь встроенных агентов) — база для новых пресетов.
 *
 * Порядок контура: `План → Текст → Непрерывность → Бета-отзыв → Критика →
 * Ревизия → Редактура → Мир`.
 *
 *  - три анализа идут до ревизии: замечания — вход для правок, а не отчёт после
 *    них;
 *  - **редактура последняя из правок**: чистовая полировка слога после правок по
 *    замечаниям, иначе ревизия затирала бы её своей перепиской;
 *  - «Мир» стоит последним: он обязан идти после последнего этапа, правящего
 *    текст (редактура и ревизия делят `kind: 'revision'`), иначе Библия останется
 *    на доработочном тексте.
 *
 * Сохранённые в хранилище пресеты переставляются аддитивно
 * (`storageMigrations.reorderEditorAfterReviser`): пользовательские пресеты и
 * `book.pipeline` миграция не трогает.
 */
export function fullStages(): PipelineStage[] {
  return [
    stage('plan', 'outliner', 'plan', 'План', 'plan'),
    stage('text', 'writer', 'prose', 'Текст', 'pen'),
    stage('continuity', 'continuityChecker', 'analysis', 'Непрерывность', 'shield'),
    stage('beta', 'betaReader', 'analysis', 'Бета-отзыв', 'message'),
    stage('critique', 'critic', 'analysis', 'Критика', 'star'),
    stage('revision', 'reviser', 'revision', 'Ревизия', 'wand'),
    stage('editor', 'editor', 'revision', 'Редактура', 'wand'),
    stage('world', 'entityExtractor', 'world', 'Мир', 'globe'),
  ];
}

/** Копия этапов с проставленным режимом для перечисленных агентов. */
function withMode(stages: PipelineStage[], agentIds: Set<string>, mode: StageMode): PipelineStage[] {
  return stages.map(s => (agentIds.has(s.agentId) ? { ...s, mode } : s));
}

/**
 * Пресеты сборника: рассказ — короткая законченная история, поэтому полный
 * контур короче книжного (план рассказа → текст → критика → ревизия → мир), а
 * быстрый — план → текст → мир.
 */
export const COLLECTION_PIPELINES: Pipeline[] = [
  {
    id: COLLECTION_PIPELINE_FULL,
    name: 'Полный рассказ',
    description: 'План рассказа, текст, критика, ревизия и мир',
    workTypes: ['collection'],
    stages: [
      stage('plan', 'outliner', 'plan', 'План рассказа', 'plan'),
      stage('text', 'writer', 'prose', 'Текст', 'pen'),
      stage('critique', 'critic', 'analysis', 'Критика', 'star'),
      stage('revision', 'reviser', 'revision', 'Ревизия', 'wand'),
      stage('world', 'entityExtractor', 'world', 'Мир', 'globe'),
    ],
  },
  {
    id: COLLECTION_PIPELINE_FAST,
    name: 'Черновик рассказа',
    description: 'План рассказа, текст и мир — без проверки и правки',
    workTypes: ['collection'],
    stages: [
      stage('plan', 'outliner', 'plan', 'План рассказа', 'plan'),
      stage('text', 'writer', 'prose', 'Текст', 'pen'),
      stage('world', 'entityExtractor', 'world', 'Мир', 'globe'),
    ],
  },
];

/**
 * Канонические id целевой структуры. id не переименовываются: старые книги
 * ссылаются на них из `generationConfig.pipelineId`, а миграция меняет только
 * имя/описание и добавляет недостающие пресеты.
 */
export const PIPELINE_IDS = {
  /** «Полный»: план → текст → критика → ревизия → мир. */
  full: DEFAULT_PIPELINE_ID,
  /** «Черновик»: план → текст. */
  draft: 'fast',
  /** «Расширенный»: все восемь этапов. */
  extended: 'deep',
  /** «Авторский»: текст главы пишет человек. */
  authoring: 'assist',
  /** «Проверка рукописи»: три читателя, без перезаписи текста. */
  review: 'review',
  /** «Проверка мира»: только Хранитель мира. */
  worldCheck: 'world-check',
  /** Канал: тексты в чате, проверки и Библия через API. */
  mixedChannel: 'economy',
  /** Канал: все этапы вручную во внешнем чате, ключ API не нужен. */
  manualChannel: 'free',
} as const;

/**
 * Старый экспорт id: непрерывная ревизия сверяет «лёгкий» режим по нему.
 * id остаётся тем же, но пресет больше не показывается в списке: «Лёгкий 20/80»
 * совпадал с «Полным», «Премиум» — с «Расширенным». Оба синонима сохраняются в
 * хранилище ради книг, которые на них ссылаются.
 */
export const LEAN_PIPELINE_ID = 'lean';

export const ARCHIVED_PIPELINE_IDS = ['lean', 'premium'] as const;

export function isArchivedPipelineId(id: string | null | undefined): boolean {
  return !!id && (ARCHIVED_PIPELINE_IDS as readonly string[]).includes(id);
}

/**
 * Универсальные встроенные пресеты (доступны любому типу произведения).
 *
 * Три независимых понятия больше не смешиваются в одном списке:
 *  - **режим работы** («Я пишу сам» и т. п.) живёт в мастере, а не в пресете;
 *  - **пайплайн** здесь — состав и порядок этапов;
 *  - **канал** — свойство этапа (`api`/`external`/`auto`). Пресеты `economy` и
 *    `free` задают готовую раскладку каналов, но остаются пайплайнами, а не
 *    «бесплатным/премиальным качеством».
 */
export const BUILTIN_PIPELINES: Pipeline[] = [
  DEFAULT_PIPELINE,
  {
    // «Черновик»: план и текст. Проверки, правки и «Мир» выключены — Библия не
    // обновляется, это честно сказано в описании.
    id: PIPELINE_IDS.draft,
    name: 'Черновик',
    description: 'План и текст: без проверок, правок и обновления Библии',
    stages: DEFAULT_PIPELINE.stages.map(pipelineStage => ({
      ...pipelineStage,
      enabled: pipelineStage.id === 'plan' || pipelineStage.id === 'text',
    })),
  },
  {
    // «Расширенный» — действительно все восемь этапов. Раньше этот же состав
    // продавался дважды: «Глубокий» и «Премиум» (последний — архивный синоним).
    id: PIPELINE_IDS.extended,
    name: 'Расширенный',
    description: 'Все восемь этапов: проверки, правки и обновление Библии',
    stages: fullStages(),
  },
  {
    id: PIPELINE_IDS.mixedChannel,
    name: 'Смешанный канал',
    description: 'Текст — во внешнем чате, проверки и Библия — через API',
    stages: withMode(fullStages(), TEXT_AGENT_IDS, 'external'),
  },
  {
    // Все восемь этапов — во внешнем чате и включены: ключ API не нужен ни на
    // одном шаге, включая «Мир». JSON-ответы Хранителя мира вставляются
    // вручную, как и текстовые — скрытых вызовов API в пресете нет.
    id: PIPELINE_IDS.manualChannel,
    name: 'Внешний чат',
    description: 'Все этапы вручную в чате, ключ API не нужен',
    stages: fullStages().map(s => ({ ...s, mode: 'external' as StageMode, enabled: true })),
  },
  {
    // «Авторский»: текст главы пишет человек, агенты только советуют. Поэтому
    // здесь **нет** ни «Текста», ни «Ревизии», ни «Редактуры» — все три
    // переписывают главу, а переписывать нечего. «Мир» последним: Библия
    // обновляется по авторскому тексту.
    id: PIPELINE_IDS.authoring,
    name: 'Авторский',
    description: 'План, проверки и Библия: текст пишет автор',
    stages: [
      stage('plan', 'outliner', 'plan', 'План', 'plan'),
      stage('continuity', 'continuityChecker', 'analysis', 'Непрерывность', 'shield'),
      stage('beta', 'betaReader', 'analysis', 'Бета-отзыв', 'message'),
      stage('critique', 'critic', 'analysis', 'Критика', 'star'),
      stage('world', 'entityExtractor', 'world', 'Мир', 'globe'),
    ],
  },
  {
    // «Проверка рукописи»: три независимых читателя уже написанного текста.
    // Нет этапа прозы и правки — агент не перезаписывает авторский текст.
    id: PIPELINE_IDS.review,
    name: 'Проверка рукописи',
    description: 'Непрерывность, бета-отзыв и критика — без перезаписи текста',
    stages: [
      stage('continuity', 'continuityChecker', 'analysis', 'Непрерывность', 'shield'),
      stage('beta', 'betaReader', 'analysis', 'Бета-отзыв', 'message'),
      stage('critique', 'critic', 'analysis', 'Критика', 'star'),
    ],
  },
  {
    // «Проверка мира»: только сверка канона; предложенный дифф автор
    // подтверждает сам, этап не правит текст и не пишет главу.
    id: PIPELINE_IDS.worldCheck,
    name: 'Проверка мира',
    description: 'Сверка канона и предложения изменений Библии по главе',
    stages: [stage('world', 'entityExtractor', 'world', 'Мир', 'globe')],
  },
  // Архивные синонимы: не показываются в списке, но продолжают работать у
  // книг, сохранённых со старым `pipelineId`.
  {
    id: 'lean',
    name: 'Лёгкий 20/80',
    description: 'План, текст, одна критика и точечные правки — без редактуры',
    archived: true,
    stages: [
      stage('plan', 'outliner', 'plan', 'План', 'plan'),
      stage('text', 'writer', 'prose', 'Текст', 'pen'),
      stage('critique', 'critic', 'analysis', 'Критика', 'star'),
      stage('revision', 'reviser', 'revision', 'Ревизия', 'wand'),
      stage('world', 'entityExtractor', 'world', 'Мир', 'globe'),
    ],
  },
  {
    id: 'premium',
    name: 'Премиум',
    description: 'Все восемь этапов через API-провайдера, без ручных вставок',
    archived: true,
    stages: fullStages(),
  },
  ...COLLECTION_PIPELINES,
];

/**
 * Встроенные пайплайны — только для чтения.
 *
 * Список id — единственный признак «стандартный / свой»: стор отказывает в
 * правке по нему, панель показывает «Стандартный пайплайн — только чтение» и
 * кнопку «Создать свою копию». Копия — обычный пользовательский пресет, её
 * правят свободно.
 *
 * Почему по id, а не по флагу в данных: флаг можно потерять при сохранении, а
 * id встроенных объявлены здесь же и не меняются. Миграция схемы v7
 * восстанавливает канон и уносит ручные правки в `<id>_copy`.
 */
const BUILTIN_PIPELINE_IDS: string[] = BUILTIN_PIPELINES.map(pipeline => pipeline.id);

const BUILTIN_PIPELINE_ID_SET = new Set(BUILTIN_PIPELINE_IDS);

/** Стандартный (встроенный) пайплайн править нельзя — только копировать. */
export function isBuiltInPipeline(id: string | null | undefined): boolean {
  return !!id && BUILTIN_PIPELINE_ID_SET.has(id);
}

/** Архивный синоним: встроенный, но в списке пресетов не показывается. */
export function isArchivedPipeline(pipeline: Pipeline): boolean {
  return pipeline.archived === true || isArchivedPipelineId(pipeline.id);
}

/** Пресет подходит типу произведения: `undefined` — универсальный. */
export function pipelineFitsKind(pipeline: Pipeline, kind: BookKind): boolean {
  return !pipeline.workTypes || pipeline.workTypes.includes(kind);
}

/** Факты пресета: сколько этапов всего, сколько включено, сколько идёт в чат. */
interface PresetFacts {
  total: number;
  enabled: number;
  /** Включённые этапы, которые выполняются не через API. */
  external: number;
  disabled: number;
}

/**
 * Честный факт пресета — один расчёт на список и на тесты.
 *
 * Строка списка раньше считала только включённые этапы и молчала про внешний
 * чат у «API-пресета», поэтому «8 этапов» значило и «восемь этапов в контуре»,
 * и «восемь этапов включено». Теперь цифры приходят отсюда.
 */
export function presetFacts(preset: Pipeline): PresetFacts {
  const total = preset.stages.length;
  const enabled = preset.stages.filter(presetStage => presetStage.enabled !== false).length;
  const external = preset.stages.filter(
    presetStage => presetStage.enabled !== false && (presetStage.mode ?? 'api') !== 'api'
  ).length;
  return { total, enabled, external, disabled: total - enabled };
}

export interface PresetGroups {
  /** «Свои» пресеты типа (для сборника — пресеты сборника). */
  own: Pipeline[];
  /** Универсальные пресеты: доступны любому типу. */
  universal: Pipeline[];
}

/**
 * Делит список пресетов на «свои» для типа и универсальные. Пресеты другого
 * типа в список не попадают: сборник не должен предлагать книжный контур, а
 * книга — контур сборника.
 */
export function presetsForKind(pipelines: Pipeline[], kind: BookKind): PresetGroups {
  const own: Pipeline[] = [];
  const universal: Pipeline[] = [];
  for (const pipeline of pipelines) {
    if (!pipelineFitsKind(pipeline, kind)) continue;
    if (isArchivedPipeline(pipeline)) continue;
    if (pipeline.workTypes?.length) own.push(pipeline);
    else universal.push(pipeline);
  }
  return { own, universal };
}

/** Пресеты типа в порядке «сначала свои, потом универсальные». */
export function orderedPresetsForKind(pipelines: Pipeline[], kind: BookKind): Pipeline[] {
  const { own, universal } = presetsForKind(pipelines, kind);
  return [...own, ...universal];
}

/**
 * id пресета по умолчанию для типа, если профиль ссылается на отсутствующий.
 *
 * Берём его из профиля типа (`workTypeProfile`), а не хардкодим `collection`:
 * новый тип приносит своё умолчание вместе с профилем, и точка правды одна.
 */
export function fallbackPipelineId(kind: BookKind): string {
  return workTypeProfile(kind).defaultPipelineId;
}
