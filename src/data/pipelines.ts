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
    name: 'Быстрый рассказ',
    description: 'План рассказа, текст и мир — короткий контур рассказа',
    workTypes: ['collection'],
    stages: [
      stage('plan', 'outliner', 'plan', 'План рассказа', 'plan'),
      stage('text', 'writer', 'prose', 'Текст', 'pen'),
      stage('world', 'entityExtractor', 'world', 'Мир', 'globe'),
    ],
  },
];

/** id «Лёгкого 20/80»: режим, где в ревизию идут только P0/P1. */
export const LEAN_PIPELINE_ID = 'lean';

/** Универсальные встроенные пресеты (доступны любому типу произведения). */
export const BUILTIN_PIPELINES: Pipeline[] = [
  DEFAULT_PIPELINE,
  {
    id: 'fast',
    name: 'План и текст',
    description: 'Только основа главы: без проверок, правок и обновления Библии',
    stages: DEFAULT_PIPELINE.stages.map(pipelineStage => ({
      ...pipelineStage,
      enabled: pipelineStage.id === 'plan' || pipelineStage.id === 'text',
    })),
  },
  {
    // Режим 20/80: одна критика и точечные правки по P0/P1. Без «Непрерывности»,
    // «Беты», «Редактуры» и полной перегенерации — 20 % проверок, которые дают
    // 80 % результата. «Мир» остаётся последним: Библия обновляется по тексту.
    id: LEAN_PIPELINE_ID,
    name: 'Лёгкий 20/80',
    description: 'План, текст, одна критика и точечные правки — без редактуры',
    stages: [
      stage('plan', 'outliner', 'plan', 'План', 'plan'),
      stage('text', 'writer', 'prose', 'Текст', 'pen'),
      stage('critique', 'critic', 'analysis', 'Критика', 'star'),
      stage('revision', 'reviser', 'revision', 'Ревизия', 'wand'),
      stage('world', 'entityExtractor', 'world', 'Мир', 'globe'),
    ],
  },
  {
    // «Полный» — это действительно все восемь этапов, а не пятишаговый
    // `DEFAULT_PIPELINE` со включёнными шагами: иначе «Экономный» был полнее
    // «полного». Существующие установки догоняет миграция v8
    // (`legacyPipelinesV7.ts` + `storageMigrations.migratePipelines`).
    id: 'deep',
    name: 'Глубокий',
    description: 'Все восемь этапов: три проверки, две правки и обновление Библии',
    stages: fullStages(),
  },
  {
    id: 'economy',
    name: 'Экономный',
    description: 'Тексты — в бесплатном чате, проверки и обновление Библии через API',
    stages: withMode(fullStages(), TEXT_AGENT_IDS, 'external'),
  },
  {
    // Все восемь этапов — во внешнем чате и включены: ключ API не нужен ни на
    // одном шаге, включая «Мир». JSON-ответы Хранителя мира вставляются
    // вручную, как и текстовые — скрытых вызовов API в пресете нет.
    id: 'free',
    name: 'Бесплатный',
    description: 'Все восемь этапов вручную в бесплатном чате, ключ API не нужен',
    stages: fullStages().map(s => ({ ...s, mode: 'external' as StageMode, enabled: true })),
  },
  {
    id: 'premium',
    name: 'Премиум',
    description: 'Все восемь этапов через API-провайдера, без ручных вставок',
    stages: fullStages(),
  },
  {
    // Контур «Я пишу сам»: текст главы пишет автор, а агенты только советуют.
    // Поэтому здесь **нет** ни «Текста», ни «Ревизии», ни «Редактуры»: все три
    // переписывают главу, а переписывать нечего — её написал человек.
    // «Мир» остаётся последним: Библия обновляется по авторскому тексту.
    id: 'assist',
    name: 'Я пишу сам',
    description: 'Текст пишет автор, агенты советуют и обновляют Библию',
    stages: [
      stage('plan', 'outliner', 'plan', 'План', 'plan'),
      stage('continuity', 'continuityChecker', 'analysis', 'Непрерывность', 'shield'),
      stage('beta', 'betaReader', 'analysis', 'Бета-отзыв', 'message'),
      stage('critique', 'critic', 'analysis', 'Критика', 'star'),
      stage('world', 'entityExtractor', 'world', 'Мир', 'globe'),
    ],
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
