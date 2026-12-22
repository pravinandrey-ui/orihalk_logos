/**
 * Сводки соседних разделов для реестра причин.
 *
 * Аналитика не пересчитывает чужие проверки, а берёт их результат: здоровье
 * пайплайна (`validatePipeline`), аудит собранного промпта (`auditPrompts` по
 * `buildStageSystemPrompt` / `buildStageUserPrompt`) и число сбоев API из
 * журнала. Тексты замечаний не копируются — только счётчики и подписи этапов:
 * полные тексты живут в `PipelineHealthPanel`, `PromptAuditBanner` и
 * `FinaleAuditPanel`.
 */

import { useMemo, useRef } from 'react';
import type { Book } from '../../types/book';
import { useAgentConfigs } from '../../stores/useAgentConfigs';
import { useApiStatsStore } from '../../stores/useApiStatsStore';
import { resolveRunStages } from '../../utils/pipelineResolve';
import { validatePipeline } from '../../utils/pipelineValidation';
import { auditPrompts } from '../../utils/promptAudit';
import type { BookDiagnosticsExtra } from '../../utils/bookDiagnostics';
import { readBookSpend } from '../../utils/bookSpend';
import { buildStageSystemPrompt, buildStageUserPrompt } from '../../agents/runner';
import { useBookStore } from '../../stores/useBookStore';
import { seriesContextFromMeta } from '../../types/series';

/** Этапы, правящие текст: только их промпт сверяем с настройками объёма. */
const TEXT_STAGE_KINDS = ['prose', 'revision'];

export function useDiagnosticsExtra(book: Book | null): BookDiagnosticsExtra {
  const configs = useAgentConfigs(book);
  const bookList = useBookStore(state => state.bookList);
  // Сбои считаем по книге: раздел читает одну книгу, общий итог приложения живёт
  // в «Настройках → Статистика токенов».
  const byBook = useApiStatsStore(state => state.byBook);
  const failedRequests = book ? readBookSpend(byBook, book.id).failedRequests : 0;
  // Кэш по версии книги: аудит промпта — самая дорогая часть раздела.
  const signature = book ? `${book.id}:${book.updatedAt}` : '';
  // Версия книги — ключ кэша; сам объект читаем свежим, не добавляя его в
  // зависимости (иначе аудит пересчитывался бы на каждую правку при том же
  // `updatedAt`).
  const bookRef = useRef(book);
  bookRef.current = book;

  return useMemo<BookDiagnosticsExtra>(() => {
    if (!signature) return {};
    const currentBook = bookRef.current;
    if (!currentBook) return {};

    const stages = resolveRunStages(currentBook);

    // Override-промпты: книга важнее пресета — проверяем оба уровня.
    const overrides: Record<string, string> = {};
    for (const stage of currentBook.pipeline?.stages ?? []) {
      if (stage.systemPromptOverride) overrides[stage.id] = stage.systemPromptOverride;
    }
    for (const stage of stages) {
      if (!overrides[stage.id] && stage.systemPromptOverride) {
        overrides[stage.id] = stage.systemPromptOverride;
      }
    }

    const health = validatePipeline(stages, configs, currentBook, overrides);
    const extra: BookDiagnosticsExtra = {
      pipeline: {
        errors: health.errors,
        warnings: health.warnings,
        stageLabels: health.issues
          .map(issue => issue.stageLabel ?? '')
          .filter((label): label is string => Boolean(label)),
      },
      failedRequests,
    };

    if (currentBook.seriesId) {
      const series = seriesContextFromMeta(bookList, currentBook.seriesId, currentBook.id);
      if (series) extra.series = series;
    }

    // Сбой сборки промпта не должен уносить раздел: причина не создаётся,
    // но в «Ограничениях» появляется честная строка.
    try {
      const target = currentBook.chapters.find(ch => (ch.content || '').trim().length > 0);
      const chapterNumber = target?.number ?? 1;
      let count = 0;
      for (const stage of stages) {
        if (!TEXT_STAGE_KINDS.includes(stage.kind)) continue;
        count += auditPrompts({
          system: buildStageSystemPrompt(currentBook, stage),
          user: buildStageUserPrompt(currentBook, stage, chapterNumber),
          book: currentBook,
        }).length;
      }
      extra.promptAudit = { count };
    } catch {
      extra.promptAuditFailed = true;
    }

    return extra;
  }, [signature, configs, failedRequests, bookList]);
}
