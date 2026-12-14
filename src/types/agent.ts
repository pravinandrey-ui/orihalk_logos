import {
  InferredExtractedEntityDiff,
  InferredContinuityCheckResult,
  InferredCritiqueResult,
  InferredBibleCompactionResult,
  ContinuityIssueSchema,
} from '../agents/schemas';
import { z } from 'zod';

/** Встроенные агенты — сохраняем их id для обратной совместимости. */
export type BuiltInAgentId =
  | 'outliner'
  | 'writer'
  | 'editor'
  | 'entityExtractor'
  | 'continuityChecker'
  | 'betaReader'
  | 'critic'
  | 'reviser';

export const BUILT_IN_AGENT_IDS: BuiltInAgentId[] = [
  'outliner',
  'writer',
  'editor',
  'entityExtractor',
  'continuityChecker',
  'betaReader',
  'critic',
  'reviser',
];

/**
 * Служебные (мета) агенты — не привязаны к этапам пайплайна, а выполняют
 * инфраструктурную работу (проектирование книги, адаптация промптов,
 * финализация). Их можно редактировать и сбрасывать в «Детали → Агенты»
 * («Служебные»), как встроенных.
 */
export type MetaAgentId =
  | 'bookArchitect'
  | 'promptAdapter'
  | 'bibleCompactor'
  | 'briefSeeder'
  | 'briefGriller'
  | 'ideaDeveloper'
  | 'finalizer'
  | 'finaleAuditor'
  | 'workSummarizer'
  | 'bookIdeaInventor'
  | 'importAnalyst'
  | 'importMetaAnalyst'
  | 'styleSecretary'
  | 'chapterMeta'
  | 'coverArtist'
  | 'illustrationArtist'
  | 'proofreader';

export const META_AGENT_IDS: MetaAgentId[] = [
  'bookArchitect',
  'promptAdapter',
  'bibleCompactor',
  'briefSeeder',
  'briefGriller',
  'ideaDeveloper',
  'finalizer',
  'finaleAuditor',
  'workSummarizer',
  'bookIdeaInventor',
  'importAnalyst',
  'importMetaAnalyst',
  'styleSecretary',
  'chapterMeta',
  'coverArtist',
  'illustrationArtist',
  'proofreader',
];

export function isMetaAgentId(id: string): id is MetaAgentId {
  return (META_AGENT_IDS as string[]).includes(id);
}

/** Идентификатор агента: встроенный, служебный или созданный пользователем. */
export type AgentId = string;

/**
 * Что подаётся агенту на вход при запуске (в ручном режиме и в пайплайне).
 *
 * `context-chapter` — «Контекст + текст главы»: рекомендуемый режим для
 * аналитиков и ревизоров, которым нужен и канон, и сам текст. Остальные
 * значения взаимно исключающие, как и раньше (старые конфиги просто не
 * используют новый режим — миграция не нужна).
 */
export type AgentInputMode =
  | 'context'
  | 'chapter-content'
  | 'plan'
  | 'context-chapter'
  | 'custom';

/** Режимы, при которых агент видит текст главы (проверяет валидатор пайплайна). */
export function inputModeHasChapterText(mode: AgentInputMode): boolean {
  return mode === 'chapter-content' || mode === 'context-chapter';
}

export interface AgentConfig {
  id: AgentId;
  name: string;
  role: string;
  description: string;
  responseFormat: 'text' | 'json';
  systemPrompt: string;
  temperature: number;
  /** Максимум токенов ответа. undefined — дефолт провайдера (4096). */
  maxTokens?: number;
  /** true — встроенный агент (сбрасывается к дефолту); false/undefined — свой. */
  builtIn?: boolean;
  /** true — служебный агент (вне пайплайна, но сбрасывается к дефолту). */
  meta?: boolean;
  /** Что читает агент: контекст книги, текст главы, план или произвольную задачу. */
  inputMode?: AgentInputMode;
  /** Подсказка/шаблон задания для своего агента (плейсхолдер «[ЗАДАЧА]»). */
  customTaskHint?: string;
  /**
   * Схема ответа своего JSON-агента (`agents/schemaRegistry`). Не задана — JSON
   * только очищается от обёрток (прежнее поведение). Выбрана — ответ этапа
   * валидируется той же схемой, что у встроенных агентов, а не «на глаз».
   */
  schemaId?: string;
}

export function isBuiltInAgentId(id: string): id is BuiltInAgentId {
  return (BUILT_IN_AGENT_IDS as string[]).includes(id);
}

/** Агент считается «встроенным» для целей сброса, если он встроенный или служебный. */
export function isResettableAgentId(id: string): boolean {
  return isBuiltInAgentId(id) || isMetaAgentId(id);
}

export type ExtractedEntityDiff = InferredExtractedEntityDiff;
export type ContinuityIssue = z.infer<typeof ContinuityIssueSchema>;
/**
 * Результат проверки непрерывности плюс признак «этап не выполнялся».
 *
 * `skipped` живёт **на типе**, а не в `ContinuityCheckResultSchema`: поле в схеме
 * разрешило бы модели объявить себя пропущенной. Флаг ставит только код, который
 * знает настройки (`runContinuityChecker` при выключенных проверках), и читают
 * его таймлайн (`stageFinishStatus`), книга (отметка шага) и диалог.
 */
export type ContinuityCheckResult = InferredContinuityCheckResult & { skipped?: boolean };
export type CritiqueResult = InferredCritiqueResult;
export type BibleCompactionResult = InferredBibleCompactionResult;
