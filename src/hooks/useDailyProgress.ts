import { useEffect } from 'react';
import { useBookStore } from '../stores/useBookStore';

/**
 * Сброс дневной точки отсчёта при открытии книги и на границе суток. Проверка
 * лёгкая (раз в минуту и при возврате на вкладку) и пишет книгу только когда
 * день действительно сменился — на каждое нажатие клавиши записи нет.
 */
export function useDailyProgress(): void {
  const bookId = useBookStore(state => state.currentBook?.id ?? null);

  useEffect(() => {
    const check = () => {
      const book = useBookStore.getState().currentBook;
      if (!book) return;
      useBookStore.getState().ensureDailyProgress(Date.now());
    };
    check();
    const timer = window.setInterval(check, 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [bookId]);
}
