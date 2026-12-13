/**
 * Замороженный снимок встроенных пресетов схемы `v2` (до переноса «Мира» в конец
 * и до честного «Полностью бесплатного»).
 *
 * Снимок существует ровно для миграции `v2 -> v3`: встроенный пресет обновляется
 * только если пользователь его не правил. Сравнение идёт по этому снимку, а
 * `unmodified`-проверка живёт в `storageMigrations.migratePipelines`.
 *
 * **Не редактировать.** Здесь должно остаться ровно то, что лежало в
 * `localStorage` у пользователей схемы v2: не подтягивать новые поля, не менять
 * порядок — иначе миграция «не узнает» нетронутый пресет и не обновит его.
 */

import type { Pipeline, PipelineStage, PipelineStageIcon, PipelineStageKind } from '../types/pipeline';

const DEFAULT_CHAT = 'deepseek';

/**
 * Этап в том виде, в каком его сохраняла схема v2: миграция `v1 -> v2`
 * проставляла каждому этапу `mode: 'api'` и внешний чат по умолчанию.
 */
function v2Stage(
  id: string,
  agentId: string,
  kind: PipelineStageKind,
  label: string,
  icon: PipelineStageIcon,
  enabled: boolean,
  mode: 'api' | 'external'
): PipelineStage {
  return { id, agentId, kind, label, icon, enabled, mode, externalChatId: DEFAULT_CHAT };
}

/** Старый `DEFAULT_PIPELINE`: «Мир» стоял третьим, до критики и ревизии. */
const DEFAULT_STAGES_V2: PipelineStage[] = [
  v2Stage('plan', 'outliner', 'plan', 'План', 'plan', true, 'api'),
  v2Stage('text', 'writer', 'prose', 'Текст', 'pen', true, 'api'),
  v2Stage('world', 'entityExtractor', 'world', 'Мир', 'globe', true, 'api'),
  v2Stage('critique', 'critic', 'analysis', 'Критика', 'star', false, 'api'),
  v2Stage('revision', 'reviser', 'revision', 'Ревизия', 'wand', false, 'api'),
];

/** Старый полный набор: «Мир» четвёртым, до редактуры-проверок и ревизии. */
const FULL_STAGES_V2: PipelineStage[] = [
  v2Stage('plan', 'outliner', 'plan', 'План', 'plan', true, 'api'),
  v2Stage('text', 'writer', 'prose', 'Текст', 'pen', true, 'api'),
  v2Stage('editor', 'editor', 'revision', 'Редактура', 'wand', true, 'api'),
  v2Stage('world', 'entityExtractor', 'world', 'Мир', 'globe', true, 'api'),
  v2Stage('continuity', 'continuityChecker', 'analysis', 'Непрерывность', 'shield', true, 'api'),
  v2Stage('beta', 'betaReader', 'analysis', 'Бета-отзыв', 'message', true, 'api'),
  v2Stage('critique', 'critic', 'analysis', 'Критика', 'star', true, 'api'),
  v2Stage('revision', 'reviser', 'revision', 'Ревизия', 'wand', true, 'api'),
];

/** Текстовые агенты, которым старый «Экономный» пресет включал внешний чат. */
const TEXT_AGENTS_V2 = new Set(['outliner', 'writer', 'editor', 'betaReader', 'reviser']);
/** JSON-агенты, которых старый «Полностью бесплатный» отключал (только API). */
const JSON_AGENTS_V2 = new Set(['entityExtractor', 'continuityChecker', 'critic']);

export const LEGACY_PIPELINES_V2: Record<string, Pipeline> = {
  default: { id: 'default', name: 'Классический (5 шагов)', stages: DEFAULT_STAGES_V2 },
  deep: {
    id: 'deep',
    name: 'Глубокий (полный)',
    stages: DEFAULT_STAGES_V2.map(stage => ({ ...stage, enabled: true })),
  },
  economy: {
    id: 'economy',
    name: 'Экономный (текст во внешнем чате)',
    stages: FULL_STAGES_V2.map(stage =>
      TEXT_AGENTS_V2.has(stage.agentId) ? { ...stage, mode: 'external' as const } : { ...stage }
    ),
  },
  free: {
    id: 'free',
    name: 'Полностью бесплатный',
    stages: FULL_STAGES_V2.map(stage =>
      JSON_AGENTS_V2.has(stage.agentId)
        ? { ...stage, mode: 'api' as const, enabled: false }
        : TEXT_AGENTS_V2.has(stage.agentId)
          ? { ...stage, mode: 'external' as const }
          : { ...stage }
    ),
  },
  premium: {
    id: 'premium',
    name: 'Премиум (всё через API)',
    stages: FULL_STAGES_V2.map(stage => ({ ...stage })),
  },
};
