/**
 * Применение сида брифа к книге — чистая функция.
 *
 * Вынесено из стора по шву: здесь нет ни хранилища, ни `set`, только «книга +
 * сид → новая книга». Поэтому функцию можно проверить в unit-тесте и переиспользовать
 * (например, при импорте структуры), а стор остаётся тонкой обёрткой над записью.
 *
 * Правила:
 *  - написанные главы (с текстом) сохраняются, болванки заменяются главами сида;
 *  - сущности сливаются по имени, повторный вызов идемпотентен;
 *  - провенанс применения (`briefSeedAppliedAt`) ставится здесь же.
 */
import type { Book, Chapter } from '../types/book';
import type { BriefSeed } from './briefSeed';
import type { Character, Location, PlotLine } from '../types/entities';
import { generateId } from './ids';
import { normalizeChapterTitle } from './chapterTitle';

/** Главы книги: написанное сохраняется, болванки заменяются сидом. */
function mergeChapters(book: Book, seed: BriefSeed): Chapter[] {
  if (seed.chapters.length === 0) return book.chapters;
  const kept = book.chapters.filter(chapter => (chapter.content || '').trim().length > 0);
  const seeded: Chapter[] = seed.chapters.map((item, index) => ({
    id: generateId(),
    number: index + 1,
    title: normalizeChapterTitle(item.title, `Глава ${index + 1}`),
    plan: item.plan?.trim() || '',
    content: '',
    entitiesChanged: [],
    contentHistory: [],
    wordCount: 0,
  }));
  return [...kept, ...seeded].map((chapter, index) => ({ ...chapter, number: index + 1 }));
}

/** Сущность по имени: добавляет только новые имена, порядок и данные сохраняет. */
function appendNew<T extends { id: string; name: string; description: string }>(
  existing: T[],
  additions: Array<{ name: string; description: string }>,
  make: (item: { id: string; name: string; description: string }) => T
): T[] {
  const names = new Set(existing.map(item => item.name.trim().toLowerCase()));
  const result = [...existing];
  for (const item of additions) {
    const name = item.name.trim();
    const key = name.toLowerCase();
    if (!name || names.has(key)) continue;
    names.add(key);
    result.push(make({ id: generateId(), name, description: item.description?.trim() || '' }));
  }
  return result;
}

interface ApplyBriefSeedOptions {
  /**
   * Заменять ли главы главами сида. `false` — структурой глав управляет кто-то
   * другой: мастер применяет сид только ради сущностей и сюжетных линий перед
   * тем, как положить названия «Архитектора книги».
   */
  chapters?: boolean;
}

/** Книга с применённым сидом брифа. */
export function applyBriefSeedToBook(
  book: Book,
  seed: BriefSeed,
  options: ApplyBriefSeedOptions = {}
): Book {
  const now = Date.now();
  const withChapters = options.chapters !== false;
  return {
    ...book,
    chapters: withChapters ? mergeChapters(book, seed) : book.chapters,
    entities: {
      ...book.entities,
      characters: appendNew<Character>(book.entities.characters, seed.characters, item => ({
        ...item,
        status: 'active',
      })),
      locations: appendNew<Location>(book.entities.locations, seed.locations, item => ({
        ...item,
        status: 'active',
      })),
      plotLines: appendNew<PlotLine>(book.entities.plotLines, seed.plotLines, item => ({
        ...item,
        status: 'planned',
      })),
    },
    // Провенанс применения: панель брифа больше не предлагает «сформировать
    // структуру», а показывает статус и вторичную «Пересобрать».
    briefSeedAppliedAt: now,
    updatedAt: now,
  };
}
