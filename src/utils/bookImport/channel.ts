/**
 * Канал анализа импортированной книги.
 *
 * Отдельно от `libraryImport`: там каналов два (API и внешний чат), здесь третий —
 * оффлайн-эвристика, он работает без ключа и без сети и потому всегда доступен.
 * Решение принимается в одном месте: мастер не должен сам решать, «есть ли ключ»,
 * иначе кнопка «Запустить» и фактический канал разойдутся.
 */
import type { ImportChannel } from '../../types/bookImport';
import type { GenerationChannel } from '../../types/book';

/**
 * Что реально запустится.
 *
 * Сессия рабочей зоны сильнее сохранённой привычки: «работаю через чат» должно
 * перебивать прошлый выбор, иначе сегмент в зоне выглядит обманом. Сама привычка
 * при этом не стирается — при сессии «Пайплайн» она снова в силе.
 *
 * Дальше сохранённый выбор уважается, но «API без ключа» бессмысленен — он честно
 * сводится к внешнему чату (как в Библиотеке). Без сохранённого выбора: API при
 * наличии ключа, иначе — эвристика, а не внешний чат: импорт книги полезен и без
 * единой вставки, а внешний чат остаётся осознанным выбором.
 */
export function resolveBookImportChannel(
  saved: ImportChannel | null | undefined,
  hasKey: boolean,
  session: GenerationChannel = 'pipeline'
): ImportChannel {
  if (session === 'external') return 'external';
  if (session === 'api') return hasKey ? 'api' : 'external';
  if (saved === 'heuristic' || saved === 'external') return saved;
  if (saved === 'api') return hasKey ? 'api' : 'external';
  return hasKey ? 'api' : 'heuristic';
}

/** Подпись канала для кнопок и сводки. */
export const BOOK_IMPORT_CHANNEL_LABELS: Record<ImportChannel, string> = {
  api: 'API',
  external: 'Внешний чат',
  heuristic: 'Без ИИ',
};

/** Пояснение под сегментом канала: чем канал отличается по последствиям. */
export const BOOK_IMPORT_CHANNEL_HINTS: Record<ImportChannel, string> = {
  api: 'Текст книги уйдёт выбранному провайдеру модели. Запросы идут по очереди, прогон можно отменить.',
  external:
    'Промпт копируется в ваш чат, ответ вставляется обратно. Книга не покидает приложение само по себе.',
  heuristic:
    'Без модели: название, жанр и синопсис выводятся из самого текста. Библия не собирается — сущности добавьте вручную или запустите ИИ.',
};
