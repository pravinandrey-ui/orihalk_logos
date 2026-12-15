import type { LLMProvider } from './api';
import type { BookKind, GenerationChannel } from './book';

/**
 * Маршрут модели этапа: провайдер + (необязательно) модель, включая локальную.
 * `model` не задан — берётся модель провайдера из настроек API, поэтому поле
 * опционально и старые сохранения читаются как раньше.
 */
export interface StageModelRoute {
  provider: LLMProvider;
  /** undefined — модель по умолчанию провайдера из настроек API. */
  model?: string;
}

/**
 * Пайплайн — последовательность этапов (агентов), которую проходит глава.
 * Описывается данными, а не кодом, поэтому может собираться пользователем
 * и храниться как глобальный пресет или как переопределение под книгу.
 */

/** Что делает этап: строит план, пишет прозу, обновляет мир, анализирует, правит. */
export type PipelineStageKind = 'plan' | 'prose' | 'world' | 'analysis' | 'revision';

/** Имя иконки этапа (строка, чтобы безопасно хранить в localStorage). */
export type PipelineStageIcon =
  | 'plan'
  | 'pen'
  | 'globe'
  | 'star'
  | 'wand'
  | 'shield'
  | 'message';

/**
 * Режим выполнения этапа — смешанный контур «API + внешний чат»:
 * `api` — обычный вызов через настроенный провайдер; `external` — этап выполняется
 * вручную в бесплатном внешнем чате (промпт копируется, ответ вставляется обратно);
 * `auto` — выбирается на лету (внешний чат, если ключ API не настроен, иначе API).
 */
export type StageMode = 'api' | 'external' | 'auto';

export interface PipelineStage {
  /** Стабильный id этапа внутри пайплайна. */
  id: string;
  /** id агента (встроенного или своего), который выполняет этап. */
  agentId: string;
  kind: PipelineStageKind;
  /** Подпись этапа (в степпере и списке). */
  label: string;
  icon: PipelineStageIcon;
  /** Выключенный этап виден в конструкторе, но не выполняется. */
  enabled: boolean;
  /**
   * Режим этапа: API, внешний чат или авто.
   *
   * Не задан — легаси-запись: `stageMode` читает её как `api`, а `normalizeStage`
   * подставляет дефолт из настроек. Встроенные пресеты поэтому объявляют режим
   * явно — иначе «План, текст, мир» уходил бы во внешний чат.
   */
  mode?: StageMode;
  /** id внешнего чата из реестра `data/externalChats` (для `external`/`auto`). */
  externalChatId?: string;
  /** Per-book переопределение системного промпта (применяется только к этому пайплайну). */
  systemPromptOverride?: string;
  /** Основная модель этапа. Не задана — активный провайдер из настроек API. */
  model?: StageModelRoute;
  /** Резерв этапа: используется вместо глобального резерва, если основная недоступна. */
  fallbackModel?: StageModelRoute;
  /**
   * Температура этапа **этой книги**.
   *
   * Зачем поле: температура сейчас живёт только в конфиге агента, а конфиг —
   * свойство набора промптов, общего для всех книг. Мастеру нужен «тон под
   * книгу» без второго пути записи, поэтому переопределение лежит в маршруте
   * этапа рядом с моделью: один этап — одно место, где решено, как он работает.
   *
   * Не задано — берётся `agent.temperature` (обратная совместимость: старые
   * пайплайны читаются как раньше).
   */
  temperature?: number;
}

/**
 * Состояние стора пайплайнов, попадающее в localStorage (zustand `persist`).
 * Отдельный тип нужен миграциям схемы `v1 -> v2` (появление `mode`).
 */
export interface PersistedPipelines {
  pipelines: Pipeline[];
  activePresetId: string;
}

export interface Pipeline {
  id: string;
  name: string;
  /** Короткое пояснение пресета («ключ API не нужен» и т. п.). */
  description?: string;
  /**
   * Типы произведений, для которых пресет «свой» (сборник приносит свои
   * пресеты). `undefined` — универсальный пресет, доступный любому типу.
   */
  workTypes?: BookKind[];
  /**
   * Архивный синоним, сохранённый только для старых книг, которые ссылаются на
   * этот id. В списки пресетов не попадает и в конструкторе не редактируется:
   * дубли («Лёгкий 20/80», «Премиум») объединены с «Полным» и «Расширенным», но
   * id не удалён, иначе старые `generationConfig.pipelineId` потеряли бы пресет.
   */
  archived?: boolean;
  stages: PipelineStage[];
}

export const PIPELINE_STAGE_KIND_LABELS: Record<PipelineStageKind, string> = {
  plan: 'План',
  prose: 'Текст',
  world: 'Мир',
  analysis: 'Анализ',
  revision: 'Ревизия',
};

/**
 * Подписи канала прогона (чип статуса непрерывной генерации). Единственный
 * реестр: `ActionBar` больше не держит свою копию.
 */
export const GENERATION_CHANNEL_LABELS: Record<GenerationChannel, string> = {
  pipeline: 'Пайплайн',
  api: 'API',
  external: 'Внешний чат',
};

/**
 * Разделы меню агентов в строке действий: «Текущая глава», «Книга целиком»,
 * «Редактура и проверка», «Критика», «Запуск вручную». Держим подписи рядом с
 * остальными реестрами пайплайна, чтобы они не расползались по компонентам.
 */
export const AGENT_MENU_GROUPS = {
  chapter: 'Текущая глава',
  book: 'Книга целиком',
  editing: 'Редактура и проверка',
  critique: 'Критика',
  custom: 'Запуск вручную',
} as const;

/**
 * Пайплайн по умолчанию повторяет прежнюю пятёрку шагов (id совпадают со
 * старыми GenerationStepId) — это даёт бесплатную обратную совместимость.
 *
 * «Мир» стоит последним: он обязан идти после последнего этапа, который правит
 * текст (ревизия, редактура), иначе Библия останется на доработочном тексте.
 *
 * `mode: 'api'` проставлен явно у каждого этапа. Без него `normalizeStage`
 * подставляет дефолт настроек (внешний чат), и «План, текст, мир» у новой книги
 * вёл бы себя как бесплатный контур: «Мир» не звал бы API вовсе
 * (`actualizeBible` в этом случае отказывается работать).
 */
export const DEFAULT_PIPELINE_ID = 'default';

export const DEFAULT_PIPELINE: Pipeline = {
  id: DEFAULT_PIPELINE_ID,
  // «Полный» — не имя из цепочки этапов: этапы печатают карточки, а имя отвечает
  // на вопрос «что это за контур». Состав: план → текст → критика → ревизия → мир.
  name: 'Полный',
  description: 'План, текст, критика, ревизия и мир — готовый текст с обновлённой Библией',
  stages: [
    {
      id: 'plan',
      agentId: 'outliner',
      kind: 'plan',
      label: 'План',
      icon: 'plan',
      enabled: true,
      mode: 'api',
    },
    {
      id: 'text',
      agentId: 'writer',
      kind: 'prose',
      label: 'Текст',
      icon: 'pen',
      enabled: true,
      mode: 'api',
    },
    {
      id: 'critique',
      agentId: 'critic',
      kind: 'analysis',
      label: 'Критика',
      icon: 'star',
      enabled: true,
      mode: 'api',
    },
    {
      id: 'revision',
      agentId: 'reviser',
      kind: 'revision',
      label: 'Ревизия',
      icon: 'wand',
      enabled: true,
      mode: 'api',
    },
    {
      id: 'world',
      agentId: 'entityExtractor',
      kind: 'world',
      label: 'Мир',
      icon: 'globe',
      enabled: true,
      mode: 'api',
    },
  ],
};

/** Иконка Lucide по имени этапа — используется степпером и конструктором. */
export const STAGE_ICON_OPTIONS: PipelineStageIcon[] = [
  'plan',
  'pen',
  'globe',
  'star',
  'wand',
  'shield',
  'message',
];
