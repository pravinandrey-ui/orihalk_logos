/**
 * Телеметрия прогонов: единственная безопасная запись в провенанс главы.
 *
 * Аналитика — слой чтения, но сам провенанс пишется здесь, по факту прогона.
 * Правила:
 *  - каждая запись в `try/catch` + `reportError(…, 'analytics:record-run')`:
 *    телеметрия не должна ломать генерацию;
 *  - `quiet: true` — сбой записи провенанса не повод показывать тост поверх
 *    редактора: это фоновая проблема, в журнале её след остаётся;
 *  - мета всегда собирается хелперами `analyticsProvenance`: маршрут модели и
 *    версия промпта не пересчитываются в хуках.
 *  - «этап отработал» — **один факт**: провенанс (`stageRuns`) и отметка шага
 *    (`stageMarks`) пишутся из одного шва `recordStageCompletion`. Разнести их
 *    по двум местам значило бы получить «прогон записан, а шаг не закрыт».
 */

import { useBookStore } from '../stores/useBookStore';
import { reportError } from './errorReporter';
import { agentRunEntry, buildAgentRunMeta, stageRunEntry } from './analyticsProvenance';
import type { StageRunKind } from './stageStatus';
import type { Book } from '../types/book';
import type { PipelineStage } from '../types/pipeline';
import type { ChapterStageKind, ChapterStageRun, StageRunChannel, StageRunMeta } from '../types/analysis';

function write(
  chapterId: string,
  build: (book: Book) => ChapterStageRun,
  textUpdatedAt?: number
): void {
  try {
    const store = useBookStore.getState();
    const book = store.currentBook;
    if (!book) return;
    store.recordStageRun(
      chapterId,
      build(book),
      textUpdatedAt === undefined ? undefined : { textUpdatedAt }
    );
  } catch (error) {
    reportError(error, 'analytics:record-run', { silent: true, quiet: true });
  }
}

/**
 * Запись прогона этапа пайплайна по уже собранной мете (`StageRunResult.done.meta`).
 * `chapterId` опционален: у вызывающего кода глава может ещё не быть выбрана.
 *
 * Отметку шага здесь **не** ставим: у плана и «Мира» её нет по определению
 * (`isStageDone` читает план и текст из документа). Для анализа и ревизии —
 * `recordStageCompletion`.
 */
export function recordStageRunMeta(
  chapterId: string | undefined,
  stage: PipelineStage,
  meta: StageRunMeta,
  channel: StageRunChannel = 'api',
  textUpdatedAt?: number
): void {
  if (!chapterId) return;
  write(chapterId, book => stageRunEntry(book, stage, meta, channel), textUpdatedAt);
}

/**
 * Отметка шага «этап отработал по этой главе» — общий вход для кода, у которого
 * нет `StageRunResult` (встроенный ревизор собирает мету через
 * `buildAgentRunMeta`).
 *
 * Отметка идемпотентна по времени: повторный прогон обновляет время, а не
 * копит список, поэтому порядок записей между этапами значения не имеет.
 */
export function markStageCompleted(
  chapterId: string | undefined,
  kind: StageRunKind,
  agentId: string
): void {
  if (!chapterId) return;
  try {
    useBookStore.getState().markStageDone(chapterId, kind, agentId);
  } catch (error) {
    reportError(error, 'analytics:mark-stage', { silent: true, quiet: true });
  }
}

/**
 * Этап отработал: провенанс прогона **и** отметка шага анализа/ревизии.
 *
 * Единственный шов для форка (`runStageDirect`), последовательных этапов
 * (`runStageHere`) и ручного применения внешнего ответа. Отметка пишется в
 * книгу (`saveBookToStorage`), поэтому форк из трёх этапов даст три записи — как
 * и ручной запуск: батч-запись потребовала бы второго пути записи книги.
 */
export function recordStageCompletion(
  chapterId: string | undefined,
  stage: PipelineStage,
  meta: StageRunMeta,
  channel: StageRunChannel = 'api',
  textUpdatedAt?: number,
  /**
   * Ревизия пишет текст **после** ответа модели. Отметка «этап выполнен»,
   * поставленная здесь, получит timestamp раньше нового `contentUpdatedAt`, и
   * `isStageDone` сразу сочтёт шаг невыполненным. Поэтому для ревизии отметку
   * ставит вызывающий — после записи текста, — а здесь остаётся провенанс.
   */
  options: { markStage?: boolean } = {}
): void {
  recordStageRunMeta(chapterId, stage, meta, channel, textUpdatedAt);
  const marksStage = options.markStage ?? stage.kind !== 'revision';
  if (marksStage && (stage.kind === 'analysis' || stage.kind === 'revision')) {
    markStageCompleted(chapterId, stage.kind, stage.agentId);
  }
}

/** Запись прогона агента, запущенного напрямую (ручной запуск из строки действий). */
export function recordAgentRun(
  chapterId: string,
  agentId: string,
  kind: ChapterStageKind,
  options: {
    channel?: StageRunChannel;
    truncationSuspected?: boolean;
    /**
     * Версия текста на **старте** прогона. Нужна там, где результат применяется
     * позже ответа модели (предложение «принять / заменить / дописать»): без неё
     * `recordStageRun` взял бы текущую версию, и прогон по старому тексту
     * выглядел бы как прогон по новому. Без опции — прежнее поведение.
     */
    textUpdatedAt?: number;
  } = {}
): void {
  const { channel = 'api', truncationSuspected, textUpdatedAt } = options;
  write(
    chapterId,
    book =>
      agentRunEntry(
        book,
        agentId,
        kind,
        buildAgentRunMeta(book, agentId, { truncationSuspected }),
        channel
      ),
    textUpdatedAt
  );
}
