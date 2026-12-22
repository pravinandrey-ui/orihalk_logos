import { create } from 'zustand';

/**
 * Транзиентные статусы автосохранения открытых редакторов.
 *
 * В обычном режиме редактор один, но в сравнении двух глав одновременно
 * смонтированы два `ChapterEditor`: статус хранится по `chapterId`, чтобы
 * «Сохранение…» одной главы не перекрашивало индикатор другой.
 */
interface EditorStatusState {
  statuses: Record<string, 'saved' | 'saving'>;
  setSaveStatus: (chapterId: string, status: 'saved' | 'saving') => void;
  /** Новая глава в редакторе: статус начинается с «Сохранено». */
  reset: (chapterId: string) => void;
  statusOf: (chapterId: string | null | undefined) => 'saved' | 'saving';
}

export const useEditorStatusStore = create<EditorStatusState>((set, get) => ({
  statuses: {},
  setSaveStatus: (chapterId, status) =>
    set(state => ({
      statuses: { ...state.statuses, [chapterId]: status },
    })),
  reset: chapterId =>
    set(state => {
      if (!(chapterId in state.statuses)) return state;
      const statuses = { ...state.statuses };
      delete statuses[chapterId];
      return { statuses };
    }),
  statusOf: chapterId => (chapterId ? get().statuses[chapterId] ?? 'saved' : 'saved'),
}));
