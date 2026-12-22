import { asRecord } from './jsonValue';
import { getJSON, setJSON } from './localStore';
import { STORAGE_KEYS } from './storageKeys';

/**
 * Место работы в текущей вкладке: раздел, книга, глава.
 *
 * Два разных «продолжить» — два разных ответа:
 *  - **F5 / перезагрузка вкладки** — сессия жива, возвращаем автора туда, где он
 *    был: та же вкладка раздела, та же книга, та же глава;
 *  - **новый запуск приложения** (закрыли браузер, перезагрузили ПК) —
 *    sessionStorage пуст, приложение начинается со списка книг: книга не
 *    открывается сама и глава не выбирается.
 *
 * Поэтому ключ живёт в `sessionStorage` (см. `STORAGE_KEYS.workspaceSession` +
 * `NEVER_BACKUP`) и содержит **только адрес**, а не данные книги.
 *
 * Модуль чистый: ни React, ни сторов. Страница (`pages/useWorkspaceSession.ts`)
 * читает, пишет и восстанавливает.
 */
interface WorkspaceSession {
  /** Раздел приложения; сверяется с реестром разделов на странице. */
  tab: string;
  bookId: string | null;
  chapterId: string | null;
  /** Активный раздел левой панели: «Главы», «Замысел», «План» и т. д. */
  sidebarView?: string;
  /** Открыт ли режим сравнения двух глав. */
  compareOpen?: boolean;
  /** Вторая глава пары (первая — общий `chapterId`). */
  compareChapterId?: string | null;
  /** Книга, к которой относится пара глав. */
  compareBookId?: string | null;
}

/**
 * Раздел для нового запуска. «Книги» — потому что без выбора книги рабочая зона
 * показала бы пустоту, а автооткрытие последней книги — это уже не новый запуск.
 */
export const DEFAULT_WORKSPACE_TAB = 'projects';

/** Запомнить место работы. Ошибка записи не критична: сессия — удобство. */
export function rememberWorkspaceSession(session: WorkspaceSession): void {
  setJSON(STORAGE_KEYS.workspaceSession, session, 'session');
}

/** Прочитать сессию вкладки: чужая/битая запись считается отсутствующей. */
export function readWorkspaceSession(): WorkspaceSession | null {
  const record = asRecord(getJSON<unknown>(STORAGE_KEYS.workspaceSession, 'session'));
  if (!record) return null;
  const tab = typeof record.tab === 'string' ? record.tab : '';
  if (!tab) return null;
  const compareOpen =
    typeof record.compareOpen === 'boolean' ? { compareOpen: record.compareOpen } : {};
  const compareChapterId =
    typeof record.compareChapterId === 'string' || record.compareChapterId === null
      ? { compareChapterId: record.compareChapterId }
      : {};
  const compareBookId =
    typeof record.compareBookId === 'string' || record.compareBookId === null
      ? { compareBookId: record.compareBookId }
      : {};
  return {
    tab,
    bookId: typeof record.bookId === 'string' ? record.bookId : null,
    chapterId: typeof record.chapterId === 'string' ? record.chapterId : null,
    ...(typeof record.sidebarView === 'string' ? { sidebarView: record.sidebarView } : {}),
    ...compareOpen,
    ...compareChapterId,
    ...compareBookId,
  };
}

/** Дописать поля в уже существующую сессию, не теряя адрес вкладки. */
export function patchWorkspaceSession(patch: Partial<WorkspaceSession>): void {
  const current = readWorkspaceSession();
  if (!current) return;
  rememberWorkspaceSession({ ...current, ...patch });
}

/**
 * Что открывать при восстановлении. Книга, удалённая в прошлой сессии, — не
 * ошибка: автор попадает в «Книги» с обычным списком.
 */
export function restoreTargetBook(
  session: WorkspaceSession | null,
  knownBookIds: readonly string[]
): WorkspaceSession {
  if (!session) {
    return { tab: DEFAULT_WORKSPACE_TAB, bookId: null, chapterId: null };
  }
  // Книги нет в списке — открывать нечего, и главу тоже.
  if (session.bookId && !knownBookIds.includes(session.bookId)) {
    return { tab: DEFAULT_WORKSPACE_TAB, bookId: null, chapterId: null };
  }
  return { ...session, chapterId: session.bookId ? session.chapterId : null };
}
