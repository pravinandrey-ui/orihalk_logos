/** Сжатие Библии мира (Путь B). */

import { BibleCompactionResult } from '../../types/agent';
import { Character, Item, Location, PlotLine } from '../../types/entities';
import { Book, type GenerationChannel } from '../../types/book';
import type { StageModelRoute } from '../../types/pipeline';

import { callJsonAgent, cleanJsonString } from './call';
import { getEffectiveAgentConfig } from './config';
import { BibleCompactionResultSchema } from '../schemas';
import { resolveMetaChannel } from '../../utils/metaChannel';
import { resolveCallRoute } from '../../utils/stageModelRouting';

/* ------------------------------------------------------------------ */
/* Сжатие Библии мира (Путь B)                                         */
/* ------------------------------------------------------------------ */

/** Вид сущности Библии, участвующей в ИИ-сжатии. */
export type EntityKind = 'character' | 'location' | 'item' | 'plotLine';

/** Любая сущность Библии (все четыре типа несут общий набор полей канона/лора). */
export type CompactableEntity = Character | Location | Item | PlotLine;

const ENTITY_KIND_LABELS: Record<EntityKind, string> = {
  character: 'Персонаж',
  location: 'Локация',
  item: 'Предмет',
  plotLine: 'Сюжетная линия',
};

/** Подпись вида сущности: её читает и промпт, и шапка чат-диалога. */
export function entityKindLabel(entityType: EntityKind): string {
  return ENTITY_KIND_LABELS[entityType];
}

/** Канал сжатия: служебный агент, поэтому решает `resolveMetaChannel`. */
export function bibleCompactionChannel(
  book: Book | null | undefined,
  manualChannel?: GenerationChannel | null
): 'api' | 'external' {
  return resolveMetaChannel(book, 'bibleCompactor', manualChannel);
}

/**
 * User-промпт сжатия — один на API и внешний чат: оба канала собирают текст
 * здесь, поэтому описание задачи не может разойтись.
 */
export function buildBibleCompactionUserPrompt(
  entity: CompactableEntity,
  entityType: EntityKind
): string {
  const parts: string[] = [
    `Тип сущности: ${ENTITY_KIND_LABELS[entityType]}`,
    `Имя сущности: ${entity.name}`,
    `Текущая сводка (description): ${entity.description?.trim() || '—'}`,
  ];

  const facts = (entity.canonFacts || []).map(f => f.trim()).filter(Boolean);
  if (facts.length > 0) {
    parts.push(`Текущие инварианты (canonFacts):\n- ${facts.join('\n- ')}`);
  }

  const details = (entity.details || '').trim();
  if (details) {
    parts.push(`Полный лор (details):\n${details}`);
  }

  parts.push('Сожми материал и верни JSON строго указанного формата.');

  return parts.join('\n\n');
}

/**
 * Мета-агент «Сжатие Библии»: превращает разросшийся лор сущности в короткую
 * сводку (`description`), проверяемые инварианты (`canonFacts`) и свёрнутый лор
 * (`details`). Инварианты и структура при этом не перефразируются до неузнаваемости —
 * промпт прямо требует сохранить все проверяемые факты.
 */
export async function runBibleCompactor(
  book: Book,
  entity: CompactableEntity,
  entityType: EntityKind,
  /**
   * Явная модель вызова. Нужна повтору пробы («Повторить с этой моделью»):
   * выбранная в диалоге модель идёт аргументом и ничего не запоминает.
   */
  route?: StageModelRoute
): Promise<BibleCompactionResult> {
  const agent = getEffectiveAgentConfig('bibleCompactor', book);

  return callJsonAgent({
    book,
    agent,
    userPrompt: buildBibleCompactionUserPrompt(entity, entityType),
    schemaId: 'bibleCompaction',
    agentName: agent.name,
    errorLabel: 'Ошибка сжатия Библии',
    route: route ? resolveCallRoute({ primary: route, fallback: null }) : undefined,
  });
}

/** Разбор ответа чата: та же схема, что у API-ветки. */
export function parseBibleCompactionAnswer(raw: string): BibleCompactionResult | null {
  try {
    return BibleCompactionResultSchema.parse(JSON.parse(cleanJsonString(raw)));
  } catch {
    return null;
  }
}
