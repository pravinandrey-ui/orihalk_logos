import { useEffect, useRef } from 'react';
import type { ContinuousGenerationController } from '../../hooks/useContinuousGeneration';

/**
 * Реакции рабочей зоны на паузы прогона: внешний этап, паспорт главы, финал.
 *
 * Здесь одно правило на все три паузы: **открываем один раз на сигнал**, а не на
 * каждом рендере, и никогда не сбрасываем сам маркер ожидания. Пауза снимается
 * решением автора (`resume…` / «Стоп»), а не закрытием окна — иначе диалог
 * возвращался бы в цикле.
 *
 * Обработчики берутся из `ref`: они новые на каждом рендере, но переоткрытие
 * паузы не должно зависеть от идентичности функции.
 */
export function useRunPauseReactions(params: {
  continuous: ContinuousGenerationController;
  /** Отдать внешний этап в ручной контур (диалог вставки ответа). */
  onWatchExternalStage: (stageId: string) => void;
  /** Открыть чат-паспорт главы: тот же диалог, что и по команде из тоста. */
  onOpenMetaChat: (chapterId: string) => void;
  /** Пауза снята — чат-паспорт закрывается сам (решение уже принято). */
  onCloseMetaChat: () => void;
  /** Открыть «Финализацию книги» на режиме — прогон ждёт план финала. */
  onPlanFinale: () => void;
}): void {
  const handlersRef = useRef(params);
  handlersRef.current = params;

  const { pendingExternalStage, pendingChapterMeta, pendingFinale } = params.continuous;

  const openedExternalStageRef = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingExternalStage) {
      openedExternalStageRef.current = null;
      return;
    }
    const key = `${pendingExternalStage.stageId}:${pendingExternalStage.chapterNumber}`;
    if (openedExternalStageRef.current === key) return;
    openedExternalStageRef.current = key;
    handlersRef.current.onWatchExternalStage(pendingExternalStage.stageId);
  }, [pendingExternalStage]);

  // Пауза паспорта видима сама: как только прогон встал, чат-паспорт открыт.
  // Снятие паузы (решение принято) закрывает его — «висящего» диалога не бывает.
  const metaPauseOpenRef = useRef(false);
  useEffect(() => {
    if (pendingChapterMeta) {
      metaPauseOpenRef.current = true;
      handlersRef.current.onOpenMetaChat(pendingChapterMeta.chapterId);
      return;
    }
    if (!metaPauseOpenRef.current) return;
    metaPauseOpenRef.current = false;
    handlersRef.current.onCloseMetaChat();
  }, [pendingChapterMeta]);

  const openedFinaleRef = useRef(false);
  useEffect(() => {
    if (!pendingFinale) {
      openedFinaleRef.current = false;
      return;
    }
    if (openedFinaleRef.current) return;
    openedFinaleRef.current = true;
    handlersRef.current.onPlanFinale();
  }, [pendingFinale]);
}
