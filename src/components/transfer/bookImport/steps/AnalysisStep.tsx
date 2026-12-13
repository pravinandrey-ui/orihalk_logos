/**
 * Шаг «Анализ»: координатор двух колонок — список наборов и панель работы.
 *
 * Набор — единица запроса. Разобранный набор остаётся в списке помеченным:
 * мастер не делает вид, что книга разобрана целиком, если часть пропущена.
 *
 * Первой строкой списка стоит системный **«Паспорт книги»** (`META_WINDOW`):
 * раньше метаданные были скрытым финальным шагом, и после последнего набора
 * автор не понимал, что осталось ещё действие. Теперь строка видна всегда,
 * открывается даже до разбора глав (но тогда только объясняет, чего не хватает),
 * а после последнего набора панель переключается на неё сама.
 *
 * Раскладка: слева список (240px), справа панель — поле промпта и ответа шире
 * списка, потому что работать автору там.
 *
 * **Шаг фиксированной высоты — от `lg`.** Тело модалки на этом шаге — flex-
 * колонка без прокрутки (`BookImportSession` → `lg:flex lg:flex-col
 * lg:overflow-hidden`), а шаг забирает остаток высоты (`lg:flex-1 lg:min-h-0`).
 * Прокручиваются **колонки по отдельности**: список наборов можно листать, поле
 * вставки стоит на месте.
 *
 * На `sm`–`md` двух колонок нет: раньше двухколоночный режим включался уже с
 * `sm`, и на 640–1024px появлялась вторая вертикальная полоса — тело прокручивалось
 * вместе с колонками. Теперь там одна колонка и **одна** общая прокрутка тела:
 * на узком экране меняем представление, а не подкладываем скролл.
 *
 * Здесь нет логики приёма ответа: она в `utils/bookImport/run.ts`, а панель
 * (`analysis/ExternalAnswerPanel`) только рисует состояние. Поэтому «какой набор
 * ждём» считается один раз — внизу, по результатам.
 */
import React from 'react';
import { BUSY } from '@/components/icons/semantics';
import type {
  ImportChannel,
  ImportIssue,
  ImportIssueDecision,
  ImportStatus,
  ImportWindow,
  ImportWindowResult,
} from '../../../../types/bookImport';
import { WindowList } from './analysis/WindowList';
import { ExternalAnswerPanel } from './analysis/ExternalAnswerPanel';
import { META_WINDOW, metaWindowBlockedLabel } from '../../../../utils/bookImport/labels';

interface AnalysisStepProps {
  channel: ImportChannel;
  status: ImportStatus;
  error: string | null;
  note: string | null;
  windows: ImportWindow[];
  results: ImportWindowResult[];
  /** Просматриваемый набор: клик по строке только переключает вид. */
  activeWindow: number;
  answerDraft: string;
  /** Решения по замечаниям разобранного набора (и шага «Результат»). */
  issueDecisions: Record<string, ImportIssueDecision>;
  onFocusWindow: (index: number) => void;
  onAnswerDraft: (value: string) => void;
  /** Приём ответа: всегда относится к набору, который ждём. */
  onAccept: (raw: string) => void;
  onRetry: () => void;
  onSkip: () => void;
  onCancel: () => void;
  /** Решение по замечанию: «в книгу» или «игнорировать». */
  onDecideIssue: (issue: ImportIssue, decision: ImportIssueDecision) => void;
  /** Промпт конкретного набора: тот же сборщик, что ушёл бы в API. */
  promptForWindow: (window: ImportWindow) => string | null;
  /** Промпт метаданных: показывается, когда наборы кончились. */
  metaPrompt: string | null;
  /** Метаданные уже получены: строка паспорта говорит «готово». */
  metaDone: boolean;
}

export const AnalysisStep: React.FC<AnalysisStepProps> = ({
  channel,
  status,
  error,
  note,
  windows,
  results,
  activeWindow,
  answerDraft,
  issueDecisions,
  onFocusWindow,
  onAnswerDraft,
  onAccept,
  onRetry,
  onSkip,
  onCancel,
  onDecideIssue,
  promptForWindow,
  metaPrompt,
  metaDone,
}) => {
  const doneIndexes = new Set(results.map(result => result.index));
  const pending = windows.find(window => !doneIndexes.has(window.index)) ?? null;
  const pendingIndex = pending ? pending.index : null;
  const running = status === 'running';
  /** Наборы глав разобраны: паспорт книги можно принимать. */
  const metaReady = !pending && windows.length > 0;

  const focused = windows.find(window => window.index === activeWindow) ?? null;
  const focusedResult = focused
    ? results.find(result => result.index === focused.index) ?? null
    : null;

  // Паспорт книги открывается и до разбора глав: строка кликабельна всегда, но
  // поле ответа появляется только когда наборы закрыты.
  const showMetaPanel = activeWindow === META_WINDOW || (metaReady && !focused);
  const focusedWindow = showMetaPanel ? null : focused;

  const prompt = showMetaPanel
    ? metaPrompt
      ? { stage: 'meta' as const, text: metaPrompt }
      : null
    : focusedWindow
      ? (() => {
          const text = promptForWindow(focusedWindow);
          return text ? { stage: 'window' as const, text } : null;
        })()
      : null;

  return (
    <div
      data-testid="book-import-analysis"
      className="flex flex-col gap-3 lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]"
    >
      {/* Своя прокрутка у списка (только от `lg`): наборов может быть много, панель
          справа от этого не двигается. `px-1 -mx-1` — зазор под внешний ring
          кнопок строк: у кромки скролл-контейнера он срезался. */}
      <div
        className="min-w-0 overflow-x-hidden px-1 lg:-mx-1 lg:min-h-0 lg:overflow-y-auto lg:scrollbar-soft"
        data-testid="book-import-analysis-list"
      >
        <WindowList
          windows={windows}
          results={results}
          activeWindow={activeWindow}
          pendingIndex={pendingIndex}
          running={running}
          metaReady={metaReady}
          metaDone={metaDone}
          onFocus={onFocusWindow}
        />
        {running && channel === 'api' && (
          <p className="mt-2 flex items-center gap-1.5 text-2xs text-muted-foreground" role="status">
            <BUSY className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            Запросы идут по очереди. Прогон можно отменить — разобранные наборы останутся.
          </p>
        )}
      </div>

      {/* Своя прокрутка у панели (только от `lg`): если она выше шага, листается
          она, а список остаётся на своём месте. */}
      <div
        className="min-w-0 overflow-x-hidden px-1 lg:-mx-1 lg:min-h-0 lg:overflow-y-auto"
        data-testid="book-import-analysis-panel"
      >
        <ExternalAnswerPanel
          channel={channel}
          status={status}
          error={error}
          note={note}
          window={focusedWindow}
          result={focusedResult}
          pendingIndex={pendingIndex}
          prompt={prompt}
          answer={answerDraft}
          metaFocus={showMetaPanel}
          metaReady={metaReady}
          metaDone={metaDone}
          metaBlockedLabel={
            metaReady
              ? null
              : metaWindowBlockedLabel(results.length, Math.max(1, windows.length))
          }
          issueDecisions={issueDecisions}
          onDecideIssue={onDecideIssue}
          onAnswerChange={onAnswerDraft}
          onAccept={onAccept}
          onRetry={onRetry}
          onSkip={onSkip}
          onCancel={onCancel}
          heuristic={channel === 'heuristic'}
        />
      </div>
    </div>
  );
};
