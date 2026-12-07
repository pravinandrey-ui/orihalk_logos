/**
 * Ряд шагов мастера импорта + явный сброс.
 *
 * Вынесен из `BookImportSession` по шву: шаги — это навигация (только назад,
 * вперёд через действие шага), а «Начать заново» — единственный путь сброса,
 * который действительно обрывает прогон. Логики записи здесь нет.
 *
 * Ряд прокручивается по горизонтали, но **без видимой полосы** (см.
 * `SegmentedControl.scroll`): на телефоне шаги не сжимаются до нечитаемого, а
 * полоса под ними не читается как «здесь что-то обрезано».
 *
 * Список шагов — в `bookImportSteps.ts`: компонентный файл экспортирует только
 * компоненты, иначе `react-refresh` теряет границу горячей замены.
 */
import React from 'react';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Button } from '@/components/ui/button';
import type { BookImportStep } from '../../../types/bookImport';
import { BOOK_IMPORT_STEPS } from './bookImportSteps';

interface SessionStepperProps {
  step: BookImportStep;
  /** Индекс текущего шага: вперёд не пускаем, назад — свободно. */
  stepIndex: number;
  running: boolean;
  /** Есть разбор, который можно сбросить (шаги «Анализ» и «Результат»). */
  showRestart: boolean;
  onStep: (step: BookImportStep) => void;
  onRestart: () => void;
}

export const SessionStepper: React.FC<SessionStepperProps> = ({
  step,
  stepIndex,
  running,
  showRestart,
  onStep,
  onRestart,
}) => (
  <div className="flex flex-wrap items-center gap-2">
    <SegmentedControl
      value={step}
      onChange={next => {
        const index = BOOK_IMPORT_STEPS.findIndex(item => item.id === next);
        // Вперёд — только через действия шага; назад — свободно, но не на прогоне.
        if (index >= 0 && index < stepIndex && !running) onStep(next);
      }}
      ariaLabel="Шаги импорта книги"
      size="sm"
      scroll
      className="min-w-0"
      options={BOOK_IMPORT_STEPS.map(item => ({
        id: item.id,
        label: item.label,
        disabled: BOOK_IMPORT_STEPS.findIndex(entry => entry.id === item.id) > stepIndex,
      }))}
    />
    {/* Мастер сворачивают, а не обрывают: разбор может идти фоном. Значит,
        сброс должен быть явным входом — иначе начать заново неоткуда. */}
    {showRestart && (
      <Button
        variant="ghost"
        size="sm"
        data-testid="book-import-restart"
        onClick={onRestart}
        className="ml-auto shrink-0 rounded-xl text-2xs text-muted-foreground"
      >
        Начать заново
      </Button>
    )}
  </div>
);
