import { Book } from '../types/book';
import type { BookTerm } from '../types/glossary';
import { renderGenreGuidance } from '../data/styleInstruction';
import { canonicalizeGenres } from '../data/genreAliases';
import { registerContextUsage } from './contextSession';
import { buildGenreResolver } from './genreOverlay';
import { getLibraryOverlay } from '../stores/useLibraryStore';
import { useSettingsStore, DEFAULT_CONTEXT_DEPTH } from '../stores/useSettingsStore';
import { buildEntitySections, buildIndexSection } from './contextEntitySections';
import { RelevanceSelection, selectRelevantEntities } from './entityRelevance';
import { isStoriesStructure } from '../data/workTypes';
import { storyOfChapter } from './storyStructure';
import { buildCollectionFrameBlock, buildStoryFrameBlock } from '../agents/runner/storyBlocks';
import { ancestorsOf, buildNarrativeGraph } from './narrativeGraph';
import type { NarrativeGraph, NarrativeNode } from './narrativeGraph';

/** Режим сборки контекста: полный мир или только релевантные сущности (Путь A). */
type ContextMode = 'full' | 'focused';

interface ContextBuildOptions {
  /** `full` — весь мир; `focused` — сущности «в кадре» + индекс прочих. */
  mode?: ContextMode;
  /** Текст фокуса (текст главы + план) для отбора релевантных сущностей. */
  focusText?: string;
  /**
   * Регистрировать ли построение как активную сессию (кэш префикса и история
   * сообщений). Оценки объёма контекста выключают это, чтобы не сбрасывать
   * сессию реального прогона.
   */
  registerSession?: boolean;
  /**
   * Включать жанровое руководство в блок концепции. Writer и Reviser отключают
   * его: жанр и аудитория уже приходят в стилевом блоке, и один и тот же текст
   * дублировался в промпте дважды.
   */
  includeGenreGuidance?: boolean;
  /**
   * Кап «лора» сущности в символах. Не задан — профиль по режиму
   * (`full` 400, `focused` 1200). Точечно уменьшаем у агентов, которым лор не
   * нужен (Хранитель мира, Контролёр непрерывности), сохраняя кап Критика.
   */
  detailsCap?: number;
  /**
   * Бюджет справочного индекса «прочих» сущностей в символах (только `focused`).
   * Не задан — `INDEX_CHAR_BUDGET` из `contextEntitySections`. Как и `detailsCap`,
   * приходит из контракта агента: агенты, которые ищут изменения, просят меньше.
   */
  indexBudget?: number;
}

/** Кап лора в режиме `full` (короткий), чтобы весь мир не раздувал промпт. */
const DETAILS_CAP_FULL = 400;
/** Кап лора релевантных сущностей в режиме `focused`. */
const DETAILS_CAP_FOCUSED = 1200;
/** Кап цитаты из саммари предыдущей главы: саммари точнее обрезка текста. */
const CHAPTER_SUMMARY_CAP = 600;
/** Длина обрезка текста главы, когда саммари ещё нет. */
const CHAPTER_EXCERPT_CAP = 300;

interface ContextCacheEntry {
  hash: string;
  context: string;
}

/**
 * Потолок кэша контекста: книга может прожить долго, а ключей у неё много
 * (глава × режим × кап × маршрут). Без лимита module-level Map рос бы до
 * перезагрузки вкладки, удерживая все собранные промпты.
 */
export const CONTEXT_CACHE_LIMIT = 32;

/** Кэш собранных контекстов; порядок ключей — LRU (свежие в конце). */
const contextCache = new Map<string, ContextCacheEntry>();

/** Текущий размер кэша: для диагностики и теста вытеснения. */
export function contextCacheSize(): number {
  return contextCache.size;
}

/** Чтение с отметкой LRU: обращение переставляет запись в конец очереди. */
function readCacheEntry(key: string): ContextCacheEntry | undefined {
  const entry = contextCache.get(key);
  if (!entry) return undefined;
  contextCache.delete(key);
  contextCache.set(key, entry);
  return entry;
}

/** Запись с вытеснением самой старой записи, когда лимит превышен. */
function writeCacheEntry(key: string, entry: ContextCacheEntry): void {
  contextCache.delete(key);
  contextCache.set(key, entry);
  while (contextCache.size > CONTEXT_CACHE_LIMIT) {
    const oldest = contextCache.keys().next().value;
    if (oldest === undefined) break;
    contextCache.delete(oldest);
  }
}

/** Глубина контекста из настроек: целое ≥ 0, дефолт — 3 предыдущие главы. */
function normalizeDepth(value: number | undefined): number {
  const n =
    typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : DEFAULT_CONTEXT_DEPTH;
  return Math.max(0, n);
}

/** Простой детерминированный хэш строки (djb2) для ключа кэша. */
function hashString(value: string): string {
  let hash = 5381;
  for (let i = 0; i < value.length; i += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

/**
 * Хроника главы: предки в графе плюс основная линия между развилкой и слиянием.
 *
 * Предки варианта и основная линия расходятся на развилке, поэтому у главы,
 * собранной из двух линий (`predecessorIds` = основная глава + вариант), чисто
 * генеалогических предков недостаточно: главы основной линии, написанные после
 * развилки, в них не попадают. Без них такая глава писалась бы так, будто второй
 * линии не было, — а читатель её уже прошёл.
 */
function chronicleNodes(graph: NarrativeGraph, chapterId: string): NarrativeNode[] {
  const found = new Set(ancestorsOf(graph, chapterId).map(node => node.id));
  for (const id of [...found]) {
    const node = graph.byId.get(id);
    const branch = node?.branchId ? graph.branches.find(b => b.id === node.branchId) : undefined;
    if (!branch) continue;
    // Читаем порядок чтения от развилки до целевой главы: всё, что на этом
    // отрезке принадлежит основной линии, произошло до слияния.
    let afterFork = false;
    for (const other of graph.order) {
      if (other.id === chapterId) break;
      if (other.id === branch.forkChapterId) {
        afterFork = true;
        continue;
      }
      if (afterFork && !other.branchId) found.add(other.id);
    }
  }
  return graph.order.filter(node => found.has(node.id));
}

/**
 * Хэш учитывает ровно то, что попадает в контекст книги: мета-данные, сущности
 * (включая канон/лор/важность) и хронику глав. `book.updatedAt` намеренно
 * исключён — он меняется почти на любую правку и вызывал лишние пересборки.
 * Для режима `focused` дополнительно входят фокус и набор выбранных id.
 *
 * Поля сущностей перечислены по рендеру (`contextEntitySections`): имя,
 * описание, цели/страхи, обитатели локации и `details` в пределах реального
 * капа. Иначе сжатие Библии (правит `description`/`details`) и правка описаний
 * отдавали бы старый контекст из кэша.
 */
function computeEntitiesHash(
  book: Book,
  mode: ContextMode,
  focusText: string,
  selection: RelevanceSelection | null,
  scopeKey: string,
  detailsCap: number,
  /** Главы, реально попадающие в хронику: остальные не должны греть кэш. */
  renderedChapterIds?: Set<string>
): string {
  // Лор хэшируем в том же виде, в каком его увидит модель: до капа и с
  // многоточием, если хвост отрезан. Правки за капом на промпт не влияют.
  const boundedDetails = (details: unknown): string => {
    const text = typeof details === 'string' ? details.trim() : '';
    if (!text) return '';
    return text.length > detailsCap ? `${text.slice(0, detailsCap).trim()}…` : text;
  };

  const charHash = book.entities.characters
    .map(
      c =>
        `${c.id}:${c.name || ''}:${c.status}:${c.location || ''}:${(c.inventory || []).join(',')}:${c.goals || ''}:${c.fears || ''}:${c.importance || ''}:${(c.canonFacts || []).join('|')}:${c.description || ''}:${boundedDetails(c.details)}`
    )
    .join('|');
  const locHash = book.entities.locations
    .map(
      l =>
        `${l.id}:${l.name || ''}:${l.status}:${(l.currentInhabitants || []).join(',')}:${l.importance || ''}:${(l.canonFacts || []).join('|')}:${l.description || ''}:${boundedDetails(l.details)}`
    )
    .join('|');
  const itemHash = book.entities.items
    .map(
      i =>
        `${i.id}:${i.name || ''}:${i.status}:${i.ownerId || ''}:${i.locationId || ''}:${i.importance || ''}:${(i.canonFacts || []).join('|')}:${i.description || ''}:${boundedDetails(i.details)}`
    )
    .join('|');
  const plHash = book.entities.plotLines
    .map(
      p =>
        `${p.id}:${p.name || ''}:${p.status}:${p.resolutionChapter ?? ''}:${(p.resolutionSummary || '').slice(0, 200)}:${p.importance || ''}:${(p.canonFacts || []).join('|')}:${p.description || ''}:${boundedDetails(p.details)}`
    )
    .join('|');
  const metaHash = `${book.title}\u0001${book.genre}\u0001${(book.styleConfig?.selectedGenres || []).join(',')}\u0001${book.synopsis || ''}`;
  const chaptersHash = book.chapters
    .filter(ch => !renderedChapterIds || renderedChapterIds.has(ch.id))
    .map(
      ch =>
        `${ch.number}\u0002${ch.title}\u0002${ch.planStale ? '' : ch.plan || ''}\u0002${ch.summaryStale ? '' : ch.summary || ''}\u0002${(ch.content || '').slice(0, 300)}`
    )
    .join('\u0003');

  // Рамка и рассказ входят в хэш: смена темы рассказа или рамки сборника обязана
  // пересобрать контекст, иначе агент получил бы старый текст из кэша.
  let hash = `${metaHash}#${charHash}#${locHash}#${itemHash}#${plHash}#${chaptersHash}#${scopeKey}`;

  if (mode === 'focused') {
    const ids = selection
      ? [
          ...selection.relevant.characters.map(e => e.id),
          ...selection.relevant.locations.map(e => e.id),
          ...selection.relevant.items.map(e => e.id),
          ...selection.relevant.plotLines.map(e => e.id),
        ].join(',')
      : '';
    hash += `#f:${hashString(focusText)}#ids:${ids}`;
  }

  return hash;
}

export function getRelevantContext(
  book: Book,
  targetChapterNumber: number,
  options: ContextBuildOptions = {}
): string {
  const mode: ContextMode = options.mode ?? 'full';
  const focusText = mode === 'focused' ? options.focusText || '' : '';
  const registerSession = options.registerSession ?? true;
  // Глубина контекста: сколько предыдущих глав включать (0 = только концепция и Библия).
  // Входит в ключ кэша, поэтому смена ползунка сразу инвалидирует старый контекст.
  const depth = normalizeDepth(useSettingsStore.getState().contextDepth);
  const includeGenreGuidance = options.includeGenreGuidance ?? true;
  const detailsCap =
    options.detailsCap ?? (mode === 'focused' ? DETAILS_CAP_FOCUSED : DETAILS_CAP_FULL);
  const indexBudget = options.indexBudget;

  // Сборник: контекст ограничен текущим рассказом. Писать рассказ 3, подмешивая
  // события рассказа 1, нельзя — иначе сборник превращается в роман. Общий канон
  // (сущности без `storyId`) остаётся доступен всем рассказам.
  const storyScope = isStoriesStructure(book) ? storyOfChapter(book, targetChapterNumber) : null;
  const storyId = storyScope?.id;
  const scopedEntities = storyId
    ? {
        characters: book.entities.characters.filter(e => !e.storyId || e.storyId === storyId),
        locations: book.entities.locations.filter(e => !e.storyId || e.storyId === storyId),
        items: book.entities.items.filter(e => !e.storyId || e.storyId === storyId),
        plotLines: book.entities.plotLines.filter(e => !e.storyId || e.storyId === storyId),
      }
    : book.entities;
  const storyChapterIds = storyScope ? new Set(storyScope.chapters.map(ch => ch.id)) : null;
  const scopedBook: Book = storyScope
    ? {
        ...book,
        entities: scopedEntities,
        chapters: book.chapters.filter(
          ch => storyChapterIds?.has(ch.id) || ch.number === targetChapterNumber
        ),
      }
    : book;

  const selection: RelevanceSelection | null =
    mode === 'focused'
      ? selectRelevantEntities(scopedBook, focusText, targetChapterNumber, {
          pinned: book.contextOverrides?.pinned,
          excluded: book.contextOverrides?.excluded,
        })
      : null;

  const frameBlocks = [
    buildCollectionFrameBlock(book),
    buildStoryFrameBlock(book, targetChapterNumber),
  ].filter(Boolean);

  // Хроника — предки целевой главы в графе повествования, а не «все главы с
  // меньшим номером». Для линейной книги это ровно прежний результат (номера и
  // порядок совпадают), а у слияния в хронику попадают обе ветки: глава,
  // собранная из двух линий, обязана видеть события обеих.
  const graph = buildNarrativeGraph(scopedBook);
  const targetChapter = scopedBook.chapters.find(ch => ch.number === targetChapterNumber);
  const ancestors = targetChapter ? chronicleNodes(graph, targetChapter.id) : [];
  const ancestorKey = ancestors.map(node => node.id).join(',');

  // Словарь терминов — часть контекста, значит часть ключа: без него новая
  // запись словаря не инвалидировала бы кэш, и агент получал бы старый текст.
  const termsKey = (book.terms ?? [])
    .map(term => `${term.term}=${term.definition}`)
    .join('|');
  // Опции входят в ключ кэша: иначе первый агент «закрепил» бы свой кап и
  // набор блоков для всех остальных.
  const scopeKey = `${book.kind ?? 'book'}:${storyId ?? ''}:${frameBlocks.join('|')}:${
    termsKey ? `${termsKey.length}:${termsKey}` : ''
  }`;
  const cacheKey = `${book.id}_ch${targetChapterNumber}_d${depth}_${mode}_g${
    includeGenreGuidance ? 1 : 0
  }_c${detailsCap}_i${indexBudget ?? ''}_s${storyId ?? ''}_a${ancestorKey.length}:${
    ancestorKey
  }`;
  const currentHash = computeEntitiesHash(
    book,
    mode,
    focusText,
    selection,
    scopeKey,
    detailsCap,
    new Set(ancestors.map(node => node.id))
  );

  const cached = readCacheEntry(cacheKey);
  if (cached && cached.hash === currentHash) {
    if (registerSession) registerContextUsage(book.id, targetChapterNumber);
    return cached.context;
  }

  const { title, genre, synopsis } = book;
  const entities = scopedEntities;
  const chapters = scopedBook.chapters;

  // Жанровое руководство: описания и ориентиры выбранных жанров (справочник жанров).
  // У книг без жанров блок пустой — поведение не меняется.
  const conceptGenres = includeGenreGuidance
    ? canonicalizeGenres(
        book.styleConfig?.selectedGenres?.length
          ? book.styleConfig.selectedGenres
          : genre.split(/[,;/]+/)
      )
    : [];
  const genreGuidance = includeGenreGuidance
    ? renderGenreGuidance(conceptGenres, buildGenreResolver(getLibraryOverlay()))
    : '';

  // 1. Общая концепция книги
  const overviewSection = `[КОНЦЕПЦИЯ КНИГИ]
Название: «${title}»
Жанр: ${genre}
Логлайн и синопсис: ${synopsis || 'Не указан'}${genreGuidance ? `\n${genreGuidance}` : ''}`;

  // 2. Сущности: весь мир (`full`) или только релевантные (`focused`).
  const worldToRender = selection ? selection.relevant : entities;
  const excludedIds = new Set(book.contextOverrides?.excluded ?? []);
  const {
    charactersSection,
    locationsSection,
    itemsSection,
    plotLinesSection,
    closedPlotLinesSection,
  } = buildEntitySections(
    worldToRender,
    detailsCap,
    // Закрытые линии берём из всей книги (в пределах рассказа): в `focused`
    // режиме они в индекс не попадают, и без этого источника запрет
    // «не переигрывай развязку» исчез бы из промпта совсем. Исключённые
    // автором линии не возвращаем и здесь — exclude означает «нет в промпте».
    entities.plotLines.filter(line => !excludedIds.has(line.id))
  );

  // Индекс прочего мира — только в `focused`.
  const indexSection = selection
    ? buildIndexSection(selection.index, { budgetChars: indexBudget })
    : '';

  // 3. Хроника предыдущих глав: последние `depth` предков целевой главы.
  // Целевой главы может ещё не быть в книге (черновик следующей) — тогда
  // работает прежнее правило по номеру, чтобы контекст не опустел.
  const previousChapters =
    depth > 0
      ? targetChapter
        ? ancestors.slice(-depth).map(node => node.chapter)
        : chapters.filter(ch => ch.number < targetChapterNumber).slice(-depth)
      : [];

  const prevChronicle =
    previousChapters.length > 0
      ? `[КРАТКОЕ СОДЕРЖАНИЕ ПРЕДЫДУЩИХ ГЛАВ]\n` +
        previousChapters
          .map(ch => {
            const excerpt = chapterExcerpt(ch);
            const plan = ch.planStale ? '' : ch.plan || '';
            return `Глава ${ch.number} («${ch.title}»):\nПлан: ${plan || 'Не указан'}\nФрагмент/Итог: ${excerpt}`;
          })
          .join('\n\n')
      : depth === 0
      ? '[Хроника предыдущих глав отключена: глубина контекста = 0]'
      : storyScope
        ? '[Это первая глава рассказа: событий до неё в этом рассказе нет]'
        : '[Это первая глава произведения]';

  // Словарь книги стоит сразу после концепции: это общий язык произведения, и
  // агент должен встретить расшифровки раньше, чем начнёт придумывать синонимы.
  const termsSection = buildTermsBlock(book.terms);

  const fullContext = [
    overviewSection,
    termsSection,
    ...frameBlocks,
    charactersSection,
    locationsSection,
    itemsSection,
    plotLinesSection,
    closedPlotLinesSection,
    indexSection,
    prevChronicle,
  ]
    .filter(Boolean)
    .join('\n\n---\n\n');

  writeCacheEntry(cacheKey, { hash: currentHash, context: fullContext });
  if (registerSession) registerContextUsage(book.id, targetChapterNumber);
  return fullContext;
}

/**
 * Блок словаря терминов книги.
 *
 * Живёт в `context` (volatile часть промпта), а не в system: словарь меняется
 * от правки к правке, а стабильный префикс system держит кэш промпта. Пустой
 * словарь не даёт блока вовсе — у книги без терминов промпт не меняется.
 */
function buildTermsBlock(terms?: BookTerm[]): string {
  if (!terms || terms.length === 0) return '';
  const lines = terms.map(term => {
    const kind = term.kind === 'abbr' ? 'сокращение' : 'термин';
    return `- ${term.term} (${kind}) — ${term.definition}`;
  });
  return [
    '[ТЕРМИНЫ КНИГИ]',
    'Единый словарь произведения: используй эти слова и расшифровки как есть, без синонимов.',
    ...lines,
  ].join('\n');
}

/**
 * Итог предыдущей главы для хроники: саммари (если оно есть) точнее обрезка
 * первых 300 символов — обрезок почти всегда обрывается внутри сцены.
 */
function chapterExcerpt(ch: {
  summary?: string;
  summaryStale?: boolean;
  content?: string;
}): string {
  // Устаревший после разделения итог описывает всю старую главу и содержит
  // события следующей части: в контекст он не попадает до обновления.
  const summary = ch.summaryStale ? '' : (ch.summary || '').trim();
  if (summary) {
    return summary.length > CHAPTER_SUMMARY_CAP
      ? `${summary.slice(0, CHAPTER_SUMMARY_CAP).trim()}…`
      : summary;
  }
  const content = (ch.content || '').trim();
  if (!content) return '(глава пока без текста)';
  return content.length > CHAPTER_EXCERPT_CAP
    ? `${content.slice(0, CHAPTER_EXCERPT_CAP).trim()}...`
    : content;
}

export function invalidateContextCache(bookId?: string): void {
  if (!bookId) {
    contextCache.clear();
    return;
  }
  for (const key of contextCache.keys()) {
    if (key.startsWith(`${bookId}_`)) {
      contextCache.delete(key);
    }
  }
}
