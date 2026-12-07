import { useCallback, useEffect, useRef, useState } from 'react';
import { useRunStore } from '../stores/useRunStore';
import { summarizeEvents } from '../utils/runEvents';

/**
 * Сводка «пока вас не было».
 *
 * Автор ушёл пить чай, вернулся — и хочет знать, что произошло, без прокрутки
 * журнала. Пока вкладка была скрыта, считаем **дельту**: сколько глав дописано,
 * сколько пауз, предупреждений и токенов. Считаются только события после ухода
 * фокуса, а не весь прогон: иначе сводка повторяет то, что автор уже видел.
 *
 * Единица расхода одна — токены (денег в приложении нет). Меньше минуты
 * отсутствия и меньше тысячи токенов — не сводка: это шум.
 */
const DIGEST_MIN_AWAY_MS = 60_000;

/** Порог показа по расходу: без токенов и событий отчитываться не о чем. */
const DIGEST_MIN_TOKENS = 1_000;

export interface RunDigest {
  /** Сколько автор отсутствовал. */
  awayMs: number;
  /** Сколько глав дописано за это время. */
  chapters: number;
  pauses: number;
  warnings: number;
  /** Токены, потраченные за время отсутствия. */
  tokens: number;
}

interface RunDigestState {
  digest: RunDigest | null;
  dismiss: () => void;
}

/** Число глав с завершённым таймлайном — источник дельты. */
function doneChapters(): number {
  return useRunStore.getState().timeline.filter(row => row.status === 'done').length;
}

/**
 * Токены прогона «сейчас»: сумма по логу вызовов сессии — та же мера расхода
 * прогона, что у сторожа лимита (`hooks/useRunTokenLimit`).
 */
function spentTokens(): number {
  return useRunStore.getState().calls.reduce((sum, call) => sum + (call.totalTokens || 0), 0);
}

interface Snapshot {
  at: number;
  done: number;
  tokens: number;
}

export function useRunDigest(active: boolean): RunDigestState {
  const [digest, setDigest] = useState<RunDigest | null>(null);
  const awayRef = useRef<Snapshot | null>(null);

  const dismiss = useCallback(() => setDigest(null), []);

  useEffect(() => {
    if (!active) {
      awayRef.current = null;
      setDigest(null);
      return;
    }

    const leave = () => {
      if (awayRef.current) return;
      awayRef.current = { at: Date.now(), done: doneChapters(), tokens: spentTokens() };
    };

    const comeBack = () => {
      const away = awayRef.current;
      awayRef.current = null;
      if (!away) return;
      const awayMs = Date.now() - away.at;
      if (awayMs < DIGEST_MIN_AWAY_MS) return;

      const { events } = useRunStore.getState();
      const summary = summarizeEvents(events.filter(event => event.at >= away.at));
      const tokens = Math.max(0, spentTokens() - away.tokens);
      const chapters = Math.max(0, doneChapters() - away.done);
      if (
        chapters === 0 &&
        summary.pauses === 0 &&
        summary.warnings === 0 &&
        tokens < DIGEST_MIN_TOKENS
      ) {
        return;
      }
      setDigest({ awayMs, chapters, pauses: summary.pauses, warnings: summary.warnings, tokens });
    };

    const onVisibility = () => {
      if (document.hidden) leave();
      else comeBack();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', leave);
    window.addEventListener('focus', comeBack);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', leave);
      window.removeEventListener('focus', comeBack);
      awayRef.current = null;
    };
  }, [active]);

  return { digest, dismiss };
}
