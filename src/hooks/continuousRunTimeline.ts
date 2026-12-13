/**
 * Таймлайн непрерывного прогона: главы × этапы.
 *
 * Прогон идёт последовательно, поэтому «где мы» — это пара (глава, этап). Раньше
 * её знал только чипс прогресса, и после сбоя нельзя было сказать, какие главы
 * уже прошли все этапы. Здесь живёт модель этого знания: чистые переходы над
 * массивом глав, без React и без книги.
 *
 * Статусы читаются так:
 *  - `pending` — ещё не начинали;
 *  - `running` — этап идёт прямо сейчас (в таймлайне он один);
 *  - `done` — этап выполнен;
 *  - `skipped` — этап пропущен по правилу прогона (текст главы уже был, ревизия
 *    не нужна, «Миру» нечего проверять) — это успех, а не ошибка;
 *  - `failed` — этап выполнялся и упал: результат потерян, ревизия пойдёт без
 *    его замечаний. «Готово» здесь было бы ложью, поэтому статус отдельный.
 */
import type { PipelineStage } from '../types/pipeline';

type RunStageStatus = 'pending' | 'running' | 'done' | 'skipped' | 'failed';
type RunChapterStatus = 'pending' | 'running' | 'done';

export interface RunStageCell {
  stageId: string;
  label: string;
  status: RunStageStatus;
}

export interface RunTimelineChapter {
  chapterNumber: number;
  status: RunChapterStatus;
  stages: RunStageCell[];
}

/** Таймлайн на старте: все главы и все этапы ждут. */
export function createRunTimeline(params: {
  startNumber: number;
  chaptersToGenerate: number;
  stages: PipelineStage[];
}): RunTimelineChapter[] {
  const rows: RunTimelineChapter[] = [];
  for (let i = 0; i < params.chaptersToGenerate; i++) {
    rows.push({
      chapterNumber: params.startNumber + i,
      status: 'pending',
      stages: params.stages.map(stage => ({
        stageId: stage.id,
        label: stage.label,
        status: 'pending',
      })),
    });
  }
  return rows;
}

/**
 * Прогон вырос: план финала добавил главы, и они дописываются в этом же прогоне.
 * Строки дописываются в конец таймлайна; уже идущие не трогаются (прогон
 * последовательный, растягивается только хвост).
 */
export function extendRunTimeline(
  timeline: RunTimelineChapter[],
  params: { startNumber: number; chapters: number; stages: PipelineStage[] }
): RunTimelineChapter[] {
  if (params.chapters <= 0) return timeline;
  const known = new Set(timeline.map(row => row.chapterNumber));
  const rows = [...timeline];
  for (let i = 0; i < params.chapters; i++) {
    const chapterNumber = params.startNumber + i;
    if (known.has(chapterNumber)) continue;
    rows.push({
      chapterNumber,
      status: 'pending',
      stages: params.stages.map(stage => ({
        stageId: stage.id,
        label: stage.label,
        status: 'pending',
      })),
    });
  }
  return rows;
}

/** Одна глава меняется — остальные строки остаются теми же объектами. */
function updateChapter(
  timeline: RunTimelineChapter[],
  chapterNumber: number,
  update: (chapter: RunTimelineChapter) => RunTimelineChapter
): RunTimelineChapter[] {
  let changed = false;
  const next = timeline.map(row => {
    if (row.chapterNumber !== chapterNumber) return row;
    const updated = update(row);
    if (updated !== row) changed = true;
    return updated;
  });
  return changed ? next : timeline;
}

function updateStage(
  chapter: RunTimelineChapter,
  stageId: string,
  status: RunStageStatus
): RunTimelineChapter {
  if (!chapter.stages.some(cell => cell.stageId === stageId && cell.status !== status)) return chapter;
  return {
    ...chapter,
    stages: chapter.stages.map(cell =>
      cell.stageId === stageId ? { ...cell, status } : cell
    ),
  };
}

/** Глава пошла в работу. */
export function markChapterRunning(
  timeline: RunTimelineChapter[],
  chapterNumber: number
): RunTimelineChapter[] {
  return updateChapter(timeline, chapterNumber, chapter =>
    chapter.status === 'running' ? chapter : { ...chapter, status: 'running' }
  );
}

/** Этап стал активным: прошлый активный этап главы закрывается как выполненный. */
export function markStageActive(
  timeline: RunTimelineChapter[],
  chapterNumber: number,
  stageId: string
): RunTimelineChapter[] {
  return updateChapter(timeline, chapterNumber, chapter => {
    const stages = chapter.stages.map(cell => {
      if (cell.stageId === stageId) return { ...cell, status: 'running' as RunStageStatus };
      // Прогон последовательный: «идёт» может быть только у одного этапа.
      if (cell.status === 'running') return { ...cell, status: 'done' as RunStageStatus };
      return cell;
    });
    return { ...chapter, status: 'running', stages };
  });
}

/** Этап закрыт: `done` — выполнен, `skipped` — пропущен, `failed` — упал. */
export function markStageFinished(
  timeline: RunTimelineChapter[],
  chapterNumber: number,
  stageId: string,
  status: 'done' | 'skipped' | 'failed'
): RunTimelineChapter[] {
  return updateChapter(timeline, chapterNumber, chapter => updateStage(chapter, stageId, status));
}

/** Глава прошла все этапы. */
export function markChapterDone(
  timeline: RunTimelineChapter[],
  chapterNumber: number
): RunTimelineChapter[] {
  return updateChapter(timeline, chapterNumber, chapter =>
    chapter.status === 'done' ? chapter : { ...chapter, status: 'done' }
  );
}

/**
 * Итог этапа: выполнен или пропущен. Пропуск — правило прогона, а не сбой:
 * проза не переписывает готовый текст, «Миру» и анализу нечего читать в пустой
 * главе, ревизия не трогает главу, написанную до старта.
 *
 * `reportedSkipped` — третий, внешний признак: этап сам сообщил, что **не
 * выполнялся** (выключены обе проверки непрерывности). Он перекрывает правило
 * `kind`: у «Анализа» текст есть, но проверки нет — «Готово» было бы ложью.
 */
export function stageFinishStatus(
  kind: string,
  deps: {
    hasText: boolean;
    hadContentAtStart: boolean;
    reportedSkipped?: boolean;
    /** Этап упал: статус важнее эвристики по наличию текста. */
    reportedFailed?: boolean;
  }
): 'done' | 'skipped' | 'failed' {
  if (deps.reportedFailed) return 'failed';
  if (deps.reportedSkipped) return 'skipped';
  switch (kind) {
    case 'prose':
      return deps.hasText ? 'skipped' : 'done';
    case 'world':
    case 'analysis':
      return deps.hasText ? 'done' : 'skipped';
    case 'revision':
      return !deps.hasText || deps.hadContentAtStart ? 'skipped' : 'done';
    default:
      return 'done';
  }
}
