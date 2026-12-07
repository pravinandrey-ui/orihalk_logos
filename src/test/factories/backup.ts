/**
 * Фикстуры переноса: книга «как её пишет хранилище» и минимальный бэкап агентов.
 *
 * Живут отдельно от теста, потому что нужны и другим наборам проверок переноса
 * (книги, промпты, рабочее пространство). Формат конверта берётся из
 * `workspaceTransfer`, а не переписывается строкой: иначе фикстура проверяла бы
 * сама себя.
 */
import { makeBook, makeChapter } from './book';
import { AGENTS_BACKUP_FORMAT, AGENTS_BACKUP_VERSION } from '../../utils/workspaceTransfer';

/** Минимальная валидная книга — как её пишет хранилище. */
export const BOOK = makeBook({
  id: 'book-1',
  title: 'Тестовая книга',
  genre: 'Фэнтези',
  synopsis: 'Идея книги.',
  chapters: [
    makeChapter({
      id: 'chapter-1',
      number: 1,
      title: 'Глава 1: Пролог',
      plan: 'Вводная сцена.',
      content: 'Текст главы.',
    }),
  ],
  createdAt: 1,
  updatedAt: 1,
});

/** Один свой агент: достаточная полезная нагрузка конверта агентов. */
export const AGENTS = {
  writer: {
    id: 'writer',
    name: 'Писатель',
    role: 'Писатель',
    description: '',
    systemPrompt: 'Ты писатель.',
    temperature: 0.7,
    builtIn: false,
  },
};

/** Конверт агентов целиком — для проверок «наш ли это файл». */
export function agentsEnvelope(): string {
  return JSON.stringify({
    format: AGENTS_BACKUP_FORMAT,
    version: AGENTS_BACKUP_VERSION,
    exportedAt: 1,
    agents: AGENTS,
  });
}
