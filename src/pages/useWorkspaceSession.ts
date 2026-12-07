import { useEffect, useRef } from 'react';
import { useBookStore } from '../stores/useBookStore';
import { TABS, type AppTab } from '../components/layout/appHeaderTabsConstants';
import {
  readWorkspaceSession,
  rememberWorkspaceSession,
  restoreTargetBook,
} from '../utils/workspaceSession';

/** Раздел из сессии, если он есть в реестре разделов. Чужое значение — как пустое. */
function asTab(value: string): AppTab | null {
  return TABS.some(tab => tab.id === value) ? (value as AppTab) : null;
}

/**
 * Раздел при монтировании приложения.
 *
 * Сессия жива (F5, перезагрузка вкладки) — тот же раздел, где автор был. Новый
 * запуск или удалённая книга — «Книги»: открывать что-то за автора нельзя.
 */
export function initialTabFromSession(): AppTab {
  const state = useBookStore.getState();
  const target = restoreTargetBook(
    readWorkspaceSession(),
    state.bookList.map(meta => meta.id)
  );
  return asTab(target.tab) ?? 'projects';
}

/**
 * Рабочее место вкладки: восстановление при загрузке и запись при каждом
 * переходе.
 *
 * Логика адреса — в `utils/workspaceSession.ts` (чистая, покрыта тестом); здесь
 * только два эффекта: один раз открыть книгу и главу из сессии, дальше писать
 * `(раздел, книга, глава)` при изменении. Раздел восстанавливает `Index` через
 * `initialTabFromSession` — до первого рендера, иначе рабочий стол мелькал бы
 * «Книгами» на один кадр.
 */
export function useWorkspaceSession(activeTab: AppTab): void {
  const bookId = useBookStore(state => state.currentBook?.id ?? null);
  const chapterId = useBookStore(state => state.activeChapterId);
  // Запись до восстановления перетёрла бы сессию пустыми значениями.
  const restoredRef = useRef(false);

  useEffect(() => {
    if (restoredRef.current) return;
    restoredRef.current = true;

    const store = useBookStore.getState();
    const target = restoreTargetBook(
      readWorkspaceSession(),
      store.bookList.map(meta => meta.id)
    );
    if (!target.bookId) return;

    const openChapter = () => {
      if (!target.chapterId) return;
      const book = useBookStore.getState().currentBook;
      // Главу проверяем по книге: сессия могла пережить удаление главы.
      if (book?.chapters.some(chapter => chapter.id === target.chapterId)) {
        useBookStore.getState().setActiveChapter(target.chapterId);
      }
    };

    // Книга уже открыта (автостарт из мастера) — только ставим главу.
    if (store.currentBook?.id === target.bookId) {
      openChapter();
      return;
    }

    void store.selectBook(target.bookId).then(restored => {
      if (!restored) return;
      // `selectBook` сам ставит первую главу — уточняем, только если в сессии
      // была другая.
      openChapter();
    });
  }, []);

  useEffect(() => {
    if (!restoredRef.current) return;
    rememberWorkspaceSession({ tab: activeTab, bookId, chapterId });
  }, [activeTab, bookId, chapterId]);
}
