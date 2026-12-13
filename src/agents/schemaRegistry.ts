/**
 * Реестр Zod-схем ответов модели: `schemaId` → схема.
 *
 * Идентификатор (а не сама схема) едет в воркер разбора: схемы не клонируются
 * через `postMessage`, а резолвятся по имени с обеих сторон. Один реестр — один
 * список допустимых ответов, поэтому неизвестный `schemaId` — ошибка, а не тихий
 * пропуск валидации.
 */
import type { z } from 'zod';
import {
  BibleCompactionResultSchema,
  BookIdeaResultSchema,
  BriefSeedResultSchema,
  ChapterMetaSchema,
  ContinuityCheckResultSchema,
  CritiqueResultSchema,
  ExtractedEntityDiffSchema,
  FinaleAuditResultSchema,
  FinalePlanResultSchema,
  PromptAdapterResultSchema,
  StyleSecretaryResultSchema,
  WorkSummaryResultSchema,
} from './schemas';

const SCHEMA_REGISTRY = {
  extractedEntityDiff: ExtractedEntityDiffSchema,
  continuityCheck: ContinuityCheckResultSchema,
  critique: CritiqueResultSchema,
  bibleCompaction: BibleCompactionResultSchema,
  styleSecretary: StyleSecretaryResultSchema,
  finalePlan: FinalePlanResultSchema,
  finaleAudit: FinaleAuditResultSchema,
  briefSeed: BriefSeedResultSchema,
  workSummary: WorkSummaryResultSchema,
  promptAdapter: PromptAdapterResultSchema,
  bookIdea: BookIdeaResultSchema,
  // Паспорт главы — служебный агент, но ответ у него такой же структурный:
  // без записи в реестре разбор жил бы отдельным `ChapterMetaSchema.parse`,
  // и «схемы ответов» отвечали бы в двух местах.
  chapterMeta: ChapterMetaSchema,
} as const;

export type SchemaId = keyof typeof SCHEMA_REGISTRY;

/** Тип разобранного ответа по идентификатору схемы. */
export type SchemaValue<K extends SchemaId> = z.infer<(typeof SCHEMA_REGISTRY)[K]>;

/** Схема по идентификатору; неизвестный id — явная ошибка. */
export function getAgentSchema<K extends SchemaId>(id: K): (typeof SCHEMA_REGISTRY)[K] {
  const schema = SCHEMA_REGISTRY[id];
  if (!schema) throw new Error(`Неизвестная схема ответа: ${String(id)}`);
  return schema;
}

/** Известен ли такой `schemaId` — для данных агента (значение приходит из хранилища). */
export function isSchemaId(value: string | undefined | null): value is SchemaId {
  return !!value && Object.prototype.hasOwnProperty.call(SCHEMA_REGISTRY, value);
}

/**
 * Подписи схем — единственный реестр для выбора в мастере агентов.
 * Без подписи выбор выглядел бы списком технических id.
 */
export const SCHEMA_LABELS: Record<SchemaId, string> = {
  extractedEntityDiff: 'Изменения мира (дифф сущностей)',
  continuityCheck: 'Проверка непрерывности',
  critique: 'Критика главы',
  bibleCompaction: 'Сжатие Библии',
  styleSecretary: 'Стилевой разбор',
  finalePlan: 'План завершения',
  finaleAudit: 'Аудит финала',
  briefSeed: 'Структура из брифа',
  workSummary: 'Саммари произведения',
  promptAdapter: 'Адаптация промптов',
  bookIdea: 'Идея книги',
  chapterMeta: 'Паспорт главы',
};
