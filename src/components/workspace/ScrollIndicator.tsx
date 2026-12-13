import React, { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

interface ScrollIndicatorProps {
  /**
   * Хост прокрутки (`contentEditable`-поле или `textarea`). `null` — редактор
   * ещё не смонтирован: индикатор просто ничего не рисует.
   */
  scrollRef: HTMLElement | null;
  /** Классы положения: индикатор стоит **вне** рамки поля, в отступе панели. */
  className?: string;
}

/** Минимальная высота ползунка: короткий бегунок невозможно «поймать» глазом. */
const MIN_THUMB = 24;
/** Через сколько гаснет индикатор после последней прокрутки, мс. */
const IDLE_HIDE_MS = 900;

/**
 * Тонкий индикатор прокрутки поля главы.
 *
 * Родная полоса у поля скрыта (`scrollbar-none`): две рамки — своя у текста и
 * полоса браузера — читались как форма, а не как страница. Индикатор живёт в
 * отступе панели (снаружи рамки), не участвует в потоке (`absolute`) и не
 * перехватывает события (`pointer-events-none`), поэтому строки не сдвигаются
 * при его появлении, а прокрутка остаётся по тексту, колесу и клавиатуре.
 *
 * Высота ползунка — пропорция видимой части (`clientHeight² / scrollHeight`) с
 * минимумом `MIN_THUMB`. Появляется при наведении, фокусе и прокрутке.
 */
export const ScrollIndicator: React.FC<ScrollIndicatorProps> = ({ scrollRef, className }) => {
  const [thumb, setThumb] = useState<{ top: number; height: number } | null>(null);
  const [visible, setVisible] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!scrollRef) return;

    let frame = 0;
    const measure = () => {
      frame = 0;
      const { clientHeight, scrollHeight, scrollTop } = scrollRef;
      const overflow = scrollHeight - clientHeight;
      if (overflow < MIN_THUMB / 2 || clientHeight <= 0) {
        setThumb(null);
        return;
      }
      const height = Math.max(MIN_THUMB, (clientHeight * clientHeight) / scrollHeight);
      const travel = clientHeight - height;
      const top = travel <= 0 ? 0 : (scrollTop / overflow) * travel;
      setThumb({ top, height });
    };

    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(measure);
    };

    const clearTimer = () => {
      if (hideTimer.current !== null) clearTimeout(hideTimer.current);
      hideTimer.current = null;
    };

    const reveal = () => {
      clearTimer();
      setVisible(true);
    };

    const fadeLater = (delay: number) => {
      clearTimer();
      hideTimer.current = setTimeout(() => setVisible(false), delay);
    };

    const onScroll = () => {
      schedule();
      reveal();
      fadeLater(IDLE_HIDE_MS);
    };
    const onPointerEnter = () => reveal();
    const onPointerLeave = () => fadeLater(MIN_THUMB * 10);
    const onFocusIn = () => reveal();
    const onFocusOut = () => fadeLater(MIN_THUMB * 10);

    measure();
    scrollRef.addEventListener('scroll', onScroll, { passive: true });
    scrollRef.addEventListener('pointerenter', onPointerEnter);
    scrollRef.addEventListener('pointerleave', onPointerLeave);
    scrollRef.addEventListener('focusin', onFocusIn);
    scrollRef.addEventListener('focusout', onFocusOut);
    // `input` нужен `textarea`: её содержимое растёт без изменения DOM-дерева,
    // поэтому ни `ResizeObserver`, ни `MutationObserver` не срабатывают.
    scrollRef.addEventListener('input', schedule);

    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null;
    observer?.observe(scrollRef);

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      clearTimer();
      observer?.disconnect();
      scrollRef.removeEventListener('scroll', onScroll);
      scrollRef.removeEventListener('pointerenter', onPointerEnter);
      scrollRef.removeEventListener('pointerleave', onPointerLeave);
      scrollRef.removeEventListener('focusin', onFocusIn);
      scrollRef.removeEventListener('focusout', onFocusOut);
      scrollRef.removeEventListener('input', schedule);
    };
  }, [scrollRef]);

  if (!thumb) return null;

  return (
    <div
      aria-hidden
      data-testid="editor-scroll-indicator"
      data-visible={visible ? 'true' : 'false'}
      className={cn(
        'pointer-events-none absolute transition-opacity duration-200',
        visible ? 'opacity-100' : 'opacity-0',
        className
      )}
    >
      <div
        className="absolute inset-x-0 rounded-full bg-zinc-400/50 dark:bg-zinc-500/50"
        style={{ top: thumb.top, height: thumb.height }}
      />
    </div>
  );
};
