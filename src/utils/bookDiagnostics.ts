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

import type { Book, BookStyleConfig } from '../types/book';
import { chapterVolume, formatGrouped } from './volumeCounters';
import { countLabel } from './pluralize';
import { countWrittenChapters, resolveChapterWordRange } from './chapterVolume';
import { computeBibleFreshness } from '../hooks/useBibleFreshness';
import { runStructuralContinuity } from './structuralContinuity';
import { assessFinaleDistance, collectOpenThreadsByScope } from './finaleControl';
import { describeFinaleDrift, finalePlanDrift } from './finaleProgress';
import { validateGraph } from './narrativeGraph';
import { BookIssue, withSystemic } from './bookIssue';
import { validateScenePlan } from './scenePlan';
import { buildContinuityLedger } from './continuity/ledger';
import { checkSceneAvailability } from './continuity/planCheck';
import { tryParseCritique } from './revisionBrief';
import { detectVoiceDrift } from './voice';
import { findGenreBriefGaps } from './genreChecks';

/** Сводки соседних разделов: только счётчики и подписи, без текстов. */
import type { SeriesContext } from '../types/series';

export interface BookDiagnosticsExtra {
  pipeline?: { errors: number; warnings: number; stageLabels?: string[] };
  promptAudit?: { count: number };
  /** Контекст серии: без него нефинальный том судится как самостоятельная книга. */
  series?: SeriesContext;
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

/**
 * Карточка сцены: P0-поля пусты. Старые книги без `scenePlan` не трогаем —
 * это не долг, а просто другой способ работы.
 */
function collectScenePlanIssues(book: Book, out: BookIssue[]) {
  for (const chapter of book.chapters) {
    if (!chapter.scenePlan) continue;
    const gaps = validateScenePlan(chapter.scenePlan).filter(issue => issue.severity === 'P0');
    if (gaps.length === 0) continue;
    pushChapterIssue(out, chapter, {
      code: 'scene-card-gaps',
      layer: 'structure',
      severity: 'warning',
      certainty: 'fact',
      title: `Глава ${chapter.number}: карточка сцены неполная`,
      detail: `${gaps.map(issue => issue.message).join(' ')} План отвечает «что происходит», карточка — «почему это сцена».`,
      action: { kind: 'switch-chapter', label: 'Открыть главу', chapterId: chapter.id },
    });
  }
}

/** Предметы из сцены, которых у POV-героя нет по Библии. */
function collectSceneAvailabilityIssues(book: Book, out: BookIssue[]) {
  for (const chapter of book.chapters) {
    const gaps = checkSceneAvailability(book, chapter);
    if (gaps.length === 0) continue;
    pushChapterIssue(out, chapter, {
      code: 'scene-needs-unavailable',
      layer: 'canon',
      severity: 'warning',
      certainty: 'fact',
      title: `Глава ${chapter.number}: предмет сцены недоступен герою`,
      detail: gaps.map(gap => gap.message).join(' '),
      action: { kind: 'switch-chapter', label: 'Открыть главу', chapterId: chapter.id },
    });
  }
}

/**
 * Ledger: детерминированные расхождения «у кого что и где». Только явные
 * конфликты Библии; отсутствие данных не считается ошибкой.
 */
function collectLedgerIssues(book: Book, out: BookIssue[]) {
  const { conflicts } = buildContinuityLedger(book);
  if (conflicts.length === 0) return;
  const first = conflicts[0];
  out.push({
    code: 'ledger-conflict',
    layer: 'canon',
    severity: 'warning',
    certainty: 'fact',
    title: `Библия: ${conflicts.length} ${conflicts.length === 1 ? 'расхождение' : 'расхождений'} владения/локаций`,
    detail: conflicts
      .slice(0, 2)
      .map(conflict => conflict.message)
      .join(' '),
    ...(first?.chapterNumber !== undefined
      ? { chapterNumber: first.chapterNumber }
      : {}),
    occurrences: conflicts.length,
    systemic: false,
  });
}

/**
 * Жанровое обещание: сохранённый ответ критика содержит нарушения профиля.
 * Читаем `analysisPayload.critic` той же формы, что критик показал в диалоге;
 * поле необязательное, отсутствие значит «критик жанр не проверял».
 */
function collectGenrePromiseIssues(book: Book, out: BookIssue[]) {
  for (const chapter of book.chapters) {
    const payload = chapter.analysisPayload;
    if (!payload?.critic) continue;
    // Замечания сняты до правки текста: не выдаём их за описание текущей главы.
    const payloadVersion =
      payload.criticTextUpdatedAt ?? payload.textUpdatedAt ?? payload.updatedAt;
    if (chapter.contentUpdatedAt !== undefined && payloadVersion < chapter.contentUpdatedAt) {
      continue;
    }
    const critique = tryParseCritique(payload.critic);
    const findings = Array.isArray(critique?.genreFindings) ? critique.genreFindings : [];
    const failures = findings.filter(
      finding =>
        finding &&
        typeof finding === 'object' &&
        (finding.verdict === 'fail' || finding.verdict === 'risk')
    );
    if (failures.length === 0) continue;
    const first = failures[0];
    const evidence = first.evidence?.trim();
    pushChapterIssue(out, chapter, {
      code: 'genre-promise-missed',
      layer: 'structure',
      severity: 'warning',
      certainty: 'likely',
      title: `Глава ${chapter.number}: нарушено жанровое обещание (${failures.length})`,
      detail: `${first.check}${evidence ? ` — ${evidence}` : ''}`,
      action: { kind: 'switch-chapter', label: 'Открыть главу', chapterId: chapter.id },
    });
  }
}

/**
 * Дрейф голоса: глава заметно отличается от авторского образца по ритму,
 * длине фраз, доле диалога или лексике. Мягкая подсказка, не приговор.
 */
function collectVoiceDriftIssues(book: Book, out: BookIssue[]) {
  const sample = book.styleConfig?.voiceSample;
  if (!sample?.trim()) return;
  for (const chapter of book.chapters) {
    if (!chapter.content?.trim()) continue;
    const report = detectVoiceDrift(sample, chapter.content);
    if (report.drift.length === 0) continue;
    pushChapterIssue(out, chapter, {
      code: 'voice-drift',
      layer: 'style',
      severity: 'warning',
      certainty: 'likely',
      title: `Глава ${chapter.number}: голос уходит от образца`,
      detail: report.drift
        .slice(0, 2)
        .map(item => item.message)
        .join(' '),
      action: { kind: 'open-style-selector', label: 'Открыть стиль книги' },
    });
  }
}

/**
 * Жанр и бриф: жанрово важные поля пусты. Мягкая рекомендация (`info`), а не
 * ошибка: старые брифы не становятся «неправильными» после обновления.
 */
function collectGenreBriefIssues(book: Book, out: BookIssue[]) {
  const gaps = findGenreBriefGaps(book);
  if (gaps.length === 0) return;
  out.push({
    code: 'genre-brief-gap',
    layer: 'idea',
    severity: 'info',
    certainty: 'fact',
    title: `Бриф и жанр «${gaps[0].genre}»: ${gaps.length} ${gaps.length === 1 ? 'опора' : 'опоры'} пусты`,
    detail: gaps
      .slice(0, 2)
      .map(gap => gap.message)
      .join(' '),
    occurrences: 1,
    systemic: false,
  });
}

/** Комментарии, потерявшие цитату: текст изменился, замечание осталось. */
function collectReviewCommentIssues(book: Book, out: BookIssue[]) {
  for (const chapter of book.chapters) {
    const orphaned = (chapter.reviewComments ?? []).filter(
      comment => comment.orphaned && comment.status === 'open'
    );
    if (orphaned.length === 0) continue;
    pushChapterIssue(out, chapter, {
      code: 'review-comment-orphaned',
      layer: 'structure',
      severity: 'info',
      certainty: 'fact',
      title: `Глава ${chapter.number}: ${countLabel(orphaned.length, [
        'комментарий потерял цитату',
        'комментария потеряли цитату',
        'комментариев потеряли цитату',
      ])}`,
      // Текст и цитата замечания — авторский текст. В диагностику он не
      // попадает: карточка показывает счётчик и ведёт к месту, а цитату автор
      // видит в самом замечании, где она и живет.
      detail:
        'Цитата больше не совпадает с текстом главы. Откройте замечание и сверьте фрагмент вручную.',
      action: { kind: 'switch-chapter', label: 'Открыть главу', chapterId: chapter.id },
    });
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

  const steps = book.generationConfig?.steps ?? [];
  const truncatedPipeline =
    steps.includes('text') &&
    !book.importSource &&
    (!steps.includes('plan') || !steps.includes('critique') || !steps.includes('revision'));
  if (truncatedPipeline) {
    out.push({
      code: 'truncated-pipeline',
      layer: 'pipeline',
      severity: 'warning',
      certainty: 'fact',
      title: 'Пайплайн усечён: нет плана, критика или ревизии',
      detail: 'Генерация без критика и ревизора возвращает нейрослоп. Дополните пайплайн до полного контура.',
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

/**
 * Стиль задан, если заполнено хоть одно поле `BookStyleConfig`.
 *
 * Раньше считались только жанры и манеры, поэтому книга с тон-инструкцией,
 * правилами, «избегать», образцом голоса или своими образцами получала ложное
 * «Стиль не задан», хотя все эти поля уходят в стилевой блок промпта.
 */
function hasStyle(style: BookStyleConfig | undefined): boolean {
  if (!style) return false;
  if (style.selectedGenres?.some(genre => !!genre.trim())) return true;
  if (style.selectedAuthors?.some(author => !!author.authorName.trim() || !!author.styleProfile)) {
    return true;
  }
  if (style.customToneInstructions?.trim()) return true;
  if (style.userQuotes && Object.values(style.userQuotes).some(quote => !!quote?.trim())) return true;
  if (style.styleRules?.some(rule => !!rule.trim())) return true;
  if (style.styleAvoid?.some(rule => !!rule.trim())) return true;
  if (style.voiceSample?.trim()) return true;
  // `styleVariance` — модификатор поверх манеры, а не сама манера. У новой книги
  // он часто стоит по умолчанию (`balanced`), поэтому «стиль задан» по нему
  // делал бы предупреждение вечно молчащим.
  return false;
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
  collectScenePlanIssues(book, out);
  collectSceneAvailabilityIssues(book, out);
  collectLedgerIssues(book, out);
  collectGenrePromiseIssues(book, out);
  collectVoiceDriftIssues(book, out);
  collectGenreBriefIssues(book, out);
  collectReviewCommentIssues(book, out);
  collectNarrativeIssues(book, out);
  collectPromptIssues(book, extra, out);
  collectCanonIssues(book, out);

  const byScope = collectOpenThreadsByScope(book);
  const open = byScope.book;
  const seriesOpen = byScope.series;
  const series = extra.series;
  const nonFinalVolume = series && !series.isFinalVolume;
  const hasLocal = open.all.length > 0;
  const onlySeries = !hasLocal && seriesOpen.all.length > 0;
  const totalOpen = open.all.length + seriesOpen.all.length;
  if (assessFinaleDistance(book).reached && (hasLocal || onlySeries)) {
    // В нефинальном томе «нормальны» только сквозные линии; открытая локальная
    // линия — дефект арки тома, и он остаётся warning.
    const informational = onlySeries && nonFinalVolume;
    out.push({
      code: 'finale-open-lines',
      layer: 'structure',
      severity: informational ? 'info' : 'warning',
      certainty: 'fact',
      title: informational
        ? `Том ${series.position} из ${series.total}: сквозные линии продолжаются в следующем томе`
        : `Финал написан, а линий открыто: ${countLabel(totalOpen, ['линия', 'линии', 'линий'])}`,
      detail: informational
        ? `Сквозных серии: ${seriesOpen.all.length}. Их закроет финал серии.`
        : `Локальных основных — ${countLabel(open.main.length, ['линия', 'линии', 'линий'])}${seriesOpen.all.length > 0 ? `, сквозных серии — ${seriesOpen.all.length}` : ''}. Читатель закроет книгу с вопросом, если нить оборвалась без ответа.`,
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
      severity: assessFinaleDistance(book).reached && !nonFinalVolume ? 'critical' : 'warning',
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

  if (written > 0 && !hasStyle(book.styleConfig)) {
    out.push({
      code: 'no-style',
      layer: 'style',
      severity: 'warning',
      certainty: 'fact',
      title: 'Стиль не задан: модель пишет своим голосом',
      detail:
        'Без жанра, манеры, тона и правил стиль не передаётся в промпт — соседние главы звучат по-разному.',
      action: { kind: 'open-style-selector', label: 'Настроить стиль' },
      occurrences: 1,
      systemic: false,
    });
  }

  collectVolumeIssues(book, out);
  collectTechnicalIssues(book, extra, out, written);

  return withSystemic(out, written);
}
