import { create } from 'zustand';
import type { DebugProbe } from '../types/debugProbe';
import { reportError } from '../utils/errorReporter';
import { errorMessage } from '../utils/jsonValue';
import { redactText } from '../utils/redact';
import { showError } from '../utils/toast';

/**
 * Очередь проб режима отладки — **сессия, а не книга**.
 *
 * Проба — это незавершённое решение автора («применить или нет»), а не факт о
 * мире: в книгу и бэкап она не едет, ключа хранения у стора нет вовсе (поэтому
 * после перезагрузки очередь пуста — так и написано в карточке настроек).
 *
 * Дедупликация по `bookId + agentId + targetKey`: сжатие двенадцати сущностей
 * даёт двенадцать проб, а повторный прогон Хранителя мира по той же главе не
 * плодит вторую «Мир»-пробу — новая заменяет старую.
 */
interface DebugProbesState {
  probes: DebugProbe[];
  /** Поставить в очередь (дедуплицируя по книге, агенту и цели). */
  push: (probe: Omit<DebugProbe, 'id' | 'at'> & { at?: number }) => void;
  /** Применить одну пробу; ошибка не ломает очередь и уходит в `reportError`. */
  apply: (id: string) => Promise<void>;
  /** Отклонить пробу: книга остаётся как есть. */
  dismiss: (id: string) => void;
  dismissAll: () => void;
  /** Применить всё, что стоит в очереди (кнопка «Применить все»). */
  applyAll: () => Promise<void>;
  /** Пробы книги: при переключении книги чужая очередь не показывается. */
  clearForBook: (bookId: string) => void;
}

let sequence = 0;

function probeKey(probe: DebugProbe): string {
  return `${probe.bookId}::${probe.agentId}::${probe.targetKey}`;
}

export const useDebugProbesStore = create<DebugProbesState>((set, get) => ({
  probes: [],

  push: probe => {
    sequence += 1;
    const next: DebugProbe = {
      ...probe,
      id: `probe-${Date.now().toString(36)}-${sequence}`,
      at: probe.at ?? Date.now(),
    };
    set(state => {
      const key = probeKey(next);
      // Новая проба заменяет прежнюю по той же цели: очередь отвечает на вопрос
      // «что ждёт решения сейчас», а не ведёт историю вызовов.
      const rest = state.probes.filter(item => probeKey(item) !== key);
      return { probes: [next, ...rest] };
    });
  },

  apply: async id => {
    const probe = get().probes.find(item => item.id === id);
    if (!probe) return;
    try {
      await probe.apply();
      set(state => ({ probes: state.probes.filter(item => item.id !== id) }));
    } catch (error) {
      // Проба остаётся в очереди: решение автора не потеряно, а причина отказа
      // видна тостом и в журнале ошибок.
      reportError(error, `modelDebug.apply.${probe.agentId}`);
      // Причина приходит из ответа провайдера: в тексте может быть ключ из
      // заголовка или адрес с параметром. В тост уходит только очищенный текст.
      showError(`Проба не применилась: ${redactText(errorMessage(error, 'неизвестная ошибка'))}`);
    }
  },

  dismiss: id => set(state => ({ probes: state.probes.filter(item => item.id !== id) })),

  dismissAll: () => set({ probes: [] }),

  applyAll: async () => {
    // Снимок очереди: `apply` убирает пробы по одной, обход живого массива
    // пропускал бы каждую вторую.
    for (const probe of [...get().probes]) {
      await get().apply(probe.id);
    }
  },

  clearForBook: bookId =>
    set(state => ({ probes: state.probes.filter(probe => probe.bookId !== bookId) })),
}));
