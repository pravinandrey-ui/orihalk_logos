/**
 * Замороженный снимок встроенного пресета `deep` («Глубокий (полный)») схемы `v7`.
 *
 * Снимок существует ровно для миграции `v7 -> v8`: до неё «Глубокий» собирался из
 * пятишагового `DEFAULT_PIPELINE` со всеми включёнными этапами — то есть
 * «Экономный» был полнее «полного». Шаг миграции обновляет пресет только если
 * пользователь его не правил: сравнение идёт по этому снимку
 * (`samePresetStages` в `storageMigrations`).
 *
 * Почему отдельный файл, а не `DEFAULT_PIPELINE.stages`: шаг миграции обязан
 * оставаться стабильным, даже если `DEFAULT_PIPELINE` когда-нибудь изменится —
 * иначе миграция «не узнает» нетронутый пресет или, хуже, узнает правленый.
 *
 * **Не редактировать.** Здесь должно остаться ровно то, что лежало в
 * `localStorage` у пользователей схемы v7.
 */

import type { Pipeline, PipelineStage } from '../types/pipeline';

/**
 * Пять этапов старого `DEFAULT_PIPELINE`, все включённые. `mode` и
 * `externalChatId` проставляла миграция `v1 -> v2`, поэтому они есть и в снимке:
 * так сравнение не зависит от того, с какой версии пришла установка.
 */
const DEEP_STAGES_V7: PipelineStage[] = [
  {
    id: 'plan',
    agentId: 'outliner',
    kind: 'plan',
    label: 'План',
    icon: 'plan',
    enabled: true,
    mode: 'api',
    externalChatId: 'deepseek',
  },
  {
    id: 'text',
    agentId: 'writer',
    kind: 'prose',
    label: 'Текст',
    icon: 'pen',
    enabled: true,
    mode: 'api',
    externalChatId: 'deepseek',
  },
  {
    id: 'critique',
    agentId: 'critic',
    kind: 'analysis',
    label: 'Критика',
    icon: 'star',
    enabled: true,
    mode: 'api',
    externalChatId: 'deepseek',
  },
  {
    id: 'revision',
    agentId: 'reviser',
    kind: 'revision',
    label: 'Ревизия',
    icon: 'wand',
    enabled: true,
    mode: 'api',
    externalChatId: 'deepseek',
  },
  {
    id: 'world',
    agentId: 'entityExtractor',
    kind: 'world',
    label: 'Мир',
    icon: 'globe',
    enabled: true,
    mode: 'api',
    externalChatId: 'deepseek',
  },
];

export const LEGACY_DEEP_V7: Pipeline = {
  id: 'deep',
  name: 'Глубокий (полный)',
  stages: DEEP_STAGES_V7,
};
