/**
 * Сборка книги из импортированного черновика.
 *
 * Здесь живёт вся «тяжёлая» часть записи: главы, слияние Библии и провенанс. Экшен
 * стора (`applyImportedBook`) остаётся тонким — снимок, запись в хранилище, `set` —
 * потому что бюджет `stores/useBookStore.ts` ограничен.
 *
 * Главное правило: **импорт не приносит вторую модель канона**. Сущности приходят
 * диффами той же формы, что у Хранителя мира, и сливаются тем же `mergeEntities`.
 * Поэтому провенанс (`lastUpdatedByChapter`) и журнал изменений главы получаются
 * такие же, как при обычном прогоне этапа.
 */
import type { Book, Chapter, EntityChangeLog } from '../../types/book';
import type { EntitiesState } from '../../types/entities';
import type { ImportedBookPayload, ImportEntityDiff } from '../../types/bookImport';
import { generateId } from '../ids';
import { countWords } from '../words';
import { mergeEntities } from '../entityDiffMerge';
import { buildCharacterHistoryEntries } from '../characterHistory';
import type { CharacterHistoryEntry } from '../../types/characterHistory';
import { normalizeChapterTitle } from '../chapterTitle';
import { bookForm, normalizeBookKind } from '../../data/workTypes';
import { BOOK_SCHEMA_VERSION } from '../../data/bookSchema';
import { styleNotesFromIssues } from './issuesToNotes';

/** Пустая Библия: каждый раз новые массивы (общих ссылок между книгами нет). */
export function emptyEntities(): EntitiesState {
  return { characters: [], locations: [], items: [], plotLines: [] };
}

interface MergedImport {
  entities: EntitiesState;
  /** Журнал изменений по номеру главы: уходит в `Chapter.entitiesChanged`. */
  logsByChapter: Map<number, EntityChangeLog[]>;
  /** История изменений персонажей по ходу импортируемых глав. */
  characterHistory: CharacterHistoryEntry[];
  /** До какой главы текст учтён в Библии. */
  actualizedThrough: number;
}

/**
 * Сливает диффы пачек в одну Библию.
 *
 * Порядок — по номеру главы, поэтому `lastUpdatedByChapter` показывает, до какой
 * главы текст прочитан. Функция используется дважды: в предпросмотре мастера и на
 * записи книги — предпросмотр обязан показывать ровно то, что попадёт в книгу.
 */
export function mergeImportedDiffs(
  diffs: ImportEntityDiff[],
  chapterCount: number,
  now = Date.now()
): MergedImport {
  let entities = emptyEntities();
  const logsByChapter = new Map<number, EntityChangeLog[]>();
  const characterHistory: CharacterHistoryEntry[] = [];
  let actualizedThrough = 0;

  const sorted = [...diffs].sort((a, b) => a.chapterNumber - b.chapterNumber);
  for (const entry of sorted) {
    const chapterNumber = Math.min(Math.max(1, entry.chapterNumber), Math.max(1, chapterCount));
    const merged = mergeEntities(entities, entry.diff, { chapterNumber, now });
    characterHistory.push(
      ...buildCharacterHistoryEntries(entities.characters, merged.entities.characters, {
        source: 'import',
        chapterNumber,
        timestamp: now,
      })
    );
    entities = merged.entities;
    actualizedThrough = Math.max(actualizedThrough, chapterNumber);
    if (merged.logs.length > 0) {
      logsByChapter.set(chapterNumber, [
        ...(logsByChapter.get(chapterNumber) ?? []),
        ...merged.logs,
      ]);
    }
  }

  return { entities, logsByChapter, characterHistory, actualizedThrough };
}

/**
 * Черновик книги для сборки промптов.
 *
 * `getEffectiveAgentConfig(agentId, book)` требует книгу (иначе теряются
 * per-book override), а на шаге анализа книги ещё нет — есть только гипотеза
 * названия и главы. Поэтому промпты собираются по черновику: он же служит
 * заготовкой для записи.
 */
export function buildDraftBook(payload: {
  title: string;
  genre: string;
  synopsis?: string;
  chapterCount: number;
}): Book {
  const now = Date.now();
  return {
    id: generateId(),
    title: payload.title,
    genre: payload.genre,
    synopsis: payload.synopsis ?? '',
    entities: emptyEntities(),
    chapters: [],
    generationConfig: {
      steps: [],
      targetChapterCount: payload.chapterCount,
      pauseBetweenChapters: false,
    },
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Главы книги: текст книги пишется как есть, без правок и переименований.
 *
 * Пустые главы отбрасываются при записи: глава без текста в книге — это
 * «невидимая» ступень в дереве и лишний шаг в прогоне.
 *
 * Замечания аналитика раскладываются по номеру главы тем же правилом, что и
 * диффы Библии, и становятся заметками главы (`origin: 'import'`). Отчёт не
 * остаётся в черновике мастера: после записи он живёт в «Замечаниях и правках»,
 * где для него уже есть кнопка «Переписать по замечаниям».
 */
function buildChapters(payload: ImportedBookPayload, merged: MergedImport, now: number): Chapter[] {
  const issues = payload.issues ?? [];
  return payload.chapters.filter(chapter => chapter.text.trim().length > 0).map((chapter, index) => {
    const number = index + 1;
    const title = normalizeChapterTitle(chapter.title, `Глава ${number}`);
    const notes = styleNotesFromIssues(
      issues.filter(issue => issue.chapterNumber === number),
      chapter.text,
      now
    );
    return {
      id: generateId(),
      number,
      title,
      plan: '',
      content: chapter.text,
      entitiesChanged: merged.logsByChapter.get(number) ?? [],
      contentHistory: [],
      wordCount: countWords(chapter.text),
      summary: chapter.summary?.trim() || undefined,
      contentUpdatedAt: now,
      ...(notes.length > 0 ? { styleFeedback: { marks: [], notes } } : {}),
    };
  });
}

/** Полная книга из нагрузки импорта. */
export function buildImportedBook(payload: ImportedBookPayload, now = Date.now()): Book {
  const merged = mergeImportedDiffs(payload.diffs, payload.chapters.length, now);
  const chapters = buildChapters(payload, merged, now);

  const entityCount =
    merged.entities.characters.length +
    merged.entities.locations.length +
    merged.entities.items.length +
    merged.entities.plotLines.length;
  // Оффлайн-канал не собирает Библию: нельзя ставить «актуализировано», иначе
  // «Мир» никогда не предложит её заполнить и свежесть будет врать.
  const heuristic = payload.importSource?.channel === 'heuristic';
  return {
    id: generateId(),
    schemaVersion: BOOK_SCHEMA_VERSION,
    title: payload.meta.title,
    genre: payload.meta.genre,
    synopsis: payload.meta.synopsis,
    kind: normalizeBookKind(payload.meta.kind),
    form: bookForm({ form: payload.meta.form, kind: payload.meta.kind }),
    ...(payload.meta.targetAudience ? { targetAudience: payload.meta.targetAudience } : {}),
    entities: merged.entities,
    ...(merged.characterHistory.length > 0
      ? { characterHistory: merged.characterHistory }
      : {}),
    chapters,
    importSource: payload.importSource,
    // Стиль, объём и набор промптов — из шага «Стиль». Это снимок в книге:
    // манера приходит снимком профиля, а продолжение не зависит от Библиотеки.
    ...(payload.styleConfig ? { styleConfig: payload.styleConfig } : {}),
    ...(payload.generationConfig ? { generationConfig: payload.generationConfig } : {}),
    ...(payload.promptSetId ? { promptSetId: payload.promptSetId } : {}),
    createdAt: now,
    updatedAt: now,
    ...(heuristic && entityCount === 0
      ? {}
      : {
          bibleUpdatedAt: now,
          ...(merged.actualizedThrough > 0
            ? { bibleActualizedThroughChapter: merged.actualizedThrough }
            : {}),
        }),
  };
}

/** Короткая сводка для шага «Готово»: что именно появилось в библиотеке. */
export function describeImportedBook(book: Book): string {
  const chapters = book.chapters.length;
  const entities =
    book.entities.characters.length +
    book.entities.locations.length +
    book.entities.items.length +
    book.entities.plotLines.length;
  const words = book.chapters.reduce((sum, chapter) => sum + chapter.wordCount, 0);
  return `Глав: ${chapters}, слов: ${words.toLocaleString('ru-RU')}, сущностей Библии: ${entities}.`;
}
