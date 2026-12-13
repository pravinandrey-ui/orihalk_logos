import { useCallback, useEffect, useRef, useState } from 'react';
import type { ContinuousGenerationController } from '../../hooks/useContinuousGeneration';
import type { RunDigest } from '../../hooks/useRunDigest';
import type { RunTab } from './RunMonitorContent';

/**
 * Окно (модалка) прогона: единственное состояние интерфейса монитора.
 *
 * Раньше состояний было два — раскрытый док снизу и отдельный модал, — и один и
 * тот же монитор выглядел по-разному в двух местах. Теперь большое окно одно:
 * оно открывается само на старте прогона и на каждой новой паузе, а полоса
 * `h-12` (`RunDock`) — его свёрнутое состояние.
 *
 * **Закрытие окна не останавливает прогон.** Прогон — это процесс, окно — способ
 * на него смотреть; «Свернуть», `Esc` и крестик делают одно и то же.
 */
export interface RunMonitorUi {
  /** Модалка монитора открыта. */
  open: boolean;
  setOpen: (open: boolean) => void;
  /** Открыть модалку (из полосы, HUD или сводки) — при необходимости на нужной вкладке. */
  expand: (tab?: RunTab) => void;
  tab: RunTab;
  setTab: (tab: RunTab) => void;
}

/**
 * Можно ли открыть окно само.
 *
 * Нельзя, если автор **печатает** в поле с непустым содержимым: модалка украла
 * бы фокус и живой поток ввода. Тогда окно не открывается, а пауза остаётся
 * видимой в полосе (`RunDock` пульсирует подписью и действием) — приглашение
 * вместо перехвата. Пустое поле фокуса не теряет: там нет работы.
 */
function shouldAutoOpen(): boolean {
  if (typeof document === 'undefined') return true;
  const active = document.activeElement as HTMLElement | null;
  if (!active) return true;
  const tag = active.tagName.toLowerCase();
  const typing = tag === 'textarea' || tag === 'input' || active.isContentEditable;
  if (!typing) return true;
  const value =
    active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement
      ? active.value
      : active.textContent || '';
  return value.trim().length === 0;
}

export function useRunMonitor(
  continuous: ContinuousGenerationController,
  /** Сводка «пока вас не было»: её появление — тоже повод открыть окно. */
  digest: RunDigest | null = null,
  /**
   * Разрешено ли окно открывать само. В режиме фокусировки — нет: там работает
   * `ZenRunHud`, а всплывающее окно перекрывает текст на каждой паузе.
   */
  autoOpen = true
): RunMonitorUi {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<RunTab>('run');
  const wasRunningRef = useRef(false);
  const pauseKeyRef = useRef<string | null>(null);
  const hadDigestRef = useRef(false);

  // Старт прогона — ответ на «что происходит»: окно открывается само.
  useEffect(() => {
    if (continuous.isRunning && !wasRunningRef.current) {
      if (autoOpen && shouldAutoOpen()) {
        setOpen(true);
        setTab('run');
      }
    }
    wasRunningRef.current = continuous.isRunning;
  }, [continuous.isRunning, autoOpen]);

  /**
   * Сигнал паузы. Паузы, у которых **есть свой диалог**, сюда не входят: паспорт
   * главы (`pendingChapterMeta`) и внешний этап (`pendingExternalStage`) сами
   * открывают чат-диалог, и вторая модалка того же слоя встала бы поверх первой.
   * Один клик — одна модалка; входы не теряются: пауза остаётся в полосе
   * (`RunDock`), в карточке окна при ручном открытии и в HUD zen-режима.
   * Остальные паузы требуют решения — их окно показывает.
   */
  const pauseSignal = continuous.pendingCritique
    ? `critique:${continuous.pendingCritique.chapterNumber}`
    : continuous.pendingQualityGate
      ? `gate:${continuous.pendingQualityGate.chapterNumber}`
      : continuous.pendingIdeas
        ? `ideas:${continuous.pendingIdeas.sourceChapterNumber}:${continuous.pendingIdeas.targetChapterNumber}`
        : null;

  /**
   * У пауз с собственным диалогом (паспорт, внешний этап, финал) окно прогона
   * закрывается: два Radix-диалога одновременно делают нижний инертным и
   * перехватывают клики. Точка возврата остаётся в полосе.
   */
  useEffect(() => {
    if (continuous.pendingChapterMeta || continuous.pendingExternalStage || continuous.pendingFinale) {
      setOpen(false);
    }
  }, [continuous.pendingChapterMeta, continuous.pendingExternalStage, continuous.pendingFinale]);

  useEffect(() => {
    if (!pauseSignal) {
      pauseKeyRef.current = null;
      return;
    }
    // Повторное открытие той же паузы не нужно: автор уже видел её.
    if (pauseKeyRef.current === pauseSignal) return;
    pauseKeyRef.current = pauseSignal;
    if (!autoOpen || !shouldAutoOpen()) return;
    setOpen(true);
    setTab('run');
  }, [pauseSignal, autoOpen]);

  // Сводка «пока вас не было» появилась — это новость, окно показывает её первой строкой.
  useEffect(() => {
    const present = Boolean(digest);
    if (present && !hadDigestRef.current && autoOpen && shouldAutoOpen()) setOpen(true);
    hadDigestRef.current = present;
  }, [digest, autoOpen]);

  // Прогон закрыли: окна прогона больше нет — оно живёт вместе с прогоном.
  useEffect(() => {
    if (continuous.isRunning || continuous.progress) return;
    setOpen(false);
  }, [continuous.isRunning, continuous.progress]);

  const expand = useCallback((nextTab?: RunTab) => {
    if (nextTab) setTab(nextTab);
    setOpen(true);
  }, []);

  return { open, setOpen, expand, tab, setTab };
}
