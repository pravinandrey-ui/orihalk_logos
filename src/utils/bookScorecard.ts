/**
 * Scorecard книги: шесть критериев «здоровья» и один вердикт.
 *
 * Всё считается из книги детерминированно: ни вызова API, ни новых ключей
 * хранения. Критерий без данных — `unknown`, а не «всё хорошо»: при меньшом трёх
 * написанных глав вердикт всегда `insufficient` («судить рано»), иначе раздел
 * давал бы ложный `on-track` на первой главе.
 *
 * Не путать две шкалы: `ChapterAnalysis.*` — оценка критика 0..100
 * («Качество»), `Chapter.emotionalScore` — провенанс накала −5…+5 (арка).
 */

import type { Book } from '../types/book';
import { chapterVolume, formatGrouped } from './volumeCounters';
import { countWrittenChapters, resolveChapterWordRange, formatChapterWordRange } from './chapterVolume';
import { computeBibleFreshness } from '../hooks/useBibleFreshness';
import { runStructuralContinuity } from './structuralContinuity';
import { countLabel } from './pluralize';

type ScorecardCriterionId = 'plan' | 'volume' | 'canon' | 'continuity' | 'quality' | 'arc';
type ScorecardStatus = 'ok' | 'fail' | 'unknown';

export interface ScorecardCriterion {
  id: ScorecardCriterionId;
  label: string;
  status: ScorecardStatus;
  /** Короткий факт под пилюлей: цифра или причина `unknown`. */
  value: string;
}

export interface BookScorecard {
  criteria: ScorecardCriterion[];
  written: number;
  okCount: number;
  failCount: number;
  unknownCount: number;
}

/** Минимум написанных глав, ниже которого вердикт — «судить рано». */
const MIN_CHAPTERS_FOR_VERDICT = 3;

/** Порог сводного индекса критика, ниже которого глава считается просевшей. */
export const QUALITY_OK_THRESHOLD = 55;

/** Медиана: устойчивее среднего, когда одна глава вдвое длиннее остальных. */
export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

/** Самая длинная серия одинаковых значений подряд (плато накала). */
export function longestEqualRun(values: Array<number | undefined>): number {
  let best = 0;
  let run = 0;
  let previous: number | undefined;
  for (const value of values) {
    if (typeof value === 'number' && value === previous) {
      run += 1;
    } else {
      run = typeof value === 'number' ? 1 : 0;
    }
    previous = value;
    best = Math.max(best, run);
  }
  return best;
}

function writtenChapters(book: Book) {
  return book.chapters.filter(ch => (ch.content || '').trim().length > 0);
}

/** Собирает scorecard книги. Никогда не бросает. */
export function buildBookScorecard(book: Book): BookScorecard {
  // «Написано» — главы, в которых уже есть текст. Раньше здесь считались только
  // полностью пройденные этапы, и черновик с готовыми главами показывал «0 глав,
  // судить рано» — цифра расходилась с тем, что автор видит в дереве.
  const chapters = writtenChapters(book);
  const written = chapters.length;
  const enoughData = written >= MIN_CHAPTERS_FOR_VERDICT;
  const range = resolveChapterWordRange(book);
  const criteria: ScorecardCriterion[] = [];

  // 1. Замысел: у каждой написанной главы есть план.
  const withoutPlan = chapters.filter(ch => !(ch.plan || '').trim()).length;
  criteria.push({
    id: 'plan',
    label: 'Замысел',
    status: written === 0 ? 'unknown' : withoutPlan > 0 ? 'fail' : 'ok',
    value:
      written === 0
        ? 'глав с текстом нет'
        : withoutPlan > 0
          ? `без плана — ${countLabel(withoutPlan, ['глава', 'главы', 'глав'])}`
          : 'план у всех глав',
  });

  // 2. Объём: медиана написанных глав в коридоре книги.
  const medianWords = median(chapters.map(ch => chapterVolume(ch).words));
  criteria.push({
    id: 'volume',
    label: 'Объём',
    status: !enoughData ? 'unknown' : medianWords < range.min || medianWords > range.max ? 'fail' : 'ok',
    value: !enoughData
      ? 'мало данных'
      : `медиана ${formatGrouped(medianWords)} · ${formatChapterWordRange(range)}`,
  });

  // 3. Канон: Библия не отстаёт от текста.
  const freshness = computeBibleFreshness(book);
  criteria.push({
    id: 'canon',
    label: 'Канон',
    status: written === 0 ? 'unknown' : freshness.isStale ? 'fail' : 'ok',
    value:
      written === 0
        ? 'глав с текстом нет'
        : freshness.isStale
          ? `Библия отстаёт: ${countLabel(freshness.staleChapters.length, ['глава', 'главы', 'глав'])}`
          : 'Библия актуальна',
  });

  // 4. Непрерывность: локальные проверки Библии (без LLM).
  const structural = runStructuralContinuity(book);
  const structuralProblems = structural.issues.filter(issue => issue.severity !== 'info').length;
  criteria.push({
    id: 'continuity',
    label: 'Непрерывность',
    status: written === 0 ? 'unknown' : structuralProblems > 0 ? 'fail' : 'ok',
    value:
      written === 0
        ? 'глав с текстом нет'
        : structuralProblems > 0
          ? `замечаний — ${countLabel(structuralProblems, ['замечание', 'замечания', 'замечаний'])}`
          : 'противоречий не найдено',
  });

  // 5. Качество: средняя оценка критика по главам с оценкой.
  const analyzed = chapters
    .map(ch => ch.analysis)
    .filter((analysis): analysis is NonNullable<typeof analysis> => !!analysis);
  const averageComposite =
    analyzed.length > 0
      ? Math.round(analyzed.reduce((sum, analysis) => sum + analysis.composite, 0) / analyzed.length)
      : 0;
  criteria.push({
    id: 'quality',
    label: 'Качество',
    status: analyzed.length === 0 ? 'unknown' : averageComposite < QUALITY_OK_THRESHOLD ? 'fail' : 'ok',
    value:
      analyzed.length === 0
        ? 'оценок нет — запустите Критика'
        : `средняя ${averageComposite} · оценено ${countLabel(analyzed.length, ['глава', 'главы', 'глав'])}`,
  });

  // 6. Арка: накал заполнен и не превратился в плато.
  const scored = chapters.filter(ch => typeof ch.emotionalScore === 'number');
  const coverage = written > 0 ? scored.length / written : 0;
  const plateau = longestEqualRun(chapters.map(ch => ch.emotionalScore));
  criteria.push({
    id: 'arc',
    label: 'Арка',
    status: !enoughData ? 'unknown' : coverage < 0.6 || plateau >= 3 ? 'fail' : 'ok',
    value: !enoughData
      ? 'мало данных'
      : plateau >= 3
        ? `плато: ${countLabel(plateau, ['глава', 'главы', 'глав'])} с одинаковым накалом`
        : `накал размечен у ${scored.length} из ${written}`,
  });

  return {
    criteria,
    written,
    okCount: criteria.filter(c => c.status === 'ok').length,
    failCount: criteria.filter(c => c.status === 'fail').length,
    unknownCount: criteria.filter(c => c.status === 'unknown').length,
  };
}

export type OverallVerdict = 'failing' | 'at-risk' | 'insufficient' | 'on-track';

/** Вердикт: сначала «мало данных», потом «две и более просадки». */
export function overallVerdict(scorecard: BookScorecard): OverallVerdict {
  if (scorecard.written < MIN_CHAPTERS_FOR_VERDICT) return 'insufficient';
  if (scorecard.failCount >= 2) return 'failing';
  if (scorecard.failCount === 1) return 'at-risk';
  return 'on-track';
}

/**
 * Одна строка вердикта под пилюлями scorecard — предложением, а не счётчиком.
 * Просадки называются по критериям: «объём, качество» читается быстрее, чем
 * «просадок: 2».
 */
export function verdictLine(
  verdict: OverallVerdict,
  scorecard: BookScorecard,
  systemicCount: number,
  issueCount: number
): string {
  const writtenLabel = countLabel(scorecard.written, ['глава', 'главы', 'глав']);
  const failed = scorecard.criteria
    .filter(criterion => criterion.status === 'fail')
    .map(criterion => criterion.label.toLowerCase());

  switch (verdict) {
    case 'insufficient':
      return `Написано ${writtenLabel} — судить рано: для вердикта нужно хотя бы ${MIN_CHAPTERS_FOR_VERDICT}.`;
    case 'failing': {
      const systemic =
        systemicCount > 0
          ? `, системных причин — ${countLabel(systemicCount, ['причина', 'причины', 'причин'])}`
          : '';
      return `Написано ${writtenLabel}. Просело ${countLabel(scorecard.failCount, ['критерий', 'критерия', 'критериев'])}: ${failed.join(', ')}${systemic}.`;
    }
    case 'at-risk':
      return `Написано ${writtenLabel}. Одна просадка — ${failed[0] ?? 'критерий'}${
        issueCount > 0
          ? `; в реестре ${countLabel(issueCount, ['причина', 'причины', 'причин'])}`
          : ''
      }.`;
    default:
      return systemicCount > 0
        ? `Написано ${writtenLabel}. Критерии в норме, но есть системные причины: ${countLabel(systemicCount, ['причина', 'причины', 'причин'])}.`
        : `Написано ${writtenLabel}. Критерии в норме — делать пока нечего.`;
  }
}

interface LimitationsInput {
  book: Book;
  /** Главы, чей текст менялся вручную после прогона. */
  manualEdits: number;
  /** Главы с провенансом прогона. */
  provenanceChapters: number;
  /** Почему аудит промпта не собрался (если так вышло). */
  promptAuditFailed?: boolean;
}

/**
 * Строки честности не обрезаются: пятая («аудит промпта недоступен») не менее
 * важна, чем четыре базовых факта — судья-модель, эвристика темпа, охват
 * провенансом и ручные правки после прогона. Прежний `slice(0, 4)` молча
 * выбрасывал её именно тогда, когда аудит не собрался.
 */

/**
 * «Достоверность и ограничения» — 3–5 строк о самих метриках.
 *
 * Пустые состояния сюда не попадают: «запустите Критика» живёт в своей карточке
 * оценки, а здесь только то, что верно при любых данных. Это не ошибки, поэтому
 * в интерфейсе строки без иконок-предупреждений.
 */
export function buildLimitations(input: LimitationsInput): string[] {
  const written = countWrittenChapters(input.book);
  const lines: string[] = [];

  lines.push('Качество оценивает один LLM-судья (Критик): это мнение модели, а не измерение.');
  lines.push(
    'Темп и доля реплик — оценка по тексту (эвристика), рядом всегда стоят сами факты.'
  );
  lines.push(
    input.provenanceChapters > 0
      ? `Условия прогона известны у ${input.provenanceChapters} из ${written || '—'} написанных глав; у остальных текст писался вручную или до появления телеметрии.`
      : 'Условия прогона неизвестны: текст писался вручную или до появления телеметрии.'
  );

  if (input.manualEdits > 0) {
    lines.push(
      `У ${countLabel(input.manualEdits, ['главы', 'глав', 'глав'])} текст правился вручную после прогона — условия прогона применимы к ним частично.`
    );
  }
  if (input.promptAuditFailed) {
    lines.push('Аудит собранного промпта недоступен: сборка промптов вернула ошибку.');
  }

  return lines;
}
