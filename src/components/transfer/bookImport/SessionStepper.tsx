/**
 * Ряд шагов мастера импорта + явный сброс.
 *
 * Вынесен из `BookImportSession` по шву: шаги — это навигация (только назад,
 * вперёд через действие шага), а «Начать заново» — единственный путь сброса,
 * который действительно обрывает прогон. Логики записи здесь нет.
 *
 * Ряд прокручивается по горизонтали без полосы, но **с видимым краем**: на
 * телефоне шаги не сжимаются до нечитаемого, а затухание у кромки показывает,
 * что справа/слева есть ещё шаги. Полоса под рядом читалась как дефект, край —
 * как подсказка (`scroll-edge` в `globals.css`).
 *
 * Список шагов — в `bookImportSteps.ts`: компонентный файл экспортирует только
 * компоненты, иначе `react-refresh` теряет границу горячей замены.
 */
import React from 'react';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { Button } from '@/components/ui/button';
import type { BookImportStep } from '../../../types/bookImport';
import { BOOK_IMPORT_STEPS } from './bookImportSteps';

/**
 * Какие края прокрутки ещё можно показать. Полоса спрятана намеренно, поэтому
 * видимый индикатор — затухание — включается только когда за краем реально
 * лежит содержимое. Подписка на scroll и resize держит его в синхроне с жестом и
 * сменой шагов мастера.
 */
function useScrollEdges() {
  const ref = React.useRef<HTMLDivElement>(null);
  const [edges, setEdges] = React.useState({ start: false, end: false });

  React.useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => {
      const max = element.scrollWidth - element.clientWidth;
      const next = {
        start: element.scrollLeft > 2,
        end: max > 2 && element.scrollLeft < max - 2,
      };
      setEdges(previous =>
        previous.start === next.start && previous.end === next.end ? previous : next
      );
    };
    update();
    element.addEventListener('scroll', update, { passive: true });
    const observer = new ResizeObserver(update);
    observer.observe(element);
    // Шаги меняются без изменения размера самого контейнера.
    const mutations = new MutationObserver(update);
    mutations.observe(element, { childList: true, subtree: true, characterData: true });
    return () => {
      element.removeEventListener('scroll', update);
      observer.disconnect();
      mutations.disconnect();
    };
  }, []);

  return { ref, edges };
}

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
}) => {
  const { ref, edges } = useScrollEdges();

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-0 flex-1" data-testid="book-import-steps-scroll">
        {/* Прокрутка живёт здесь, а не внутри `SegmentedControl`: только так
            можно измерить скрытый край и показать затухание. `w-max` не даёт
            подписям сжиматься на узком экране. */}
        <div
          ref={ref}
          data-testid="book-import-steps-scroller"
          className="overflow-x-auto overscroll-x-contain scrollbar-none"
        >
          <SegmentedControl
            value={step}
            onChange={next => {
              const index = BOOK_IMPORT_STEPS.findIndex(item => item.id === next);
              // Вперёд — только через действия шага; назад — свободно, но не на прогоне.
              if (index >= 0 && index < stepIndex && !running) onStep(next);
            }}
            ariaLabel="Шаги импорта книги"
            size="sm"
            className="w-max"
            options={BOOK_IMPORT_STEPS.map(item => ({
              id: item.id,
              label: item.label,
              disabled: BOOK_IMPORT_STEPS.findIndex(entry => entry.id === item.id) > stepIndex,
            }))}
          />
        </div>
        {edges.start && (
          <span aria-hidden data-testid="book-import-steps-edge-start" className="scroll-edge scroll-edge-start" />
        )}
        {edges.end && (
          <span aria-hidden data-testid="book-import-steps-edge-end" className="scroll-edge scroll-edge-end" />
        )}
      </div>
      {/* Мастер сворачивают, а не обрывают: разбор может идти фоном. Значит,
          сброс должен быть явным входом — иначе начать заново неоткуда. */}
      {showRestart && (
        <Button
          variant="ghost"
          size="sm"
          data-testid="book-import-restart"
          onClick={onRestart}
          className="ml-auto shrink-0 rounded-xl text-xs text-muted-foreground"
        >
          Начать заново
        </Button>
      )}
    </div>
  );
};
