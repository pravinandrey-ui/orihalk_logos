import React, { useMemo, useState } from 'react';
import { AlertTriangle, Gauge, LayoutList, Map as MapIcon, Timer } from 'lucide-react';
import { Button } from '../ui/button';
import { Note } from '../ui/note';
import { cn } from '@/lib/utils';
import { RunPaceSpark } from './RunPaceSpark';
import { RunHeatmap } from './RunHeatmap';
import { RunTimeline } from './RunTimeline';
import { useRunStore } from '../../stores/useRunStore';
import { useApiStatsStore } from '../../stores/useApiStatsStore';
import { useRunPace } from '../../hooks/useRunPace';
import { useRunSpentTokens } from '../../hooks/useRunTokenLimit';
import { useRunHeartbeat } from '../../hooks/useRunHeartbeat';
import { etaCaption, estimateRemainingMs, formatEta } from '../../utils/runEta';
import { assessFinaleDistance, formatFinaleDistance } from '../../utils/finaleControl';
import {
  describeTokens,
  formatTokenThreshold,
  resolveWarnTokens,
  tokenLevel,
} from '../../utils/runTokens';
import { getRunPrefs } from '../../utils/uiPrefs';
import { countLabel } from '../../utils/pluralize';
import { isPlotLineClosedStatus } from '../../types/entities';
import { tokenTitle } from '../../utils/tokenFormat';
import type { Book } from '../../types/book';
import type { RunTimelineChapter } from '../../hooks/continuousRunTimeline';
import type { ContinuousProgress } from '../../hooks/useContinuousGeneration';

/**
 * Визуализация прогона: два блока, вынесенные из `RunMonitorContent`.
 *
 * Вынос по смыслу: визуализация («сколько осталось» — кольцо, темп, ETA, линия
 * финала, карта, журнал) отвечает на свой вопрос, а монитор монтирует её одной
 * строкой. Тогда `RunMonitorContent` упирался в бюджет 500 строк; порог сейчас
 * 1500 (`scripts/sizeAllowlist.mjs`), но шов остался верным: это разные вопросы.
 */

/** Открытые сюжетные линии — вторая половина строки финала. */
function openPlotLines(book: Book | null): number {
  if (!book) return 0;
  return book.entities.plotLines.filter(line => !isPlotLineClosedStatus(line.status)).length;
}

/**
 * Шапка прогресса: кольцо глав и этапов, полоса, ETA, темп, линия финала и
 * заметка о тишине провайдера.
 */
export const RunProgressHeader: React.FC<{
  progress: ContinuousProgress | null;
  isRunning: boolean;
  timeline: RunTimelineChapter[];
  book: Book | null;
}> = ({ progress, isRunning, timeline, book }) => {
  const stageTimings = useRunStore(state => state.stageTimings);
  const warningCount = useRunStore(
    state => state.events.filter(event => event.kind === 'warning').length
  );
  const pace = useRunPace(isRunning);
  const heartbeat = useRunHeartbeat(isRunning);

  // Сторож порога: цифра в доке меняет тон на пороге, но прогон не останавливает —
  // решение за автором (тост с «Поднять порог / Остановить» — в `RunDock`).
  // Считаем тем же хуком, что и полоса дока: «расход прогона» — одно число.
  const spentTokens = useRunSpentTokens();
  const warnTokens = resolveWarnTokens(getRunPrefs().warnTokens);
  const budget = tokenLevel(spentTokens, warnTokens);

  const done = timeline.filter(row => row.status === 'done').length;
  const total = progress?.totalChapters ?? 0;
  const stepTotal = progress?.stepTotal ?? 0;
  const stepIndex = progress?.stepIndex ?? 0;

  const eta = useMemo(
    () =>
      estimateRemainingMs({
        durations: stageTimings.map(timing => timing.durationMs),
        remainingChapters: Math.max(0, total - done),
        stepTotal,
        doneSteps: stepIndex,
      }),
    [stageTimings, total, done, stepTotal, stepIndex]
  );
  const etaText = formatEta(eta.ms);
  const caption = etaCaption(eta.sampleCount);

  const finale = book ? assessFinaleDistance(book) : null;
  const openLines = openPlotLines(book);

  return (
    <div className="space-y-2">
      {/* Плоская полоса: кольцо живёт только в полосе дока, чтобы «глава N/M» не
          читалось дважды. Здесь — одна строка «сколько сделано из скольких». */}
      <div className="flex items-center gap-2.5">
        <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-500"
            style={{ width: `${total > 0 ? Math.round((done / total) * 100) : 0}%` }}
          />
        </div>
        <span className="shrink-0 text-2xs font-semibold tabular-nums text-muted-foreground">
          {done} / {total}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground">
        {/* Предупреждения копятся счётчиком, а не тостами: во время прогона тост —
            только пауза и остановка (docs/ERRORS.md, §2.2). */}
        {warningCount > 0 && (
          <span
            data-testid="run-warning-count"
            className="flex items-center gap-1 font-semibold text-warning"
          >
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden />
            Предупреждения · {warningCount}
          </span>
        )}
        {spentTokens > 0 && (
          <span
            data-testid="run-budget"
            data-level={budget}
            className={cn('tabular-nums', budget === 'ok' ? undefined : 'font-semibold text-warning')}
            title={tokenTitle(spentTokens)}
          >
            {describeTokens(spentTokens)} токенов
            {budget === 'ok' ? null : ` · порог ${formatTokenThreshold(warnTokens)}`}
          </span>
        )}
        {isRunning && (
          <RunPaceSpark series={pace.series} perSecond={pace.perSecond} className="min-w-0" />
        )}
        {isRunning && etaText && (
          <span
            data-testid="run-eta"
            className="flex items-center gap-1 tabular-nums"
            title={caption ?? undefined}
          >
            <Timer className="h-3 w-3 shrink-0" aria-hidden />
            {etaText} до конца
            {/* Подпись обязательна: оценка — не обещание (docs/UX_RECOMMENDATIONS). */}
            {caption && <span className="text-muted-foreground/70">· {caption}</span>}
          </span>
        )}
        {finale && (
          <span data-testid="run-finale-line" className="flex items-center gap-1">
            <Gauge className="h-3 w-3 shrink-0" aria-hidden />
            {formatFinaleDistance(finale)}
            {openLines > 0 && (
              <span className="text-muted-foreground/80">
                · {countLabel(openLines, ['открытая линия', 'открытые линии', 'открытых линий'])}
              </span>
            )}
          </span>
        )}
      </div>

      {/* Тишина провайдера — предупреждение, а не ошибка: `aborted` не пишется. */}
      {isRunning && heartbeat.silentSec !== null && (
        <Note tone="attention" title={`Провайдер молчит ${heartbeat.silentSec} с`}>
          <span className="text-2xs leading-snug">
            Символы не приходят {heartbeat.silentSec} с: соединение живо, но ответ не идёт. Это не
            ошибка прогона — можно прервать запрос и повторить этап.
          </span>
          <Button
            variant="outline"
            size="sm"
            className="mt-1.5 h-7 rounded-lg text-2xs"
            onClick={() => useApiStatsStore.getState().abortActiveRequest()}
          >
            Прервать и повторить
          </Button>
        </Note>
      )}
    </div>
  );
};

/**
 * Карта прогона: сегмент «Список / Карта» плюс журнал событий под ним.
 */
export const RunMapSection: React.FC<{
  timeline: RunTimelineChapter[];
  book: Book | null;
  activeChapterNumber: number | null;
}> = ({ timeline, book, activeChapterNumber }) => {
  const [mapView, setMapView] = useState(false);

  // Подписи этапов одинаковы у всех глав прогона: берём самую полную строку.
  const stageLabels = useMemo(() => {
    const widest = timeline.reduce<RunTimelineChapter | null>(
      (best, row) => (!best || row.stages.length > best.stages.length ? row : best),
      null
    );
    return widest?.stages.map(stage => stage.label) ?? [];
  }, [timeline]);

  const segment = (view: 'list' | 'map', label: string, icon: React.ReactNode, testId: string) => (
    <button
      type="button"
      onClick={() => setMapView(view === 'map')}
      aria-pressed={mapView === (view === 'map')}
      data-testid={testId}
      className={cn(
        'flex items-center gap-1 rounded-lg px-2 py-1 text-2xs font-semibold transition-colors',
        mapView === (view === 'map')
          ? 'bg-primary/10 text-primary dark:bg-primary/15'
          : 'text-muted-foreground hover:bg-zinc-100 dark:hover:bg-zinc-800'
      )}
    >
      {icon}
      {label}
    </button>
  );

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-1" role="group" aria-label="Вид таймлайна">
        {segment('list', 'Список', <LayoutList className="h-3 w-3" aria-hidden />, 'run-view-list')}
        {segment('map', 'Карта', <MapIcon className="h-3 w-3" aria-hidden />, 'run-view-map')}
      </div>

      {mapView ? (
        <RunHeatmap timeline={timeline} stageLabels={stageLabels} />
      ) : (
        <RunTimeline
          timeline={timeline}
          book={book}
          activeChapterNumber={activeChapterNumber}
        />
      )}
    </div>
  );
};
