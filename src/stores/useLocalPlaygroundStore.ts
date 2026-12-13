import { create } from 'zustand';

export interface LocalPlaygroundTurn {
  role: 'user' | 'assistant';
  content: string;
}

interface LocalPlaygroundState {
  turns: LocalPlaygroundTurn[];
  setTurns: (
    updater: LocalPlaygroundTurn[] | ((prev: LocalPlaygroundTurn[]) => LocalPlaygroundTurn[])
  ) => void;
  clear: () => void;
}

/**
 * История тест-чата локальной модели — только на сессию вкладки.
 *
 * Компонент живёт внутри модального окна, а Radix размонтирует содержимое при
 * закрытии. Чтобы диалог не пропадал при закрытии/открытии панели, история
 * вынесена из разметки в этот стор; перезагрузка страницы создаёт новый стор и
 * чистит историю. В localStorage ничего не пишется.
 */
export const useLocalPlaygroundStore = create<LocalPlaygroundState>(set => ({
  turns: [],
  setTurns: updater =>
    set(state => ({
      turns: typeof updater === 'function' ? updater(state.turns) : updater,
    })),
  clear: () => set({ turns: [] }),
}));
