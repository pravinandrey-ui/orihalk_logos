import { useEffect, useRef, useState } from 'react';
import { ArrowUp } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface ScrollToTopProps {
  /** Куда ведёт кнопка: «К началу списка» / «К началу раздела» (уходит в `title`). */
  label: string;
  /** Порог появления по прокрутке, px. */
  threshold?: number;
  className?: string;
}

/**
 * Кнопка «наверх» — **внутри** своего скролл-контейнера.
 *
 * Почему так, а не плавающей в углу окна: тот же угол занимают плашка активности
 * API, пилюля форматирования и нижние вкладки телефона — кнопка в углу
 * сталкивалась бы с ними и закрывала то, что нужно нажать. Ребёнок скролл-контейнера
 * со `sticky bottom-0` прилипает к его нижней кромке, поэтому кнопка едет вместе
 * с содержимым и не выходит за пределы своего списка или раздела.
 *
 * В рабочей зоне кнопки нет намеренно: там прокрутку обслуживают
 * `ScrollIndicator` и дерево глав, а второй вход в то же действие — лишний.
 *
 * `h-0` и абсолютный ребёнок: кнопка не добавляет высоты в конец содержимого,
 * поэтому появление не дёргает прокрутку.
 */
export function ScrollToTop({ label, threshold = 800, className }: ScrollToTopProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const scrollerRef = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    // Ближайший прокручиваемый предок: списки каталога и разделы — разные места,
    // и знать о них компоненту не нужно.
    let parent = host.parentElement;
    while (parent) {
      const overflowY = getComputedStyle(parent).overflowY;
      if (overflowY === 'auto' || overflowY === 'scroll') break;
      parent = parent.parentElement;
    }
    if (!parent) return;
    const scroller = parent;
    scrollerRef.current = scroller;

    let frame = 0;
    const sync = () => {
      frame = 0;
      setVisible(scroller.scrollTop > threshold);
    };
    // `rAF`-троттлинг: прокрутка длинного списка не должна перерисовывать
    // компонент на каждое событие.
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(sync);
    };

    sync();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [threshold]);

  const scrollUp = () => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    scroller.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
  };

  return (
    <div ref={hostRef} className={cn('sticky bottom-0 z-10 h-0', className)}>
      {visible && (
        <button
          type="button"
          onClick={scrollUp}
          aria-label="Наверх"
          title={label}
          data-testid="scroll-to-top"
          className="pointer-events-auto absolute bottom-3 right-1 flex h-9 w-9 animate-in items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-600 shadow-lg fade-in transition-colors hover:bg-zinc-50 hover:text-zinc-900 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
        >
          <ArrowUp className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
