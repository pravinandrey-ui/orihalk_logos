import { useCallback, useEffect, useRef, useState } from 'react';
import { useBookStore } from '../../stores/useBookStore';
import { isChapterActualized } from '../../hooks/useBibleFreshness';
import { hasWorldStage, isAssistantBook, resolveWorldStage } from '../../utils/pipelineResolve';
import { flushPendingContent } from '../../utils/pendingEdits';
import { getOpenDialogCount } from '../../utils/dialogPresence';
import { registerWorkspaceLeaveGuard } from './workspaceLeaveGuard';
import { useInterfaceMode } from '../../hooks/useInterfaceMode';

/** Вопрос «Вы повлияли на мир?» и ответ на него. */
export interface WorldImpactPrompt {
  open: boolean;
  /** «Глава 3 · Название» — что именно уходит из окна написания. */
  chapterLabel: string;
  /** «Нет»: уходим и в этой сессии по этой главе больше не спрашиваем. */
  onDecline: () => void;
  /** «Да, запуск Хранителя»: остаёмся в зоне и запускаем этап «Мир». */
  onConfirm: () => void;
  /** Закрытие диалога (Escape, клик мимо): остаёмся, спросим в следующий раз. */
  onCancel: () => void;
}

/**
 * Главы, про которые автор уже ответил «нет» в этой сессии.
 *
 * Память модуля, а не `useRef`: рабочая зона размонтируется при уходе на другую
 * вкладку, то есть память компонента обнулялась бы ровно тем действием, которым
 * автор и отвечает на вопрос, — и «больше не спрашивать» не значило бы ничего.
 * Это сессия, а не книга: ключа хранения нет, бэкап не затрагивается.
 */
const mutedChapters = new Set<string>();

interface UseWorldImpactPromptArgs {
  /** Идёт прогон или запрос — вопрос не должен мешать работе. */
  isRunning: boolean;
  /** Запуск этапа «Мир»: канал (API или чат) решает `handleRunStage`. */
  onRunWorld: (stageId: string) => void;
}

/**
 * Вопрос Хранителю мира при уходе из окна написания.
 *
 * Правило: если глава изменена и её вклад в Библию ещё не учтён
 * (`isChapterActualized` = false), а в пайплайне есть этап «Мир», то при смене
 * вкладки приложения автор получает один короткий вопрос — «Вы повлияли на мир?».
 * Переключение главы внутри зоны вопроса не вызывает: окно написания не покинуто.
 *
 * «Да» оставляет автора в зоне и запускает «Мир» через `handleRunStage` — этап
 * сам решает канал: API даёт дифф Хранителя, внешний чат открывает модалку с
 * промптом. «Нет» запоминает **главу** (`chapter.id`) в памяти модуля: вопрос
 * задаётся не чаще одного раза на главу за сессию, нового ключа хранения не
 * появляется. Ключом был `chapterId:contentUpdatedAt`, и это превращало заботу в
 * допрос: каждая дописанная фраза снова считалась «новой версией текста», вопрос
 * возвращался после каждого ухода, а ответ «нет» переставал что-либо значить.
 * Перед проверкой отложенное сохранение редактора применяется
 * (`flushPendingContent`): иначе свежая правка ещё не в книге, и глава казалась
 * бы учтённой.
 *
 * **В контуре «Я пишу сам» вопроса нет вовсе.** Там «Мир» — такой же помощник,
 * как критик и бета: автор решает, когда его звать (этап остаётся в пайплайне и
 * в полосе этапов), а каждая написанная глава не становится вечной задачей.
 * Разрыв не теряется: «Библия отстаёт от текста» видно полосой прогона, а статус
 * главы в дереве показывает отдельную отметку `worldPending`
 * (`chapterTreeStatusUtils.ts`).
 */
export function useWorldImpactPrompt({
  isRunning,
  onRunWorld,
}: UseWorldImpactPromptArgs): { prompt: WorldImpactPrompt } {
  const { showAi } = useInterfaceMode();
  const askedKeyRef = useRef<string | null>(null);
  const resolverRef = useRef<((leave: boolean) => void) | null>(null);

  // Свежие значения для guard'а, зарегистрированного один раз.
  const isRunningRef = useRef(isRunning);
  isRunningRef.current = isRunning;
  const onRunWorldRef = useRef(onRunWorld);
  onRunWorldRef.current = onRunWorld;

  const [chapterLabel, setChapterLabel] = useState<string | null>(null);

  const ask = useCallback((): Promise<boolean> => {
    // Вопрос уже на экране: повторный клик по вкладке не уводит и не подменяет
    // ожидающий ответ — иначе первый `changeTab` остался бы висеть навсегда.
    if (resolverRef.current) return Promise.resolve(false);

    // Дебаунс редактора может держать свежий текст в компоненте, а не в книге:
    // без флаша глава выглядела бы учтённой в Библии, и вопроса бы не было.
    flushPendingContent();

    const state = useBookStore.getState();
    const book = state.currentBook;
    if (!book) return Promise.resolve(true);

    // Без ИИ и в контуре «Я пишу сам» Хранитель мира — помощник, а не
    // обязанность автора: вопроса при уходе нет.
    if (!showAi || isAssistantBook(book)) return Promise.resolve(true);

    const chapter =
      book.chapters.find(item => item.id === state.activeChapterId) ?? book.chapters[0];
    if (!chapter) return Promise.resolve(true);
    if (!(chapter.content || '').trim()) return Promise.resolve(true);
    // Вклад главы в Библию уже учтён — спрашивать не о чем.
    if (isChapterActualized(book, chapter)) return Promise.resolve(true);
    // Нет этапа «Мир» — спросить некого: разрыв закроется общей актуализацией.
    if (!hasWorldStage(book)) return Promise.resolve(true);
    if (isRunningRef.current) return Promise.resolve(true);
    // Открытый диалог: пользователь занят другим, вопрос подождёт. Факт «сейчас
    // поверх зоны модал» живёт в реестре (`utils/dialogPresence.ts`), а не в
    // DOM-запросе: второй источник того же факта разъезжался с первым.
    if (getOpenDialogCount() > 0) return Promise.resolve(true);

    // Ключ — глава, а не версия текста: «нет» говорит «не зови меня по этой
    // главе», и новая дописанная фраза не обязана возвращать вопрос.
    const key = chapter.id;
    if (mutedChapters.has(key)) return Promise.resolve(true);

    askedKeyRef.current = key;
    setChapterLabel(
      `Глава ${chapter.number}${chapter.title ? ` · ${chapter.title}` : ''}`.trim()
    );

    return new Promise<boolean>(resolve => {
      resolverRef.current = resolve;
    });
  }, [showAi]);

  const settle = (leave: boolean) => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setChapterLabel(null);
    resolve?.(leave);
  };

  const onDecline = () => {
    if (askedKeyRef.current) mutedChapters.add(askedKeyRef.current);
    askedKeyRef.current = null;
    settle(true);
  };

  const onConfirm = () => {
    const stage = resolveWorldStage(useBookStore.getState().currentBook);
    askedKeyRef.current = null;
    // Остаёмся в зоне: Хранитель запускается здесь же, текст на виду.
    settle(false);
    if (stage) onRunWorldRef.current(stage.id);
  };

  const onCancel = () => {
    askedKeyRef.current = null;
    settle(false);
  };

  // Guard живёт, пока смонтирована рабочая зона.
  useEffect(() => {
    registerWorkspaceLeaveGuard(ask);
    return () => registerWorkspaceLeaveGuard(null);
  }, [ask]);

  return {
    prompt: {
      open: chapterLabel !== null,
      chapterLabel: chapterLabel ?? '',
      onDecline,
      onConfirm,
      onCancel,
    },
  };
}
