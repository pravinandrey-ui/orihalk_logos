import { create } from 'zustand';
import type { GenerationChannel } from '../types/book';

interface ManualChannelState {
  /**
   * Канал ручного запуска на всю рабочую зону:
   * `pipeline` — как настроено у книги, `api`/`external` — принудительно.
   */
  channel: GenerationChannel;
  setChannel: (channel: GenerationChannel) => void;
  /** Сброс при смене книги: привычка «работаю через чат» к чужой книге не едет. */
  reset: () => void;
}

/**
 * Сегмент `Пайплайн | API | Чат` — **состояние сессии**, а не настройка книги.
 *
 * Выбор живёт вне `Book` и вне `localStorage`: `generationConfig.channel`
 * отвечает за непрерывный прогон, и писать туда ручной выбор нельзя — он молча
 * перекрыл бы per-stage режимы (ARCHITECTURE §6). Это же и есть причина, по
 * которой ключа хранения у стора нет: ни реестра `storageKeys`, ни бэкапа.
 *
 * Сбрасывается только при смене книги. При листании глав не сбрасывается:
 * «я работаю через чат» — привычка, а не свойство главы.
 */
export const useManualChannelStore = create<ManualChannelState>(set => ({
  channel: 'pipeline',
  setChannel: channel => set({ channel }),
  reset: () => set({ channel: 'pipeline' }),
}));
