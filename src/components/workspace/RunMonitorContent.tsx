import React, { useState } from 'react';
import { emitAppCommand } from '../../utils/commandBus';
import { Note } from '../ui/note';
import { SegmentedControl } from '../ui/segmented-control';
import { RunProgressHeader, RunMapSection } from './RunVisuals';
import { RunPauseCards } from './RunPauseCards';
import { RunBibleStrip } from './RunBibleStrip';
import { RunDirectiveChip } from './RunDirectiveChip';
import { RunServiceChips } from './RunServiceChips';
import { RunEventLog } from './RunEventLog';
import { filterRunEvents, type RunEventFilter } from './runEventFilters';
import { RunRevisionDiff } from './RunRevisionDiff';
import { RUN_CALL_LIMIT, useRunStore } from '../../stores/useRunStore';
import { RUN_EVENT_LIMIT } from '../../utils/runEvents';
import { formatCount } from '../../utils/pluralize';
import { RunStageProgress } from './RunStageProgress';
import { RunNotesPanel } from './RunNotesPanel';
import { describeFinaleDrift, finalePlanDrift } from '../../utils/finaleProgress';
import { RunTextPane } from './RunTextPane';
import { RunCallsTab } from './RunCallsTab';
import type { MetaAgentId } from '../../types/agent';
import type { Book } from '../../types/book';
import type { ContinuousGenerationController } from '../../hooks/useContinuousGeneration';

/**
 * Вкладки монитора. «Журнал» — первый после прогона: события больше не подвал
 * карты, а полноценная вкладка с фильтрами и действиями. «Вызовы» — проекция
 * журнала API: все запросы прогона, включая служебных агентов.
 */
export type RunTab = 'run' | 'journal' | 'calls' | 'text' | 'notes';

/**
 * Тело окна прогона — единственное наполнение монитора.
 *
 * Отвечает на четыре вопроса: «где прогон» (плоская полоса прогресса и метрики),
 * «что уже прошло» (карта/таймлайн), «что от меня нужно» (закреплённая карточка
 * паузы над вкладками — видна на любой из них) и «что случилось» (вкладка
 * «Журнал»). Рамкой тела служит окно (`ContinuousRunMonitor`): кнопок «свернуть»
 * и «закрыть прогон» здесь нет — они живут в шапке и подвале окна, а не в теле.
 */
export const RunMonitorContent: React.FC<{
  continuous: ContinuousGenerationController;
  book: Book | null;
  hasKey: boolean;
  tab: RunTab;
  onTabChange: (tab: RunTab) => void;
  /** «Спланировать финал» открывает существующий `FinaleDialog`. */
  onOpenFinale: () => void;
  /** «Открыть чат этапа» открывает существующий диалог внешнего этапа. */
  onOpenExternal: () => void;
  /** «Открыть в редакторе» — переход к главе прогона. */
  onOpenChapterInEditor: (chapterNumber: number) => void;
}> = ({
  continuous,
  book,
  hasKey,
  tab,
  onTabChange,
  onOpenFinale,
  onOpenExternal,
  onOpenChapterInEditor,
}) => {
  const { isRunning, progress } = continuous;
  const pendingChapterMeta = continuous.pendingChapterMeta;

  // Последние правки ревизии: счётчики и диапазоны подсветки (сессия, не книга).
  const lastPatches = useRunStore(state => state.lastPatches);
  const events = useRunStore(state => state.events);
  const calls = useRunStore(state => state.calls);
  const runEntities = useRunStore(state => state.runEntities);
  // Ошибка прогона — не только строка в журнале: автор должен увидеть её сразу.
  const runError = useRunStore(state => state.error);
  // Фильтр журнала — состояние вкладки, а не прогона.
  const [journalFilter, setJournalFilter] = useState<RunEventFilter>('all');

  const timeline = progress?.timeline ?? [];
  const chapterNumber = progress?.chapterNumber ?? null;
  // Дрейф «план завершения ↔ факт» читается из книги, а не из событий прогона:
  // событий было бы четыре копии (API, чат, непрерывная генерация, Библия).
  const finaleDrift = describeFinaleDrift(finalePlanDrift(book));
  const insightsCount = continuous.chapterInsights?.results.length ?? 0;
  const revised = continuous.chapterInsights
    ? Boolean(
        book?.chapters.find(row => row.number === continuous.chapterInsights?.chapterNumber)?.run
          ?.revision
      )
    : false;

  // «Открыть в чате» у события служебного агента ведёт в «Детали → Агенты»:
  // там канал агента и его чат — второй вход в тот же факт.
  const handleOpenChat = (agentId: string) => {
    emitAppCommand({ type: 'open-agent-tab', tab: 'agents', agentId });
  };

  const waitingAgentId: MetaAgentId | null = pendingChapterMeta ? 'chapterMeta' : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      {/* Метрики прогона: полоса глав, ETA, темп, бюджет, предупреждения. Счётчик
          «глава N/M · этап» остался в полосе дока — здесь его больше нет. */}
      <RunProgressHeader progress={progress} isRunning={isRunning} timeline={timeline} book={book} />

      {runError && (
        <Note tone="problem" title="Прогон остановлен ошибкой" testId="run-error">
          {runError}
        </Note>
      )}

      {/* Пауза закреплена над вкладками: открыв «Текст главы», автор всё равно
          видит, что прогон встал и ждёт его решения. */}
      <RunPauseCards
        continuous={continuous}
        book={book}
        hasKey={hasKey}
        onOpenFinale={onOpenFinale}
        onOpenExternal={onOpenExternal}
        onOpenTextTab={() => onTabChange('text')}
        onOpenNotesTab={() => onTabChange('notes')}
      />

      {/* План завершения разошёлся с текстом: глава вышла без назначенной
          развязки. Строка живёт в мониторе, потому что это факт книги, а не
          событие прогона, — и видна на любой вкладке до следующей главы. */}
      {finaleDrift && (
        <Note tone="attention" testId="run-finale-drift">
          {finaleDrift}
        </Note>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {/* Указание на прогон — над вкладками: видно, о чём просили, на любой из них. */}
        <RunDirectiveChip />
        <SegmentedControl<RunTab>
          value={tab}
          onChange={onTabChange}
          ariaLabel="Разделы монитора прогона"
          size="sm"
          semantics="tabs"
          scroll
          options={[
            { id: 'run', label: 'Прогон', testId: 'run-tab-run' },
            {
              id: 'journal',
              label: 'Журнал',
              // Кап журнала — не «ровно 200 событий»: `200+` честнее числа.
              count: events.length > 0 ? formatCount(events.length, RUN_EVENT_LIMIT) : undefined,
              countTestId: 'run-tab-journal-count',
              testId: 'run-tab-journal',
            },
            {
              id: 'calls',
              label: 'Вызовы',
              count: calls.length > 0 ? formatCount(calls.length, RUN_CALL_LIMIT) : undefined,
              countTestId: 'run-tab-calls-count',
              testId: 'run-tab-calls',
            },
            {
              id: 'text',
              label: chapterNumber ? `Текст главы ${chapterNumber}` : 'Текст главы',
              testId: 'run-tab-text',
            },
            {
              id: 'notes',
              label: 'Замечания',
              count: insightsCount > 0 ? insightsCount : undefined,
              countTestId: 'run-tab-notes-count',
              testId: 'run-tab-notes',
            },
          ]}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pr-1 scrollbar-soft">
        {tab === 'journal' && (
          <div className="space-y-2">
            <SegmentedControl<RunEventFilter>
              value={journalFilter}
              onChange={setJournalFilter}
              ariaLabel="Фильтр журнала прогона"
              size="xxs"
              className="w-fit"
              options={[
                { id: 'all', label: 'Все' },
                { id: 'warnings', label: 'Предупреждения' },
                { id: 'actions', label: 'Действия' },
              ]}
            />
            <RunEventLog
              events={filterRunEvents(events, journalFilter)}
              fill
              onOpenChat={event => event.agentId && handleOpenChat(event.agentId)}
            />
          </div>
        )}

        {tab === 'calls' && <RunCallsTab />}

        {tab === 'text' && (
          <div className="space-y-2">
            {/* Факт ревизии: «правок: 7 · применено 6 · не найдено 1» вместо
                вопроса «оценить?». */}
            <RunRevisionDiff diff={lastPatches} />
            <RunTextPane
              book={book}
              chapterNumber={chapterNumber}
              onOpenInEditor={onOpenChapterInEditor}
            />
          </div>
        )}

        {tab === 'notes' && (
          <RunNotesPanel insights={continuous.chapterInsights} revised={revised} />
        )}

        {tab === 'run' && (
          <div className="space-y-3">
            {/* Что прогон уже сделал с Библией: сводка вместо догадок. */}
            <RunBibleStrip runEntities={runEntities} />

            {/* Кто из служебных агентов уже сработал в этом прогоне. */}
            <RunServiceChips waitingAgentId={waitingAgentId} />

            {/* Полоса этапов текущей главы: видно, перешли ли мы на следующий этап. */}
            {isRunning && progress && (
              <RunStageProgress
                chapter={timeline.find(row => row.chapterNumber === progress.chapterNumber) ?? null}
                stepIndex={progress.stepIndex}
                stepTotal={progress.stepTotal}
              />
            )}

            <RunMapSection
              timeline={timeline}
              book={book}
              activeChapterNumber={isRunning ? (progress?.chapterNumber ?? null) : null}
            />

            {isRunning && !hasKey && progress?.channel === 'api' && (
              <Note tone="attention">
                Для выбранного провайдера не задан ключ. Этапы пойдут во внешний чат.
              </Note>
            )}
          </div>
        )}
      </div>

    </div>
  );
};
