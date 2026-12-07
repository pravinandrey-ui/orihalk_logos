/**
 * Темп письма: символы в секунду за последние две минуты.
 *
 * Зачем. «Полка на нуле» — это важный сигнал: модель молчит, а не думает.
 * Поэтому спарклайн честно показывает ноль, а не сглаживает его.
 *
 * Данные — из счётчика потока (`useApiStatsStore.activeRequest.responseChars`),
 * то есть из уже существующего механизма. Своих таймеров на токен нет: выборка
 * раз в 5 секунд, окно — 24 выборки (2 минуты).
 */
import { useEffect, useRef, useState } from 'react';
import { useApiStatsStore } from '../stores/useApiStatsStore';

/** Шаг выборки: 5 секунд — 24 точки на две минуты. */
const PACE_SAMPLE_MS = 5_000;
/** Сколько выборок помним. */
const PACE_WINDOW = 24;

interface RunPace {
  /** Текущий темп, символов в секунду. */
  perSecond: number;
  /** История темпа, свежая точка справа. */
  series: number[];
  /** Данных ещё нет: спарклайн рисует полку на нуле. */
  empty: boolean;
}

export function useRunPace(active: boolean): RunPace {
  const [series, setSeries] = useState<number[]>([]);
  const charsRef = useRef(0);
  const atRef = useRef(0);

  useEffect(() => {
    if (!active) {
      charsRef.current = 0;
      atRef.current = 0;
      setSeries([]);
      return;
    }

    const sample = () => {
      const now = Date.now();
      const chars = useApiStatsStore.getState().activeRequest?.responseChars ?? 0;
      if (atRef.current === 0) {
        atRef.current = now;
        charsRef.current = chars;
        return;
      }
      const elapsed = Math.max(1, now - atRef.current);
      // Новый вызов начинает счёт символов заново: прирост считаем от нуля.
      const delta = chars >= charsRef.current ? chars - charsRef.current : chars;
      const rate = Math.round((delta / (elapsed / 1000)) * 10) / 10;
      charsRef.current = chars;
      atRef.current = now;
      setSeries(prev => {
        const next = [...prev, rate];
        return next.length > PACE_WINDOW ? next.slice(next.length - PACE_WINDOW) : next;
      });
    };

    const timer = window.setInterval(sample, PACE_SAMPLE_MS);
    return () => window.clearInterval(timer);
  }, [active]);

  const perSecond = series.length > 0 ? series[series.length - 1] : 0;
  return { perSecond, series, empty: series.length === 0 };
}
