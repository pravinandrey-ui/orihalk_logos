/**
 * Горячая клавиша и шина команд рабочей зоны.
 *
 * Оба входа делают одно: запускают действие, которое уже описано в
 * `WritingWorkspace`. Поэтому здесь нет ни состояния, ни правил — только
 * подписка, диспетчеризация и «свежие» обработчики.
 *
 * Мишени приходят объектом и защёлкиваются в `ref`: эффекты подписываются один
 * раз (пустые зависимости без `eslint-disable`), а вызов всегда идёт в замыкание
 * последнего рендера.
 */
import { useEffect, useRef } from 'react';
import { subscribeAppCommands } from '../../utils/commandBus';
import { useBookStore } from '../../stores/useBookStore';
import type { FinaleStep } from './FinaleDialog';

interface WorkspaceCommandTargets {
  /** Главное действие строки: текущий этап тем же маршрутом, что главная кнопка. */
  runStage: () => void;
  /** Запуск агента из палитры команд. */
  runAgent: (agentId: string) => void;
  /** Финализация: диалог живёт в рабочей зоне, карточка — в правой панели. */
  openFinale: (step: FinaleStep) => void;
  /** Выбор стиля авторов: экземпляр диалога один — здесь. */
  openStyleSelector: () => void;
  /**
   * «Правила стиля»: экземпляр диалога один — здесь. `seedText` приходит с
   * карточки метки/заметки, пункт меню передаёт `undefined`.
   */
  openStyleRules: (seedText?: string) => void;
  /** «Переписать по замечаниям» из секции «Стиль главы». */
  rewriteByStyleNotes: () => void;
  /** Чат-паспорт главы: после внешней прозы и из «Контекста главы». */
  openChapterMetaChat: (chapterId: string) => void;
  /** «Причины»: тот же реестр, что в Аналитике, поверх рабочей зоны. */
  openBookIssues: () => void;
}

export function useWorkspaceCommands(targets: WorkspaceCommandTargets): void {
  const latest = useRef(targets);

  // Защёлка обновляется после каждого рендера, до любых событий пользователя.
  useEffect(() => {
    latest.current = targets;
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.key !== 'Enter') return;
      // Внутри модальных диалогов своя логика (внешний чат, сценарий…) — не мешаем.
      const target = event.target as HTMLElement | null;
      if (target?.closest('[role="dialog"]')) return;
      event.preventDefault();
      latest.current.runStage();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    return subscribeAppCommands(command => {
      const current = latest.current;
      if (command.type === 'run-agent') {
        current.runAgent(command.agentId);
      } else if (command.type === 'switch-chapter') {
        useBookStore.getState().setActiveChapter(command.chapterId);
      } else if (command.type === 'open-finale') {
        current.openFinale(command.step);
      } else if (command.type === 'open-style-selector') {
        current.openStyleSelector();
      } else if (command.type === 'open-style-rules') {
        current.openStyleRules(command.seedText);
      } else if (command.type === 'rewrite-by-style-notes') {
        current.rewriteByStyleNotes();
      } else if (command.type === 'open-chapter-meta-chat') {
        current.openChapterMetaChat(command.chapterId);
      } else if (command.type === 'open-book-issues') {
        current.openBookIssues();
      }
    });
  }, []);
}
