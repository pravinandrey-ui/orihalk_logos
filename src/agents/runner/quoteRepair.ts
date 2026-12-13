/**
 * Авторемонт цитат «Хранителя мира».
 *
 * Модель уверена, что цитата дословная, а в тексте её нет. Вместо того чтобы
 * молча выбросить запись, в API-прогоне делаем один дешёвый запрос: показываем
 * главу и отброшенные записи, просим вернуть точные подстроки. Ответ снова
 * проходит `enforceSourceQuotes`; что не подтвердилось — остаётся rejected.
 *
 * В чат-режиме тот же промпт можно скопировать вручную: `buildQuoteRepairPrompt`
 * не зависит от транспорта.
 */
import type { ExtractedEntityDiff } from '../../types/agent';
import type { RejectedDiffRecord } from '../../types/revision';
import { asArray, asRecord, asString } from '../../utils/jsonValue';

export interface QuoteRepair {
  id: number;
  sourceQuote: string;
}

export const QUOTE_REPAIR_SYSTEM_PROMPT = `[РОЛЬ]
Ты — корректор цитат в редакторском пайплайне.

[ЗАДАЧА]
Для каждой записи найди в тексте главы точную подстроку, которая подтверждает именно эту запись. Верни только JSON.

[ПРАВИЛА]
1. Цитата — дословная подстрока из текста главы, без многоточий, без скобок и без пересказа.
2. Если точной подстроки нет — верни для неё пустую строку. Не выдумывай.
3. Не меняй смысл записи; исправляй только цитату.
4. Ответ — один JSON-объект без markdown и комментариев.`;

/** Промпт для API-ремонта и для ручного копирования в чат. */
export function buildQuoteRepairPrompt(
  chapterContent: string,
  rejected: RejectedDiffRecord[]
): string {
  const records = rejected
    .map((item, index) => {
      const record = JSON.stringify(item.record).slice(0, 500);
      return `#${index} category=${item.category}; name=${item.name || '—'}; reason=${item.reason}; record=${record}`;
    })
    .join('\n');
  return `[ТЕКСТ ГЛАВЫ]
${chapterContent}

[ЗАПИСИ, КОТОРЫЕ НУЖНО ПОДТВЕРДИТЬ]
${records}

[ФОРМАТ ОТВЕТА]
{"repairs":[{"id":0,"sourceQuote":"точная подстрока из текста"}]}
Верни repair для каждой записи; если точной подстроки нет — sourceQuote: "".`;
}

export function parseQuoteRepairs(raw: string): QuoteRepair[] {
  try {
    const parsed = asRecord(JSON.parse(raw));
    return asArray(parsed?.repairs)
      .map(item => {
        const record = asRecord(item);
        const id = typeof record?.id === 'number' ? record.id : Number(record?.id);
        const sourceQuote = asString(record?.sourceQuote).trim();
        return Number.isInteger(id) && id >= 0 ? { id, sourceQuote } : null;
      })
      .filter((item): item is QuoteRepair => Boolean(item));
  } catch {
    return [];
  }
}

/**
 * Возвращает записи с подставленными цитатами. Окончательную проверку делает
 * вызывающий через `enforceSourceQuotes`: здесь мы не доверяем модели.
 */
export function applyQuoteRepairs(
  diff: ExtractedEntityDiff,
  rejected: RejectedDiffRecord[],
  repairs: QuoteRepair[]
): ExtractedEntityDiff {
  const next: ExtractedEntityDiff = { ...diff };
  const buckets = next as unknown as Record<string, Array<Record<string, unknown>>>;
  for (const repair of repairs) {
    const target = rejected[repair.id];
    if (!target || !repair.sourceQuote.trim()) continue;
    const bucket = buckets[target.category];
    if (!Array.isArray(bucket)) continue;
    bucket.push({ ...target.record, sourceQuote: repair.sourceQuote.trim() });
  }
  return next;
}

/** Ремонт доступен только в API-контуре: в чате автор копирует промпт сам. */
export function shouldAutoRepairQuotes(route: { primary?: { provider?: string } } | null | undefined): boolean {
  return Boolean(route?.primary?.provider);
}
