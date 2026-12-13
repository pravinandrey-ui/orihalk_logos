import { create } from 'zustand';

/**
 * Транзиентный статус автосохранения активной главы.
 *
 * Живёт вне книги и вне хранилища: это состояние сессии, а не данные
 * произведения. Появилось потому, что индикатор сохранения переехал из шапки
 * редактора в строку действий (`ChapterIndicator`), а писать статус по-прежнему
 * может только редактор — единственное место, которое знает про debounce.
 *
 * Персиста нет намеренно: после перезагрузки нечего показывать, кроме «Сохранено».
 */
interface EditorStatusState {
  /** Глава, к которой относится статус: чужая глава не подсвечивает индикатор. */
  chapterId: string | null;
  saveStatus: 'saved' | 'saving';
  setSaveStatus: (chapterId: string, status: 'saved' | 'saving') => void;
  /** Новая глава в редакторе: статус начинается с «Сохранено». */
  reset: (chapterId: string) => void;
}

export const useEditorStatusStore = create<EditorStatusState>(set => ({
  chapterId: null,
  saveStatus: 'saved',
  setSaveStatus: (chapterId, status) => set({ chapterId, saveStatus: status }),
  reset: chapterId => set({ chapterId, saveStatus: 'saved' }),
}));
