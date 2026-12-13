/**
 * Fork-Join аналитических этапов непрерывного прогона.
 *
 * «Непрерывность», «Бета-отзыв» и «Критика» читают один и тот же текст главы и
 * друг от друга не зависят. Когда автор включил настройку «Параллелить
 * аналитические этапы», они выполняются одновременно, а сводный бриф замечаний
 * собирается **после** всех трёх — иначе в ревизию уехал бы неполный список
 * (раньше в паузу «замечания → ревизия» попадал только последний этап).
 *
 * Компромисс по стримингу осознанный: `appendStreamChunk` — один общий буфер
 * «живого текста», и три параллельных ответа смешались бы в нём. Поэтому в
 * параллельном режиме аналитика идёт **без** стриминга в общий буфер: на экране
 * только спиннеры этапов, токены всё равно попадают в статистику, а результаты
 * приходят в `chapterInsights` разом. Аналитика — JSON и отзыв, а не проза,
 * поэтому живой набор здесь ничего не даёт.
 *
 * **Пауз внутри группы нет.** Этап, который нельзя выполнить headless (внешний
 * канал, недоступная модель, квота), возвращается вызывающему в `needsExternal`:
 * `Promise.all` не умеет ждать автора, поэтому ожидание внутри группы
 * подвешивало прогон — остальные этапы уже завершились, а группа всё висела.
 * Теперь такой этап выходит из группы и встаёт обычной последовательной паузой.
 *
 * Ошибка одного этапа не рвёт прогон: остальные результаты нужны ревизии. Но и
 * молчать о ней нельзя: раньше сбой оставался только в журнале ошибок, и автор
 * видел ревизию «без замечаний», не зная, что критика не было. Теперь сбой
 * приходит событием-предупреждением в журнал прогона (и в счётчик
 * «Предупреждения · N»), а этап попадает в `failed`. Пауз не добавляем: это
 * деградация брифа, а не решение, которого ждёт прогон.
 */

import type { PipelineStage } from '../types/pipeline';
import type { StageOutput, StageRunResult } from '../agents/runner';
import type { AnalysisResult } from '../utils/revisionBrief';
import { reportError } from '../utils/errorReporter';
import { pushRunEvent } from '../stores/useRunStore';
import { beginParallelRequestBatch, endParallelRequestBatch } from '../stores/useApiStatsStore';

interface AnalysisForkDeps {
  chapterNumber: number;
  /** Этапы для одновременного выполнения — их отбирает `analysisStagesInApi`. */
  stages: PipelineStage[];
  /** Отметить этап активным (таймлайн и строка прогресса). */
  setStep: (stage: PipelineStage) => void;
  stopRef: { current: boolean };
  /**
   * Прямой прогон этапа через API — **без** пауз: пауза внутри `Promise.all`
   * подвешивает группу. Книга читается в момент вызова, а не снимком.
   */
  runStageDirect: (stage: PipelineStage) => Promise<StageRunResult<StageOutput>>;
}

interface AnalysisForkOutcome {
  /** Замечания в порядке этапов пайплайна, а не в порядке ответа моделей. */
  results: AnalysisResult[];
  /** Этапы, требующие ручного выполнения: вызывающий ставит их по одному. */
  needsExternal: PipelineStage[];
  /**
   * Этапы, которые упали с ошибкой. Прогон из-за них не встаёт на паузу, но факт
   * сбоя уже записан в журнал прогона — список нужен вызывающему для честного
   * статуса («упал», а не «пропущен»).
   */
  failed: PipelineStage[];
}

/**
 * Выполняет аналитические этапы одновременно и возвращает замечания в порядке
 * этапов пайплайна, а не в порядке ответа моделей: бриф правок должен быть
 * воспроизводимым.
 */
export async function runAnalysisFork(deps: AnalysisForkDeps): Promise<AnalysisForkOutcome> {
  const { chapterNumber, stages, setStep, stopRef, runStageDirect } = deps;
  if (stages.length === 0) return { results: [], needsExternal: [], failed: [] };

  // Все три этапа видны как активные: монитор показывает группу индикаторов.
  for (const stage of stages) setStep(stage);

  const failedIds = new Set<string>();
  // Транспорт не должен принимать соседей по форку за «предыдущий запрос» и
  // обрывать их (см. `parallelRequestDepth` в `useApiStatsStore`).
  beginParallelRequestBatch();
  let settled: PromiseSettledResult<StageRunResult<StageOutput> | null>[];
  try {
    settled = await Promise.allSettled(
      stages.map(async stage => {
        if (stopRef.current) return null;
        try {
          return await runStageDirect(stage);
        } catch (error) {
          reportError(error, 'continuous:analysis-fork', { silent: true });
          failedIds.add(stage.id);
          pushRunEvent({
            kind: 'warning',
            text: `Этап «${stage.label}» упал: замечаний от него нет — ревизия пойдёт без них`,
            chapterNumber,
          });
          return null;
        }
      })
    );
  } finally {
    endParallelRequestBatch();
  }

  const results: AnalysisResult[] = [];
  const needsExternal: PipelineStage[] = [];
  settled.forEach((outcome, index) => {
    if (outcome.status !== 'fulfilled' || !outcome.value) return;
    const value = outcome.value;
    if (value.status === 'needsExternal') {
      needsExternal.push(stages[index]);
      return;
    }
    if (value.result.kind === 'analysis') {
      // Пропущенный этап (выключены проверки непрерывности) — не замечание: его
      // нейтральный JSON не должен попасть ни в «Замечания», ни в паспорт правок.
      if (value.result.skipped) return;
      // Порядок — по этапам пайплайна, а не по скорости ответа моделей.
      results.push({ agentId: stages[index].agentId, text: value.result.text });
    }
  });

  return { results, needsExternal, failed: stages.filter(stage => failedIds.has(stage.id)) };
}
