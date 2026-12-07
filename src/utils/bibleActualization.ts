import { Book, Chapter } from '../types/book';
import { useBookStore } from '../stores/useBookStore';
import { useSettingsStore } from '../stores/useSettingsStore';
import { runEntityExtractor } from '../agents/runner';
import { computeBibleFreshness } from '../hooks/useBibleFreshness';
import { resolveWorldChannel } from './pipelineResolve';
import { compactEntities, CompactionSummary } from './bibleCompaction';
import { isModelDebugOn, probeModelLabel, queueProbe } from './modelDebug';

interface BibleActualizationResult {
  /** Сколько глав реально прошло через Хранителя мира (записано в книгу). */
  updated: number;
  /**
   * Сколько диффов отложено в пробы режима отладки: Библия не менялась, маркер
   * свежести не двигался — «свежая» без записи была бы неправдой.
   */
  queued?: number;
  /** Итог авто-сжатия описаний; null — авто-сжатие не запускалось. */
  compaction: CompactionSummary | null;
  /** Причина, по которой Библия не обновлялась: `external` — «Мир» в чате. */
  skipped?: 'external';
}

/**
 * Актуализирует Библию: прогоняет Хранителя мира по главам, которые ещё не
 * учтены (текст новее последнего обновления либо номер главы выше маркера
 * `bibleActualizedThroughChapter`), применяет извлечённые изменения и отмечает
 * Библию как свежую.
 *
 * Читаем и пишем **только** через `useBookStore` — он единственный путь записи
 * книги. Раньше срезовый слой мог быть не собран, `getCurrentBook()` возвращал
 * `null`, цикл обрывался на первой же главе, маркер не рос, и шаг «Мир» не мог
 * закрыться.
 *
 * Если `chapters` не переданы — список устаревших глав вычисляется из книги.
 * Возвращает число обработанных глав; при отсутствии устаревших — 0, но
 * `bibleUpdatedAt` всё равно обновляется (как и в прежнем флоу диалога).
 *
 * При внешнем «Мире» функция ничего не пишет и не зовёт API: Библию обновляет
 * ручной этап в бесплатном чате, иначе пресет «Бесплатный» тратил бы ключ в
 * самом важном месте.
 */
export async function actualizeBible(
  book: Book,
  chapters?: Chapter[]
): Promise<BibleActualizationResult> {
  if (resolveWorldChannel(book) === 'external') {
    return { updated: 0, compaction: null, skipped: 'external' };
  }

  const targets = chapters ?? computeBibleFreshness(book).staleChapters;
  const debugOn = isModelDebugOn('entityExtractor');
  let updated = 0;
  let queued = 0;

  for (const ch of targets) {
    // Читаем книгу заново на каждой главе: `applyEntityDiff` пересобирает документ.
    const current = useBookStore.getState().currentBook;
    if (!current) break;
    const target =
      current.chapters.find(c => c.id === ch.id) ??
      current.chapters.find(c => c.number === ch.number);
    if (!target?.content?.trim()) continue;

    const diff = await runEntityExtractor(current, target.content, target.number);
    if (debugOn) {
      // Проба вместо записи: дифф ждёт решения, маркер свежести не двигается.
      // Дедупликация по главе — повторный прогон не плодит «Мир» на каждую.
      queueProbe({
        agentId: 'entityExtractor',
        agentName: 'Хранитель мира',
        bookId: current.id,
        target: `Глава ${target.number}`,
        targetKey: `entity-diff:${target.id}`,
        model: probeModelLabel('entityExtractor'),
        fields: [],
        diff,
        apply: () => useBookStore.getState().applyEntityDiff(target.id, diff),
      });
      queued++;
      continue;
    }
    // `applyEntityDiff` проставляет провенанс и продвигает маркер книги.
    useBookStore.getState().applyEntityDiff(target.id, diff);
    updated++;
  }

  // Маркер свежести двигает только реальная запись: иначе Библия «свежая»,
  // а диффы лежат в очереди.
  if (queued === 0) useBookStore.getState().touchBibleUpdatedAt();

  const compaction = await maybeAutoCompactBible();
  return { updated, compaction, queued };
}

/**
 * Опциональное авто-сжатие Библии (Путь B): если флаг включён и с момента прошлого
 * сжатия прошло не меньше `bibleCompactionInterval` глав — прогоняем ИИ-сжатие по
 * разросшимся сущностям и отмечаем номер главы в мета-данных книги.
 */
async function maybeAutoCompactBible(): Promise<CompactionSummary | null> {
  const { bibleAutoCompaction, bibleCompactionInterval } = useSettingsStore.getState();
  if (!bibleAutoCompaction || bibleCompactionInterval <= 0) return null;

  const current = useBookStore.getState().currentBook;
  if (!current) return null;

  const through = current.bibleActualizedThroughChapter ?? 0;
  const lastCompacted = current.lastCompactedChapter ?? 0;
  if (through - lastCompacted < bibleCompactionInterval) return null;

  // Тот же стор — и книга, и мутаторы сущностей.
  const summary = await compactEntities(current, useBookStore.getState());
  useBookStore.getState().markBibleCompacted(through);
  return summary;
}
