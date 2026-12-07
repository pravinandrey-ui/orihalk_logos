/**
 * Сбор причин: почему глава или книга удалась/просела.
 *
 * Всё считается детерминированно из книги и уже посчитанных сводок. Тексты
 * замечаний соседних разделов **не копируются**: здесь только счётчик, топ
 * подписей этапов и ссылка на место, где замечание живёт целиком
 * (`PipelineHealthPanel`, `PromptAuditBanner`, `FinaleAuditPanel`,
 * `BibleFreshnessDialog`).
 *
 * Достоверность: `fact` — измерение по данным, `likely` — вывод из фактов,
 * `low-data` — догадка при нехватке данных. `collectBookIssues` никогда не
 * бросает: битая книга не должна уносить раздел.
 */

import type { Book } from '../types/book';
import { chapterVolume, formatGrouped } from './volumeCounters';
import { countLabel } from './pluralize';
import { countWrittenChapters, resolveChapterWordRange } from './chapterVolume';
import { computeBibleFreshness } from '../hooks/useBibleFreshness';
import { runStructuralContinuity } from './structuralContinuity';
import { assessFinaleDistance, collectOpenThreads } from './finaleControl';
import { describeFinaleDrift, finalePlanDrift } from './finaleProgress';
import { validateGraph } from './narrativeGraph';
import { BookIssue, withSystemic } from './bookIssue';

/** Сводки соседних разделов: только счётчики и подписи, без текстов. */
export interface BookDiagnosticsExtra {
  pipeline?: { errors: number; warnings: number; stageLabels?: string[] };
  promptAudit?: { count: number };
  /** Сбои API из журнала вызовов. */
  failedRequests?: number;
  /** Сборка промпта для аудита упала: причина не создаётся, но нужна оговорка. */
  promptAuditFailed?: boolean;
}

type ChapterIssueSeed = Omit<BookIssue, 'chapterId' | 'chapterNumber' | 'systemic' | 'occurrences'>;

function pushChapterIssue(
  out: BookIssue[],
  chapter: { id: string; number: number },
  issue: ChapterIssueSeed
) {
  out.push({
    ...issue,
    chapterId: chapter.id,
    chapterNumber: chapter.number,
    occurrences: 1,
    systemic: false,
  });
}

/** Топ-подписи этапов: полные тексты замечаний остаются в своих панелях. */
function stageLabels(labels: string[] | undefined): string | undefined {
  const top = (labels ?? []).slice(0, 3).filter(Boolean);
  return top.length > 0 ? `Этапы: ${top.join(' · ')}` : undefined;
}

/** План ↔ текст: у главы с текстом нет плана или план ждёт текста. */
function collectPlanIssues(book: Book, out: BookIssue[]) {
  for (const chapter of book.chapters) {
    const hasText = (chapter.content || '').trim().length > 0;
    const hasPlan = (chapter.plan || '').trim().length > 0;
    if (hasText && !hasPlan) {
      pushChapterIssue(out, chapter, {
        code: 'chapter-without-plan',
        layer: 'structure',
        severity: 'warning',
        certainty: 'fact',
        title: `Глава ${chapter.number}: текст есть, плана нет`,
        detail: 'План задаёт сцену и ставки. Без него агенты правят и продолжают текст наугад.',
        action: { kind: 'switch-chapter', label: 'Открыть главу', chapterId: chapter.id },
      });
    }
    if (!hasText && hasPlan) {
      pushChapterIssue(out, chapter, {
        code: 'chapter-plan-no-text',
        layer: 'structure',
        severity: 'info',
        certainty: 'fact',
        title: `Глава ${chapter.number}: план ждёт текста`,
        detail: 'План уже есть — осталось написать текст: этап «Написать текст» возьмёт его как основу.',
        action: { kind: 'switch-chapter', label: 'Открыть главу', chapterId: chapter.id },
      });
    }
  }
}

/** Промпт и модель: замечания пайплайна, аудит промпта, устаревший канал. */
function collectPromptIssues(book: Book, extra: BookDiagnosticsExtra, out: BookIssue[]) {
  const pipeline = extra.pipeline;
  if (pipeline && (pipeline.errors > 0 || pipeline.warnings > 0)) {
    const total = pipeline.errors + pipeline.warnings;
    out.push({
      code: 'pipeline-health',
      layer: 'prompt',
      severity: pipeline.errors > 0 ? 'critical' : 'warning',
      certainty: 'fact',
      title: `Пайплайн: ${countLabel(total, ['замечание', 'замечания', 'замечаний'])}`,
      detail: stageLabels(pipeline.stageLabels),
      action: { kind: 'open-agent-tab', label: 'Открыть пайплайн', tab: 'pipelines' },
      occurrences: 1,
      systemic: false,
    });
  }

  const audit = extra.promptAudit;
  if (audit && audit.count > 0) {
    out.push({
      code: 'prompt-drift',
      layer: 'prompt',
      severity: 'warning',
      certainty: 'fact',
      title: `Промпт расходится с настройками: ${countLabel(audit.count, ['замечание', 'замечания', 'замечаний'])}`,
      detail: 'Объём, подписи интерфейса или дубли служебных блоков в собранном промпте.',
      action: { kind: 'open-agent-tab', label: 'Открыть пайплайн', tab: 'pipelines' },
      occurrences: 1,
      systemic: false,
    });
  }

  const legacyChannel = book.generationConfig?.channel;
  if (legacyChannel === 'api' || legacyChannel === 'external') {
    out.push({
      code: 'config-drift',
      layer: 'prompt',
      severity: 'warning',
      certainty: 'fact',
      title: 'Канал прогона перекрывает режимы этапов',
      detail: 'Поле осталось от старых книг: сбросьте канал в панели пайплайна.',
      action: { kind: 'open-agent-tab', label: 'Открыть пайплайн', tab: 'pipelines' },
      occurrences: 1,
      systemic: false,
    });
  }
}

/** Канон: свежесть Библии и локальные противоречия. */
function collectCanonIssues(book: Book, out: BookIssue[]) {
  const freshness = computeBibleFreshness(book);
  if (freshness.isStale) {
    const first = freshness.staleChapters[0];
    out.push({
      code: 'bible-stale',
      layer: 'canon',
      severity: 'warning',
      certainty: 'fact',
      title: 'Библия отстаёт от текста',
      detail: `Не учтено ${countLabel(freshness.staleChapters.length, ['глава', 'главы', 'глав'])}. Канон читается агентами в каждом промпте, поэтому отставание расходится по всей книге.`,
      ...(first ? { chapterId: first.id, chapterNumber: first.number } : {}),
      action: first
        ? { kind: 'switch-chapter', label: 'Открыть главу', chapterId: first.id }
        : undefined,
      occurrences: freshness.staleChapters.length,
      systemic: false,
    });
  }

  const structural = runStructuralContinuity(book).issues.filter(issue => issue.severity !== 'info');
  if (structural.length > 0) {
    const names = structural
      .slice(0, 3)
      .map(issue => issue.entityName)
      .filter(Boolean);
    out.push({
      code: 'continuity-issues',
      layer: 'canon',
      severity: structural.some(issue => issue.severity === 'critical') ? 'critical' : 'warning',
      certainty: 'fact',
      title: `Непрерывность: ${countLabel(structural.length, ['замечание', 'замечания', 'замечаний'])}`,
      detail: names.length > 0 ? names.join(' · ') : undefined,
      occurrences: 1,
      systemic: false,
    });
  }
}

/**
 * Структура графа повествования: цикл, ссылка на несуществующую главу, ветка без
 * развилки. Граф строится редко (структура меняется реже текста), а проверять его
 * обязательно: сломанный граф даёт неверный порядок чтения и номера глав, то есть
 * тихо ломает промпты, аналитику и экспорт.
 */
function collectNarrativeIssues(book: Book, out: BookIssue[]) {
  for (const issue of validateGraph(book)) {
    const firstId = issue.chapterIds[0];
    const first = firstId ? book.chapters.find(chapter => chapter.id === firstId) : undefined;
    out.push({
      code: 'narrative-graph',
      layer: 'structure',
      severity: 'warning',
      certainty: 'fact',
      title: issue.message,
      detail:
        issue.code === 'cycle'
          ? 'Порядок чтения восстановлен по порядку документа: номера глав могут не совпадать с развилками.'
          : 'Пока структура не исправлена, граф и экспорт работают по догадке.',
      ...(first ? { chapterId: first.id, chapterNumber: first.number } : {}),
      action: first
        ? { kind: 'switch-chapter', label: 'Открыть главу', chapterId: first.id }
        : undefined,
      occurrences: 1,
      systemic: false,
    });
  }
}

/** Объём: главы вне коридора книги. */
function collectVolumeIssues(book: Book, out: BookIssue[]) {
  const range = resolveChapterWordRange(book);
  for (const chapter of book.chapters) {
    if ((chapter.content || '').trim().length === 0) continue;
    const words = chapterVolume(chapter).words;
    if (words <= 0 || (words <= range.max && words >= range.min)) continue;
    const far = words > range.max * 1.3 || words < range.min * 0.7;
    pushChapterIssue(out, chapter, {
      code: 'chapter-out-of-range',
      layer: 'volume',
      severity: far ? 'warning' : 'info',
      certainty: 'fact',
      title: `Глава ${chapter.number}: ${formatGrouped(words)} сл. вне коридора ${range.min}–${range.max}`,
      detail: far
        ? 'Такой разрыв читается как другая книга: ритм и вес сцены теряются.'
        : 'Небольшое отклонение: следите, чтобы соседние главы не уходили следом.',
      action: { kind: 'switch-chapter', label: 'Открыть главу', chapterId: chapter.id },
    });
  }
}

/** Техника: обрыв ответа, сбои API, отсутствие оценок, ручная правка. */
function collectTechnicalIssues(
  book: Book,
  extra: BookDiagnosticsExtra,
  out: BookIssue[],
  written: number
) {
  const chapters = book.chapters.filter(ch => (ch.content || '').trim().length > 0);

  for (const chapter of chapters) {
    const truncated = (chapter.run?.stages ?? []).some(stage => stage.meta.truncationSuspected);
    if (truncated) {
      pushChapterIssue(out, chapter, {
        code: 'run-truncated',
        layer: 'technical',
        severity: 'warning',
        certainty: 'fact',
        title: `Глава ${chapter.number}: ответ, вероятно, оборван лимитом токенов`,
        detail: 'Оборванный ответ обрывает и сцену. Поднимите лимит токенов этапа и перезапустите его.',
        action: { kind: 'switch-chapter', label: 'Открыть главу', chapterId: chapter.id },
      });
    }
  }

  if ((extra.failedRequests ?? 0) > 0) {
    out.push({
      code: 'api-errors',
      layer: 'technical',
      severity: 'info',
      certainty: 'fact',
      title: `Сбои API в журнале: ${countLabel(extra.failedRequests ?? 0, ['запись', 'записи', 'записей'])}`,
      occurrences: 1,
      systemic: false,
    });
  }

  const unanalyzed = chapters.filter(ch => !ch.analysis);
  if (written >= 3 && unanalyzed.length > 0) {
    out.push({
      code: 'analysis-missing',
      layer: 'technical',
      severity: 'info',
      certainty: 'low-data',
      title: `Без оценки анализа: ${countLabel(unanalyzed.length, ['глава', 'главы', 'глав'])}`,
      detail: 'Качество по главам считается только по оценкам Критика.',
      occurrences: unanalyzed.length,
      systemic: false,
    });
  }

  for (const chapter of chapters) {
    const run = chapter.run;
    if (!run || run.textUpdatedAt === undefined) continue;
    if (run.textUpdatedAt === chapter.contentUpdatedAt) continue;
    pushChapterIssue(out, chapter, {
      code: 'manual-edit',
      layer: 'technical',
      severity: 'info',
      certainty: 'fact',
      title: `Глава ${chapter.number}: текст правился вручную после прогона`,
      detail: 'Ручная правка не проверена агентами: условия прогона к ней применимы частично.',
      action: { kind: 'switch-chapter', label: 'Открыть главу', chapterId: chapter.id },
    });
  }
}

/** Собирает причины книги. Никогда не бросает. */
export function collectBookIssues(book: Book, extra: BookDiagnosticsExtra = {}): BookIssue[] {
  const out: BookIssue[] = [];
  const written = countWrittenChapters(book);

  if (written > 0 && !book.creativeBrief) {
    out.push({
      code: 'no-brief',
      layer: 'idea',
      severity: 'warning',
      certainty: 'likely',
      title: 'Замысел не разобран: сцены держатся на плане глав, а не на конфликте',
      detail: 'Бриф замысла задаёт конфликт и ставки — агенты читают их в каждом промпте.',
      occurrences: 1,
      systemic: false,
    });
  }

  collectPlanIssues(book, out);
  collectNarrativeIssues(book, out);
  collectPromptIssues(book, extra, out);
  collectCanonIssues(book, out);

  const open = collectOpenThreads(book);
  if (assessFinaleDistance(book).reached && open.all.length > 0) {
    out.push({
      code: 'finale-open-lines',
      layer: 'structure',
      severity: 'warning',
      certainty: 'fact',
      title: `Финал написан, а линий открыто: ${countLabel(open.all.length, ['линия', 'линии', 'линий'])}`,
      detail: `Основных среди них — ${countLabel(open.main.length, ['линия', 'линии', 'линий'])}. Читатель закроет книгу с вопросом, если нить оборвалась без ответа.`,
      action: { kind: 'open-finale', label: 'Открыть аудит финала', step: 'audit' },
      occurrences: 1,
      systemic: false,
    });
  }

  // План завершения ↔ факт главы: назначенное закрытие не состоялось. Считается
  // на чтении (второго хранилища нет), поэтому причина ловит и правку руками.
  const drift = finalePlanDrift(book);
  if (drift.length > 0) {
    const first = drift.find(item => book.chapters.some(ch => ch.id === item.chapterId));
    out.push({
      code: 'finale-plan-drift',
      layer: 'canon',
      // Написанный финал делает расхождение критичным: книга уже закрыта, а
      // обещанные развязки не состоялись — исправлять нечем, кроме новой главы.
      severity: assessFinaleDistance(book).reached ? 'critical' : 'warning',
      certainty: 'fact',
      title: `План завершения разошёлся с текстом: ${countLabel(drift.length, ['линия', 'линии', 'линий'])}`,
      detail: describeFinaleDrift(drift),
      ...(first ? { chapterId: first.chapterId, chapterNumber: first.chapterNumber } : {}),
      action: first
        ? { kind: 'switch-chapter', label: 'Открыть главу', chapterId: first.chapterId }
        : undefined,
      occurrences: drift.length,
      systemic: false,
    });
  }

  const style = book.styleConfig;
  const hasStyle =
    (style?.selectedGenres?.length ?? 0) > 0 || (style?.selectedAuthors?.length ?? 0) > 0;
  if (written > 0 && !hasStyle) {
    out.push({
      code: 'no-style',
      layer: 'style',
      severity: 'warning',
      certainty: 'fact',
      title: 'Стиль не задан: модель пишет своим голосом',
      detail: 'Без жанра и манеры стиль не передаётся в промпт — соседние главы звучат по-разному.',
      action: { kind: 'open-style-selector', label: 'Настроить стиль' },
      occurrences: 1,
      systemic: false,
    });
  }

  collectVolumeIssues(book, out);
  collectTechnicalIssues(book, extra, out, written);

  return withSystemic(out, written);
}
