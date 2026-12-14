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

import { useMemo } from 'react';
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

  return useMemo<BookDiagnosticsExtra>(() => {
    if (!book) return {};

    const stages = resolveRunStages(book);

    // Override-промпты: книга важнее пресета — проверяем оба уровня.
    const overrides: Record<string, string> = {};
    for (const stage of book.pipeline?.stages ?? []) {
      if (stage.systemPromptOverride) overrides[stage.id] = stage.systemPromptOverride;
    }
    for (const stage of stages) {
      if (!overrides[stage.id] && stage.systemPromptOverride) {
        overrides[stage.id] = stage.systemPromptOverride;
      }
    }

    const health = validatePipeline(stages, configs, book, overrides);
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

    if (book.seriesId) {
      const series = seriesContextFromMeta(bookList, book.seriesId, book.id);
      if (series) extra.series = series;
    }

    // Сбой сборки промпта не должен уносить раздел: причина не создаётся,
    // но в «Ограничениях» появляется честная строка.
    try {
      const target = book.chapters.find(ch => (ch.content || '').trim().length > 0);
      const chapterNumber = target?.number ?? 1;
      let count = 0;
      for (const stage of stages) {
        if (!TEXT_STAGE_KINDS.includes(stage.kind)) continue;
        count += auditPrompts({
          system: buildStageSystemPrompt(book, stage),
          user: buildStageUserPrompt(book, stage, chapterNumber),
          book,
        }).length;
      }
      extra.promptAudit = { count };
    } catch {
      extra.promptAuditFailed = true;
    }

    return extra;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, configs, failedRequests, bookList]);
}
