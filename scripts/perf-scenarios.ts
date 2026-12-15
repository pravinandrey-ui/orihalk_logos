/**
 * Сценарии воспроизводимого бенчмарка R9 (этап 12 плана релиза).
 *
 * Файл собирается `scripts/perf-check.mjs` через уже установленный `esbuild`
 * в один ESM-модуль и исполняется в Node с `--expose-gc`. Никаких новых
 * зависимостей и никаких обращений к сети/платным API здесь нет.
 *
 * Синтетика детерминирована: одинаковый набор глав, слов, Библии и историй
 * версий на каждом запуске, поэтому замеры можно сравнивать между ревизиями.
 */
import { performance } from 'node:perf_hooks';
import { buildManuscriptExport } from '../src/utils/manuscriptExport';
import { searchBook } from '../src/utils/bookSearch';
import { planBookReplace } from '../src/utils/bookReplace';
import { parseEditorMarkup, stripEditorMarkup } from '../src/utils/editorMarkup';
import { parseMarkupBlocks } from '../src/utils/markupBlocks';
import { countWords } from '../src/utils/words';
import { bibleSections } from '../src/utils/bibleSections';
import { checkCanon } from '../src/utils/canonGate';
import { selectRelevantEntities } from '../src/utils/entityRelevance';
import {
  buildTextPatch,
  materializeSnapshot,
  pushSnapshot,
} from '../src/utils/chapterHistory';
import { getBookById, getBookList, saveBookToStorage } from '../src/utils/storage';
import { initStorage, resetStorage, createMemoryDriver } from '../src/utils/storage/index';
import { invalidateAssembledBook } from '../src/utils/storage/bookAssembler';
import { readChapterSnapshots, resetSnapshotStore } from '../src/utils/storage/snapshotStore';
import { flushMemoryCache } from '../src/utils/storage/memoryCache';
import { STORAGE_KEYS } from '../src/utils/storageKeys';
import { makeBook, makeChapter, makeVersion } from '../src/test/factories/book';
import type { Book, Chapter, VersionSnapshot } from '../src/types/book';
import type { EntitiesState } from '../src/types/entities';
import { useBookStore } from '../src/stores/useBookStore';

export interface PerfTarget {
  id: string;
  label: string;
  targetMs: number;
  source: string;
}

export interface PerfScenario {
  id: string;
  label: string;
  ms: number;
  detail: string;
  /** Цель из плана, если сценарий ей напрямую соответствует. */
  targetMs?: number;
  targetLabel?: string;
  /** Технический бюджет регрессии для сценариев без цели из плана. */
  budgetMs?: number;
  passed: boolean;
}

export interface PerfMemory {
  label: string;
  beforeMb: number;
  afterMb: number;
  deltaMb: number;
  budgetMb: number;
  passed: boolean;
}

export interface PerfReport {
  targets: PerfTarget[];
  scenarios: PerfScenario[];
  memory: PerfMemory[];
  synthetic: Record<string, string | number>;
}

/** Цели из плана (этап 12.2) — единственный источник для колонки «цель». */
export const PLAN_TARGETS: PerfTarget[] = [
  { id: 'editor', label: 'Реакция редактора на ввод', targetMs: 100, source: 'план 12.2' },
  { id: 'switch', label: 'Переключение обычной главы', targetMs: 300, source: 'план 12.2' },
  { id: 'open', label: 'Открытие типовой книги', targetMs: 2000, source: 'план 12.2' },
  { id: 'action', label: 'Появление реакции на действие', targetMs: 200, source: 'план 12.2' },
];

function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[index];
}

function median(values: number[]): number {
  return percentile(values, 50);
}

function measure(fn: () => void, iterations = 1): { ms: number; samples: number[] } {
  const samples: number[] = [];
  // Прогрев JIT на первом вызове не входит в замер (кроме одноразовых тяжёлых
  // операций, где прогревать нечего).
  if (iterations > 1) fn();
  for (let i = 0; i < iterations; i += 1) {
    const started = performance.now();
    fn();
    samples.push(performance.now() - started);
  }
  return { ms: percentile(samples, 95), samples };
}

async function measureAsync(fn: () => Promise<void>, iterations = 1): Promise<number[]> {
  const samples: number[] = [];
  if (iterations > 1) await fn();
  for (let i = 0; i < iterations; i += 1) {
    const started = performance.now();
    await fn();
    samples.push(performance.now() - started);
  }
  return samples;
}

/** Детерминированный ГПСЧ, чтобы синтетика не зависела от платформы. */
function rng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

const WORDS = [
  'маяк',
  'свет',
  'ветер',
  'море',
  'берег',
  'тень',
  'город',
  'дорога',
  'ночь',
  'утро',
  'снег',
  'огонь',
  'река',
  'лес',
  'тишина',
  'голос',
  'письмо',
  'дверь',
  'окно',
  'корабль',
  'камень',
  'песок',
  'дождь',
  'звезда',
  'часы',
  'стол',
  'книга',
  'лампа',
  'сад',
  'мост',
  'слова',
  'шаг',
  'путь',
  'дом',
  'день',
  'вечер',
  'туман',
  'холод',
  'треск',
  'эхо',
];

function makeProse(words: number, seed: number, options: { markup?: boolean } = {}): string {
  const rand = rng(seed);
  const lines: string[] = [];
  let left = words;
  let lineNo = 0;
  while (left > 0) {
    const count = Math.min(left, 36 + Math.floor(rand() * 30));
    const parts: string[] = [];
    for (let i = 0; i < count; i += 1) {
      let word = WORDS[Math.floor(rand() * WORDS.length)];
      // Гарантируем повторяемые поисковые термины в каждой главе.
      if (i === 4) word = 'маяк';
      if (i === 19) word = 'свет';
      if (options.markup && i === 9) word = `**${word}**`;
      parts.push(word);
    }
    let line = parts.join(' ');
    if (options.markup && lineNo % 11 === 0) line = `> ${line}`;
    if (options.markup && lineNo % 17 === 0) line += ' [[система]]';
    lines.push(line);
    left -= count;
    lineNo += 1;
  }
  if (options.markup) {
    lines.push(`[^1]: Сноска главы ${seed}.`);
    lines.push(`![[img:asset-${seed}|Иллюстрация]]`);
  }
  return lines.join('\n\n');
}

function makeLibraryIndex(count: number): string {
  const list = Array.from({ length: count }, (_, index) => ({
    id: `lib-book-${index}`,
    title: `Книга ${index + 1}: Маяк`,
    genre: 'Мистика',
    synopsis: `Синопсис проекта ${index + 1}.`,
    kind: 'book',
    chapterCount: 40,
    totalWords: 40_000 + index * 137,
    totalChars: 240_000 + index * 811,
    createdAt: 1_700_000_000_000 + index,
    updatedAt: 1_700_000_000_000 + index * 1000,
    hasSummaries: index % 2 === 0,
    indexVersion: 6,
  }));
  return JSON.stringify(list);
}

type LocalStorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
  key(index: number): string | null;
  readonly length: number;
};

function stubLocalStorage(initial: Record<string, string>): void {
  const map = new Map(Object.entries(initial));
  const storage: LocalStorageLike = {
    getItem: key => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key, value) => {
      map.set(key, String(value));
    },
    removeItem: key => {
      map.delete(key);
    },
    clear: () => map.clear(),
    key: index => Array.from(map.keys())[index] ?? null,
    get length() {
      return map.size;
    },
  };
  (globalThis as { localStorage?: unknown }).localStorage = storage;
  (globalThis as { sessionStorage?: unknown }).sessionStorage = {
    ...storage,
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
    clear: () => {},
    key: () => null,
    length: 0,
  };
}

function makeBigBible(): EntitiesState {
  const description = (kind: string, index: number) =>
    `${kind} ${index + 1}. ` +
    Array.from({ length: 18 }, (_, part) => `Подробность ${part + 1} раскрывает прошлое и мотивы.`).join(
      ' '
    );
  return {
    characters: Array.from({ length: 240 }, (_, index) => ({
      id: `char-${index}`,
      name: `Персонаж ${index + 1}`,
      role: index % 3 === 0 ? 'главный' : 'второстепенный',
      description: description('Персонаж', index),
      goals: ['цель'],
      fears: ['страх'],
      canonFacts: [`Факт канона ${index + 1}.`],
      age: 10 + (index % 40),
      patronymic: 'Иванович',
      grade: `${(index % 11) + 1}-А`,
    })),
    locations: Array.from({ length: 120 }, (_, index) => ({
      id: `loc-${index}`,
      name: `Локация ${index + 1}`,
      description: description('Локация', index),
      canonFacts: [`Факт места ${index + 1}.`],
    })),
    items: Array.from({ length: 120 }, (_, index) => ({
      id: `item-${index}`,
      name: `Предмет ${index + 1}`,
      description: description('Предмет', index),
      canonFacts: [],
    })),
    plotLines: Array.from({ length: 120 }, (_, index) => ({
      id: `plot-${index}`,
      name: `Линия ${index + 1}`,
      description: description('Линия', index),
      canonFacts: [],
      status: 'active',
      selectedCharIds: [],
    })),
  } as EntitiesState;
}

function makeBook100(): Book {
  const chapters: Chapter[] = Array.from({ length: 100 }, (_, index) => {
    const content = makeProse(1200, 1000 + index, { markup: true });
    return makeChapter({
      id: `big-ch-${index + 1}`,
      number: index + 1,
      title: `Глава ${index + 1}: Берег`,
      plan: `План главы ${index + 1}.`,
      content,
    });
  });
  return makeBook({
    id: 'perf-book-100',
    title: 'Контрольная книга на 100 глав',
    synopsis: 'Синтетическая книга для бенчмарка R9.',
    chapters,
  });
}

function makeLargeChapter(): Chapter {
  return makeChapter({
    id: 'large-chapter',
    number: 1,
    title: 'Большая глава',
    plan: 'Проверка большой главы.',
    content: makeProse(12_000, 77, { markup: true }),
  });
}

function makeHistoryChain(chapter: Chapter, versions: number): VersionSnapshot[] {
  let history: VersionSnapshot[] = [];
  let content = chapter.content;
  for (let i = 0; i < versions; i += 1) {
    history = pushSnapshot({
      history,
      content,
      wordCount: countWords(stripEditorMarkup(content)),
      description: `Версия ${i + 1}`,
      id: `snap-${chapter.id}-${i}`,
      timestamp: 1_700_000_000_000 + i * 60_000,
    });
    // Меняем один абзац в середине: это типичная правка главы и для неё
    // строится патч, а не полный срез.
    const at = Math.floor(content.length / 2);
    content = `${content.slice(0, at)} правка${i} ${content.slice(at)}`;
  }
  return history;
}

function heapMb(): number {
  if (typeof global.gc === 'function') global.gc();
  return process.memoryUsage().heapUsed / (1024 * 1024);
}

function createScenario(
  id: string,
  label: string,
  ms: number,
  detail: string,
  options: {
    targetMs?: number;
    targetLabel?: string;
    budgetMs?: number;
  } = {}
): PerfScenario {
  const limit = options.targetMs ?? options.budgetMs;
  return {
    id,
    label,
    ms,
    detail,
    targetMs: options.targetMs,
    targetLabel: options.targetLabel,
    budgetMs: options.budgetMs,
    passed: limit === undefined || ms <= limit,
  };
}

export async function runScenarios(): Promise<PerfReport> {
  const scenarios: PerfScenario[] = [];
  const memory: PerfMemory[] = [];

  /* ------------------------------------------------------------------ */
  /* 1. Библиотека из 100 проектов: чтение индекса                       */
  /* ------------------------------------------------------------------ */
  stubLocalStorage({ [STORAGE_KEYS.booksIndex]: makeLibraryIndex(100) });
  const library = measure(() => {
    const list = getBookList();
    if (list.length !== 100) throw new Error('Ожидалось 100 проектов');
  }, 30);
  scenarios.push(
    createScenario(
      'library.open',
      'Открытие библиотеки (100 проектов)',
      library.ms,
      `getBookList: медиана ${median(library.samples).toFixed(2)} мс, p95 ${library.ms.toFixed(2)} мс`,
      { targetMs: 200, targetLabel: 'план 12.2 · реакция до 200 мс' }
    )
  );

  /* ------------------------------------------------------------------ */
  /* 2. Книга на 100 глав: открытие, поиск, замена, переключение         */
  /* ------------------------------------------------------------------ */
  const book100 = makeBook100();
  stubLocalStorage({});
  // Кладём книгу в драйвер, затем переинициализируем хранилище: это имитирует
  // холодное открытие приложения (кэш записей и мемоизация сборки пусты).
  const driverForBook = createMemoryDriver();
  await initStorage({ driver: driverForBook, skipLifecycleHooks: true });
  saveBookToStorage(book100);
  await flushMemoryCache();
  resetStorage();
  resetSnapshotStore();
  await initStorage({ driver: driverForBook, skipLifecycleHooks: true });

  let openedBook: Book | null = null;
  const openSamples: number[] = [];
  for (let i = 0; i < 7; i += 1) {
    invalidateAssembledBook(book100.id);
    const started = performance.now();
    openedBook = getBookById(book100.id);
    openSamples.push(performance.now() - started);
  }
  if (!openedBook || openedBook.chapters.length !== 100) throw new Error('Книга 100 глав не собралась');
  const openMs = percentile(openSamples, 95);
  scenarios.push(
    createScenario(
      'book.open',
      'Открытие книги из 100 глав (холодная сборка)',
      openMs,
      `медиана ${median(openSamples).toFixed(2)} мс, p95 ${openMs.toFixed(2)} мс; 100 глав × ~1200 слов`,
      { targetMs: 2000, targetLabel: 'план 12.2 · открытие книги до 2 с' }
    )
  );

  const search = measure(() => {
    const result = searchBook(openedBook, 'маяк', { limit: 200 });
    if (result.matches.length === 0) throw new Error('Поиск не нашёл совпадений');
  }, 15);
  scenarios.push(
    createScenario(
      'search.book',
      'Поиск по книге (100 глав)',
      search.ms,
      `медиана ${median(search.samples).toFixed(2)} мс, p95 ${search.ms.toFixed(2)} мс; запрос «маяк»`,
      { targetMs: 200, targetLabel: 'план 12.2 · реакция до 200 мс' }
    )
  );

  const replacePlan = measure(() => {
    const plan = planBookReplace(openedBook, 'маяк', 'портовый огонь');
    if (plan.total === 0) throw new Error('Замена не нашла совпадений');
  }, 7);
  scenarios.push(
    createScenario(
      'replace.plan',
      'Массовая замена: план по 100 главам',
      replacePlan.ms,
      `медиана ${median(replacePlan.samples).toFixed(2)} мс, p95 ${replacePlan.ms.toFixed(2)} мс; без записи`,
      { targetMs: 200, targetLabel: 'план 12.2 · реакция до 200 мс' }
    )
  );

  const replaceApplyPlan = planBookReplace(openedBook, 'маяк', 'портовый огонь');
  const replaceEntries = replaceApplyPlan.chapters.map(chapter => ({
    chapterId: chapter.chapterId,
    content: chapter.content,
    snapshotDesc: `Замена «маяк» → «портовый огонь»`,
  }));
  const applyBase = makeBook({
    ...openedBook,
    chapters: openedBook.chapters.map(chapter => ({
      ...chapter,
      content: replaceApplyPlan.chapters.find(planChapter => planChapter.chapterId === chapter.id)?.original ?? chapter.content,
    })),
  });
  useBookStore.setState(
    { currentBook: applyBase, activeChapterId: applyBase.chapters[0].id },
    false
  );
  const replaceApply = measure(() => {
    useBookStore.setState(
      { currentBook: applyBase, activeChapterId: applyBase.chapters[0].id },
      false
    );
    useBookStore.getState().replaceChapterContents(replaceEntries);
  }, 1);
  scenarios.push(
    createScenario(
      'replace.apply',
      'Массовая замена: применение к 100 главам (срезы истории)',
      replaceApply.ms,
      `однократно ${replaceApply.ms.toFixed(2)} мс; заменено ${replaceApplyPlan.total} совпадений, 100 срезов`,
      { budgetMs: 5000 }
    )
  );

  const normalChapter = openedBook.chapters[49];
  const parseNormal = measure(() => {
    const segments = parseEditorMarkup(normalChapter.content);
    if (segments.length === 0) throw new Error('Пустая разметка');
  }, 25);
  const switchStore = measure(() => {
    useBookStore.setState({
      currentBook: openedBook,
      activeChapterId: normalChapter.id,
    });
    useBookStore.getState().setActiveChapter(openedBook.chapters[50].id);
    useBookStore.getState().setActiveChapter(normalChapter.id);
  }, 20);
  const switchMs = switchStore.ms + parseNormal.ms;
  scenarios.push(
    createScenario(
      'chapter.switch',
      'Переключение обычной главы (стор + подсветка разметки)',
      switchMs,
      `стор ${switchStore.ms.toFixed(2)} мс + parseEditorMarkup ${parseNormal.ms.toFixed(2)} мс (p95)`,
      { targetMs: 300, targetLabel: 'план 12.2 · переключение до 300 мс' }
    )
  );

  /* ------------------------------------------------------------------ */
  /* 3. Большая глава: ввод и сохранение                                 */
  /* ------------------------------------------------------------------ */
  const largeChapter = makeLargeChapter();
  const largeBook = makeBook({
    id: 'perf-large-book',
    title: 'Книга с большой главой',
    chapters: [largeChapter],
  });
  saveBookToStorage(largeBook);
  await flushMemoryCache();
  useBookStore.setState(
    { currentBook: largeBook, activeChapterId: largeChapter.id },
    false
  );

  const parseLarge = measure(() => {
    parseEditorMarkup(largeChapter.content);
  }, 15);
  const blocksLarge = measure(() => {
    parseMarkupBlocks(largeChapter.content, { renumber: true });
  }, 8);
  let editIteration = 0;
  const storeEdit = measure(() => {
    const base = useBookStore.getState().currentBook?.chapters[0];
    if (!base) throw new Error('Нет книги');
    editIteration += 1;
    const value = `${base.content}${editIteration % 2 === 0 ? '' : 'а'}`;
    useBookStore.getState().updateChapterContent(largeChapter.id, value);
    // Возвращаем исходный текст, чтобы каждая итерация была одной и той же
    // правкой, а не ростом главы.
    if (editIteration % 2 === 0) {
      useBookStore.getState().updateChapterContent(largeChapter.id, largeChapter.content);
    }
  }, 8);
  const editorInputMs = parseLarge.ms + storeEdit.ms / 2;
  scenarios.push(
    createScenario(
      'editor.input',
      'Реакция редактора на ввод большой главы',
      editorInputMs,
      `parseEditorMarkup ${parseLarge.ms.toFixed(2)} мс + запись в стор ${(storeEdit.ms / 2).toFixed(2)} мс; 12 000 слов`,
      { targetMs: 100, targetLabel: 'план 12.2 · редактор до 100 мс' }
    )
  );
  scenarios.push(
    createScenario(
      'editor.markupBlocks',
      'Разбор большой главы для экспорта (markupBlocks)',
      blocksLarge.ms,
      `p95 ${blocksLarge.ms.toFixed(2)} мс; 12 000 слов`,
      { budgetMs: 200 }
    )
  );
  scenarios.push(
    createScenario(
      'chapter.countWords',
      'Пересчёт объёма большой главы',
      (() => {
        const counted = measure(() => {
          countWords(stripEditorMarkup(largeChapter.content));
        }, 15);
        return counted.ms;
      })(),
      'stripEditorMarkup + countWords, p95',
      { budgetMs: 100 }
    )
  );

  /* ------------------------------------------------------------------ */
  /* 4. Большая Библия                                                    */
  /* ------------------------------------------------------------------ */
  const bible = makeBigBible();
  const bibleBook = makeBook({
    id: 'perf-bible-book',
    title: 'Книга с большой Библией',
    entities: bible,
    chapters: openedBook.chapters.slice(0, 10),
  });
  const bibleSectionsMs = measure(() => {
    const sections = bibleSections(bibleBook);
    if (sections.length !== 4) throw new Error('Ожидались 4 секции Библии');
  }, 20).ms;
  const bibleExport = measure(() => {
    buildManuscriptExport(bibleBook, 'markdown', { includeBible: true });
  }, 5);
  scenarios.push(
    createScenario(
      'bible.sections',
      'Большая Библия: сбор секций',
      bibleSectionsMs,
      '600 сущностей (240 персонажей, 120 локаций, 120 предметов, 120 линий)',
      { targetMs: 200, targetLabel: 'план 12.2 · реакция до 200 мс' }
    )
  );
  scenarios.push(
    createScenario(
      'bible.export',
      'Большая Библия: экспорт Markdown с Библией',
      bibleExport.ms,
      `p95 ${bibleExport.ms.toFixed(2)} мс; 600 сущностей + 10 глав`,
      { budgetMs: 1000 }
    )
  );
  const canonBook = makeBook({
    id: 'perf-canon-book',
    title: 'Большая Библия и большая глава',
    entities: bible,
    chapters: [largeChapter],
  });
  const canon = measure(() => {
    checkCanon(largeChapter.content, canonBook);
  }, 5);
  scenarios.push(
    createScenario(
      'bible.canon',
      'Большая Библия: канон-проверка большой главы',
      canon.ms,
      `p95 ${canon.ms.toFixed(2)} мс; 240 персонажей с отчеством/возрастом × 12 000 слов`,
      { targetMs: 200, targetLabel: 'план 12.2 · реакция до 200 мс' }
    )
  );
  const focusWithNames = `${largeChapter.content}\n${bible.characters
    .slice(0, 40)
    .map(character => `${character.name} вышел к маяку.`)
    .join(' ')}`;
  const relevance = measure(() => {
    const selection = selectRelevantEntities(canonBook, focusWithNames);
    if (selection.index.characters.length === 0 && selection.relevant.characters.length === 0) {
      throw new Error('Релевантные сущности не выбраны');
    }
  }, 5);
  scenarios.push(
    createScenario(
      'bible.relevance',
      'Большая Библия: отбор сущностей для контекста',
      relevance.ms,
      `p95 ${relevance.ms.toFixed(2)} мс; 600 сущностей + большая глава`,
      { targetMs: 200, targetLabel: 'план 12.2 · реакция до 200 мс' }
    )
  );

  /* ------------------------------------------------------------------ */
  /* 5. История версий                                                     */
  /* ------------------------------------------------------------------ */
  const historyBig = makeHistoryChain(largeChapter, 5);
  const materializeTimes: number[] = [];
  for (const snapshot of historyBig) {
    const started = performance.now();
    const text = materializeSnapshot(historyBig, snapshot.id);
    materializeTimes.push(performance.now() - started);
    if (text === null) throw new Error('Срез не материализовался');
  }
  const historyMaterializeMs = percentile(materializeTimes, 95);
  const pushHistory = measure(() => {
    const patch = buildTextPatch(
      largeChapter.content,
      `${largeChapter.content.slice(0, 1000)} правка ${largeChapter.content.slice(1000)}`
    );
    if (patch.length === 0) throw new Error('Патч пуст');
  }, 10);
  scenarios.push(
    createScenario(
      'history.materialize',
      'История версий: материализация 5 срезов большой главы',
      historyMaterializeMs,
      `p95 по срезам ${historyMaterializeMs.toFixed(2)} мс; цепочка из 5 патчей`,
      { budgetMs: 300 }
    )
  );
  scenarios.push(
    createScenario(
      'history.patch',
      'История версий: построение патча большой главы',
      pushHistory.ms,
      `p95 ${pushHistory.ms.toFixed(2)} мс; одна правка в середине 12 000 слов`,
      { budgetMs: 300 }
    )
  );

  // История всех 100 глав в хранилище: один снимок-хвост на главу уже есть в
  // loadedBook, но полный журнал кладём отдельными записями через сохранение.
  const historyBook = makeBook({
    id: 'perf-history-book',
    title: 'Книга с историей всех глав',
    chapters: openedBook.chapters.map((chapter, index) => ({
      ...chapter,
      contentHistory: [
        makeVersion({
          id: `hist-${index}-0`,
          timestamp: 1_700_000_000_000 + index,
          content: chapter.content,
          description: 'Срез 1',
        }),
        makeVersion({
          id: `hist-${index}-1`,
          timestamp: 1_700_000_100_000 + index,
          content: chapter.content,
          description: 'Срез 2',
        }),
        makeVersion({
          id: `hist-${index}-2`,
          timestamp: 1_700_000_200_000 + index,
          content: chapter.content,
          description: 'Срез 3',
        }),
      ],
      historyCount: 3,
    })),
  });
  resetStorage();
  resetSnapshotStore();
  const historyDriver = createMemoryDriver();
  const historyReads = {
    getAllEntries: 0,
    getAllBytes: 0,
    getValues: 0,
    getBytes: 0,
    getAllKeys: 0,
  };
  const countedHistoryDriver = {
    ...historyDriver,
    async getAllKeys() {
      const keys = await historyDriver.getAllKeys();
      historyReads.getAllKeys += keys.length;
      return keys;
    },
    async getAll() {
      const entries = await historyDriver.getAll();
      historyReads.getAllEntries += entries.length;
      historyReads.getAllBytes += entries.reduce((sum, entry) => sum + entry.value.length, 0);
      return entries;
    },
    async get(key: string) {
      const value = await historyDriver.get(key);
      if (value !== null) {
        historyReads.getValues += 1;
        historyReads.getBytes += value.length;
      }
      return value;
    },
  };
  await initStorage({ driver: countedHistoryDriver, skipLifecycleHooks: true });
  saveBookToStorage(historyBook);
  await flushMemoryCache();
  resetStorage();
  resetSnapshotStore();
  await initStorage({ driver: countedHistoryDriver, skipLifecycleHooks: true });
  let lastRead = { ...historyReads };
  const historyRead = await measureAsync(async () => {
    resetSnapshotStore();
    historyReads.getAllEntries = 0;
    historyReads.getAllBytes = 0;
    historyReads.getValues = 0;
    historyReads.getBytes = 0;
    historyReads.getAllKeys = 0;
    const chain = await readChapterSnapshots(historyBook.id, historyBook.chapters[50].id);
    if (chain.length !== 3) throw new Error(`Ожидалось 3 среза, получено ${chain.length}`);
    lastRead = { ...historyReads };
  }, 5);
  scenarios.push(
    createScenario(
      'history.load',
      'История версий: загрузка журнала одной главы из 300 записей',
      percentile(historyRead, 95),
      `p95 ${percentile(historyRead, 95).toFixed(2)} мс; прочитано значений ${lastRead.getValues} (${(lastRead.getBytes / 1024).toFixed(0)} КБ), полный getAll: ${lastRead.getAllEntries} записей; в хранилище 300 срезов`,
      { targetMs: 200, targetLabel: 'план 12.2 · реакция до 200 мс' }
    )
  );

  /* ------------------------------------------------------------------ */
  /* 6. Экспорт большой рукописи                                          */
  /* ------------------------------------------------------------------ */
  const exportFormats = ['markdown', 'txt', 'html', 'fb2', 'epub', 'docx'] as const;
  for (const format of exportFormats) {
    const exported = measure(() => {
      const artifact = buildManuscriptExport(openedBook, format, { includeBible: false });
      if (!artifact.content && !artifact.bytes) throw new Error(`Пустой экспорт ${format}`);
    }, 3);
    const kb = (() => {
      const artifact = buildManuscriptExport(openedBook, format, { includeBible: false });
      return artifact.bytes ? artifact.bytes.length : (artifact.content?.length ?? 0);
    })();
    scenarios.push(
      createScenario(
        `export.${format}`,
        `Экспорт 100 глав · ${format}`,
        exported.ms,
        `p95 ${exported.ms.toFixed(2)} мс; результат ${(kb / 1024).toFixed(0)} КБ`,
        { budgetMs: 4000 }
      )
    );
  }

  /* ------------------------------------------------------------------ */
  /* 7. Память: многократное открытие/закрытие книг                       */
  /* ------------------------------------------------------------------ */
  const miniBooks = Array.from({ length: 10 }, (_, index) =>
    makeBook({
      id: `mem-book-${index}`,
      title: `Книга памяти ${index + 1}`,
      chapters: openedBook.chapters.slice(index * 5, index * 5 + 5).map((chapter, position) =>
        makeChapter({
          ...chapter,
          id: `mem-${index}-ch-${position}`,
          number: position + 1,
        })
      ),
    })
  );
  resetStorage();
  resetSnapshotStore();
  const memDriver = createMemoryDriver();
  await initStorage({ driver: memDriver, skipLifecycleHooks: true });
  for (const book of miniBooks) saveBookToStorage(book);
  await flushMemoryCache();

  const before = heapMb();
  const cycles = 60;
  for (let i = 0; i < cycles; i += 1) {
    const book = miniBooks[i % miniBooks.length];
    invalidateAssembledBook(book.id);
    const loaded = getBookById(book.id);
    if (!loaded) throw new Error('Книга не открылась');
    useBookStore.setState({ currentBook: loaded, activeChapterId: loaded.chapters[0]?.id ?? null });
    useBookStore.setState({ currentBook: null, activeChapterId: null });
  }
  const after = heapMb();
  const delta = Number((after - before).toFixed(2));
  memory.push({
    label: `60 циклов «открыть/закрыть» для 10 проектов (${cycles} открытий)`,
    beforeMb: Number(before.toFixed(2)),
    afterMb: Number(after.toFixed(2)),
    deltaMb: delta,
    budgetMb: 20,
    passed: delta <= 20,
  });

  resetStorage();
  resetSnapshotStore();

  return {
    targets: PLAN_TARGETS,
    scenarios,
    memory,
    synthetic: {
      'проектов в индексе библиотеки': 100,
      'глав в контрольной книге': 100,
      'слов в главе контрольной книги': 1200,
      'слов в большой главе': 12_000,
      'сущностей в большой Библии': 600,
      'глав × срезов в истории': '100 × 3',
    },
  };
}
