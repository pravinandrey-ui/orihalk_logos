import React from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { Chapter } from '../../types/book';
import { ChapterIndicator } from './ChapterIndicator';
import { ContinuousRunButton } from './ContinuousRunButton';
import { PipelineStepper } from './PipelineStepper';
import { StageChannelSwitch } from './StageChannelSwitch';
import { ActionBarMenu } from './ActionBarMenu';
import { WORKSPACE_TOP_ROW, WORKSPACE_TOP_ROW_BORDER } from './workspaceChrome';
import { ASSIST_NO_CONTINUOUS_HINT } from './assistHint';
import { assessFinaleDistance, formatFinaleDistance } from '../../utils/finaleControl';
import { isAssistantBook } from '../../utils/pipelineResolve';
import { cn } from '@/lib/utils';
import type { PipelineView } from './workspaceTypes';

/** Тонкий разделитель смысловых зон строки. */
const Divider: React.FC = () => (
  <span
    aria-hidden
    className="mx-0.5 hidden h-4 w-px shrink-0 bg-zinc-200 md:block dark:bg-zinc-800"
  />
);

export interface ActionBarProps {
  /** Статусы, чипсы, режимы, текущий этап и канал — всё из одного `usePipelineView`. */
  pipeline: PipelineView;
  /** Активная глава: номер и статус сохранения в левой зоне. */
  activeChapter: Chapter | undefined;
  /** Этап требует текста главы, а его нет — главная кнопка гаснет с пояснением. */
  canRunCurrentStage: boolean;
  /** Запуск текущего этапа: единственный вход запуска в рабочей зоне. */
  onRunCurrentStage: () => void;
  /** Диалог «Непрерывная генерация» (канал предвыбран из переключателя). */
  onOpenGenSettings: () => void;
  onOpenStyleSelector?: () => void;
  /** «Генерация»: сценарий книги (режим глав выбирается внутри диалога). */
  onOpenBookScenario: () => void;
  /** Граф сюжета — экспертный пункт меню «…» (диалог живёт в рабочей зоне). */
  onOpenNarrativeGraph: () => void;
  /** Иллюстрации главы — пункт меню «…» (диалог живёт в рабочей зоне). */
  onOpenIllustrations: () => void;
  /** Запуск своего агента вручную. */
  onRunCustomAgent: (agentId: string) => void;
  /** Открыть диалог «Финализация книги» (выбор режима и план завершения). */
  onOpenFinale: () => void;
  /** Открыть панель аудита финала. */
  onOpenFinaleAudit: () => void;
  hasKey: boolean;
  isBusy: boolean;
  hasContent: boolean;
  hasPlan: boolean;
  /**
   * Телефон + идёт прогон: строка остаётся `h-12`, но канал и чипсы этапов
   * уезжают в «…», а средняя зона остаётся **пустой**. Прогресс прогона в это
   * время живёт в одном месте — в полосе снизу (`RunDock`): её подпись видна на
   * телефоне целиком, и вторая копия строки «Прогон · глава 2/5 · Текст» в этой
   * строке была тем же фактом в двух местах одного кадра.
   * Решение принимает плотность устройства (`useUiDensity().isCompact`), а не
   * порог ширины.
   */
  compactDuringRun?: boolean;
}

/**
 * Верхняя строка рабочей зоны — ровно 48px. Все контролы строки одной высоты
 * (`h-7`, 28px): чипсы, сегмент канала, иконочные кнопки и «…» — ни один кластер
 * не выглядит крупнее пайплайна:
 *
 * ```
 * Глава 3 · ✓ Сохранено │ [⏩] [Пайплайн|API|Чат] [План✓] [Текст] [✎ Мир●] [▾] │ […]
 *                                                          ↑ текущий этап = кнопка запуска
 * ```
 *
 *  - слева — `ChapterIndicator` (номер главы и статус автосохранения);
 *  - затем — непрерывная генерация и канал ручного запуска;
 *  - гибкий распор, и у «…» — чипсы пайплайна: **текущий чипс и есть главная
 *    кнопка**, остальные только навигация. Отдельного CTA в строке нет: второе
 *    действие запуска означало бы второй способ потратить токены;
 *  - крайний справа — меню «…» со всем вторичным.
 *
 * Переключатель режима интерфейса из строки уехал: он живёт в меню профиля
 * (блок «Проект») и в «Настройках → Интерфейс → Оформление».
 *
 * Ширина строки — **ширина окна**: её поднимает над тремя колонками
 * `WorkspaceTopRow` (портал в слот страницы). Поэтому открытый раздел справа не
 * отбирает у строки 288px и канал с чипсами не уезжает влево. Zen-режим слота не
 * имеет и рисует строку на месте.
 *
 * Состояние прогона и занятость сюда не входят: их рисует `WorkspaceRunStrip`
 * под строкой, чтобы шапка не прыгала по высоте.
 */
export const ActionBar: React.FC<ActionBarProps> = ({
  pipeline,
  activeChapter,
  canRunCurrentStage,
  onRunCurrentStage,
  onOpenGenSettings,
  onOpenStyleSelector,
  onOpenBookScenario,
  onOpenNarrativeGraph,
  onOpenIllustrations,
  onRunCustomAgent,
  onOpenFinale,
  onOpenFinaleAudit,
  hasKey,
  isBusy,
  hasContent,
  hasPlan,
  compactDuringRun = false,
}) => {
  const currentBook = useBookStore(state => state.currentBook);
  // Остаток до финала — контекст «Непрерывной генерации» (title и тултип).
  const finaleHint = currentBook
    ? formatFinaleDistance(assessFinaleDistance(currentBook))
    : null;
  // Контур «Я пишу сам»: текст пишет автор, поэтому непрерывного прогона нет.
  // Бейдж объясняет, почему в строке нет кнопки «написать главу».
  const assistantOnly = isAssistantBook(currentBook);
  return (
    <div
      data-testid="action-bar"
      className={cn(
        // Одна строка без переноса: зоны не наезжают друг на друга, середина
        // сжимается, лишнее обрезается. На телефоне отступы уже — 48px остаются
        // теми же, но чипсам нужна каждая пара пикселей.
        'flex min-w-0 shrink-0 items-center gap-2 overflow-hidden px-3 sm:px-4 phone:gap-1.5 phone:px-2',
        WORKSPACE_TOP_ROW,
        WORKSPACE_TOP_ROW_BORDER
      )}
    >
      {/* ── Левая зона: номер главы и статус сохранения ─────────────────── */}
      <div className="flex min-w-0 shrink-0 items-center gap-2">
        <ChapterIndicator chapter={activeChapter} />
        {assistantOnly && (
          <span
            data-testid="assist-mode-badge"
            title="Помощники советуют и проверяют, текст главы пишет автор"
            className="hidden shrink-0 rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-2xs font-semibold text-primary sm:inline-flex dark:border-primary/30 dark:bg-primary/15"
          >
            Я пишу сам
          </span>
        )}
      </div>

      <Divider />

      {/* ── Запуск: непрерывная генерация и канал ───────────────────────────
          Сегмент `Пайплайн | API | Чат` виден на всех ширинах, включая телефон:
          это одно решение на сессию, и прятать его в лист «…» значило бы
          возвращать расхождение «что выбрал» и «что произойдёт». Непрерывная
          генерация на телефоне остаётся пунктом меню. */}
      <div className="flex shrink-0 items-center gap-1.5 phone:gap-1">
        <ContinuousRunButton
          onClick={onOpenGenSettings}
          finaleHint={finaleHint}
          disabledReason={assistantOnly ? ASSIST_NO_CONTINUOUS_HINT : null}
        />
      </div>

      {/* Гибкий распор: чипсы прижимаются к «…», а не растягиваются по строке.
          При нехватке места ряд обрезается (на телефоне — прокручивается). */}
      <div className="flex min-w-0 flex-1 items-center justify-end overflow-hidden phone:overflow-x-auto phone:scrollbar-none">
        {compactDuringRun ? (
          // Телефон + прогон: середина пустая. Прогресс — только в полосе снизу
          // (`RunDock`), иначе одна и та же строка читается дважды.
          null
        ) : (
          <PipelineStepper
            status={pipeline.status}
            steps={pipeline.steps}
            stageModes={pipeline.modes}
            serviceStages={pipeline.serviceStages}
            currentIndex={pipeline.currentIndex}
            allDone={pipeline.allDone}
            doneCount={pipeline.doneCount}
            totalCount={pipeline.totalCount}
            onSelectStage={pipeline.selectStage}
            onRunCurrentStage={onRunCurrentStage}
            canRun={canRunCurrentStage}
            isBusy={isBusy}
            hasContent={hasContent}
            currentStage={pipeline.currentStage}
          />
        )}
      </div>

      {/* ── Правая группа: канал ручного запуска + меню «…». ───────────────
          Разделитель (`border-l`) отделяет решения о запуске от навигации по
          этапам: главное действие — текущий чипс этапа в `PipelineStepper`,
          а канал — тот же запуск словами, поэтому стоит рядом с меню. */}
      {!compactDuringRun && (
        <div className="flex shrink-0 items-center border-l border-zinc-200 pl-2 dark:border-zinc-800">
          <StageChannelSwitch
            value={pipeline.sessionChannel}
            onChange={pipeline.setChannel}
            apiDisabled={!hasKey}
            disabled={isBusy}
          />
        </div>
      )}

      {/* ── Вторичное меню «…» ────────────────────────────────────────────── */}
      <div className="flex shrink-0 items-center">
        <ActionBarMenu
          chapterId={activeChapter?.id ?? null}
          hasPlan={hasPlan}
          hasContent={hasContent}
          isBusy={isBusy}
          // Этапы книги с id агентов: пункт подменю делает нужный этап текущим.
          stages={pipeline.steps}
          onSelectStage={pipeline.selectStage}
          onOpenBookScenario={onOpenBookScenario}
          onOpenNarrativeGraph={onOpenNarrativeGraph}
          onOpenIllustrations={onOpenIllustrations}
          onRunCustomAgent={onRunCustomAgent}
          onOpenFinale={onOpenFinale}
          onOpenFinaleAudit={onOpenFinaleAudit}
          onOpenGenSettings={onOpenGenSettings}
          onOpenStyleSelector={onOpenStyleSelector}
          assistantOnly={assistantOnly}
        />
      </div>
    </div>
  );
};
