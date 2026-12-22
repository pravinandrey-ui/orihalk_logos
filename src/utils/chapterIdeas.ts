/**
 * «Идеи в работу»: идеи главы-источника, которые берут в план следующей главы.
 *
 * Модуль чистый (без React и сторов) — одна точка нормализации, поиска источника
 * и форматирования блока промпта. Пригоден для юнит-тестов, а стор и промпты
 * только вызывают его:
 *
 *  - `normalizeIdeas` — очистка маркеров, пустых и повторов;
 *  - `sourceChapterFor` — предыдущая глава книги **того же рассказа** сборника;
 *  - `ideasForWork` — что предлагать в диалоге (идеи источника);
 *  - `ideasInWorkFor` — что источник уже передал в работу;
 *  - `buildIdeasInWorkBlock` / `ideasBlockFor` — текст блока `[ИДЕИ В РАБОТУ]`.
 *
 * Рассказ соседа не подмешивается: в сборнике глава N берёт идеи только из своей
 * группы (`Chapter.storyId`), иначе выбор предлагал бы чужие линии.
 */
import type { Book, Chapter } from '../types/book';
import { normalizeMetaText } from './proseCleaner';
import { isServiceEchoLine } from './serviceEcho';
import { storyIdOfChapter } from './storyStructure';

/**
 * Идеи без маркеров-маркеров списка, пустых строк и повторов (регистр не важен).
 * Строки-эхо промпта (`[ОБЪЁМ]`, «Целевой объём…») отбрасываются: книги,
 * сохранённые до этой чистки, чинятся на чтении — миграция не нужна.
 */
export function normalizeIdeas(ideas: Array<string | null | undefined> | null | undefined): string[] {
  if (!ideas || ideas.length === 0) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of ideas) {
    const text = normalizeMetaText(String(raw ?? ''));
    if (!text || isServiceEchoLine(text)) continue;
    const key = text.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

/**
 * Предыдущая глава в порядке книги и в том же рассказе сборника.
 * `null` — главы нет или она относится к другому рассказу.
 */
export function sourceChapterFor(
  book: Book | null | undefined,
  chapterNumber: number
): Chapter | null {
  if (!book) return null;
  const index = book.chapters.findIndex(ch => ch.number === chapterNumber);
  if (index <= 0) return null;
  const current = book.chapters[index];
  const previous = book.chapters[index - 1];
  if (!previous) return null;
  return storyIdOfChapter(book, previous) === storyIdOfChapter(book, current) ? previous : null;
}

/**
 * Идея главы-источника вместе с происхождением.
 *
 * Источников два: подсказки модели (`continuationSuggestions`, их пишет паспорт
 * главы) и свои идеи автора (`authorIdeas`, паспорт их не трогает). Судьба у
 * них одна — `ideasInWork`, — но в списке автор видит, что придумал сам.
 */
export interface IdeaForWork {
  text: string;
  /** Идею вписал автор (`Chapter.authorIdeas`), а не модель. */
  author: boolean;
}

interface IdeasForWork {
  /** Глава-источник: её идеи берут в работу. */
  sourceChapter: Chapter;
  /** Оба списка источника — нормализованные, без повторов идей. */
  ideas: IdeaForWork[];
}

/**
 * Идеи главы-источника одним списком: подсказки модели, затем свои идеи автора.
 * Порядок фиксирован, повторы (одна и та же идея в обоих списках) снимаются —
 * автор не должен видеть свою идею дважды.
 */
export function ideaSourcesOf(chapter: Pick<Chapter, 'continuationSuggestions' | 'authorIdeas'>): IdeaForWork[] {
  const ideas: IdeaForWork[] = [];
  const seen = new Set<string>();
  const push = (text: string, author: boolean) => {
    const key = text.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    ideas.push({ text, author });
  };
  for (const text of normalizeIdeas(chapter.continuationSuggestions)) push(text, false);
  for (const text of normalizeIdeas(chapter.authorIdeas)) push(text, true);
  return ideas;
}

/** Идеи источника, которые можно взять в план главы `targetChapterNumber`. */
export function ideasForWork(
  book: Book | null | undefined,
  targetChapterNumber: number
): IdeasForWork | null {
  const sourceChapter = sourceChapterFor(book, targetChapterNumber);
  if (!sourceChapter) return null;
  const ideas = ideaSourcesOf(sourceChapter);
  return ideas.length > 0 ? { sourceChapter, ideas } : null;
}

/** Идеи источника, уже переданные в работу: факт `Chapter.ideasInWork`. */
interface IdeasInWork {
  sourceChapter: Chapter;
  ideas: string[];
}

/**
 * Согласовать «идеи в работу» с текущим набором ориентиров главы.
 *
 * Паспорт перезаписывает `continuationSuggestions` целиком. Если модель
 * предложила другой набор, старый `ideasInWork` указывал бы на идеи, которых
 * больше нет: планировщик получал бы `[ИДЕИ В РАБОТУ]` из прошлой версии
 * паспорта. Оставляем только идеи, которые всё ещё есть среди подсказок модели
 * или идей автора; пустой результат означает «в работе ничего не осталось».
 */
export function reconcileIdeasInWork(
  chapter: Pick<Chapter, 'continuationSuggestions' | 'ideasInWork' | 'authorIdeas'>,
  nextSuggestions: string[]
): string[] {
  const allowed = new Set(
    normalizeIdeas([...nextSuggestions, ...(chapter.authorIdeas || [])]).map(idea =>
      idea.toLowerCase()
    )
  );
  return normalizeIdeas(chapter.ideasInWork).filter(idea => allowed.has(idea.toLowerCase()));
}

/** Идеи, которые глава-источник уже передала в работу этому плану. */
export function ideasInWorkFor(
  book: Book | null | undefined,
  targetChapterNumber: number
): IdeasInWork | null {
  const sourceChapter = sourceChapterFor(book, targetChapterNumber);
  if (!sourceChapter) return null;
  const ideas = normalizeIdeas(sourceChapter.ideasInWork);
  return ideas.length > 0 ? { sourceChapter, ideas } : null;
}

/**
 * Ключ идеи для выбора и сравнения: нормализованный текст без учёта регистра.
 *
 * Нужен там, где выбор живёт в `Set`: индексы сдвигаются при добавлении или
 * удалении строки, а текст — нет. Одна функция на панель, «мостик» и раздел
 * идей, чтобы «в работе» не считалось по двум разным правилам.
 */
export function ideaKey(text: string): string {
  return text.trim().toLowerCase();
}

/** Разбор «мостика»: что переносить в план, что уже в работе, есть ли итог. */
interface BridgeCandidates {
  /** Ориентиры, которые ещё не переданы в работу: их и отмечаем по умолчанию. */
  ideas: string[];
  /** Ориентиры, уже переданные в работу: показываются с бейджем и не выбраны. */
  carried: string[];
  /** Есть ли итог главы: планировщику он и так приезжает в контексте. */
  summaryAvailable: boolean;
}

/**
 * Кандидаты «мостика из главы N» для плана главы N+1.
 *
 * Зачем: у идей главы два входа в следующий план — блок `[ИДЕИ В РАБОТУ]`
 * (провенанс главы-источника, переживает перегенерацию плана) и текст плана
 * (разовый перенос). Если автор уже передал идею в работу, «мостик» не должен
 * отмечать её по умолчанию: иначе одна и та же идея приезжает планировщику
 * дважды и в двух разных формах.
 *
 * Сравнение — по нормализованному тексту без учёта регистра
 * (`normalizeIdeas`): маркеры списка и повторы уже сняты, поэтому «1. Идея» и
 * «идея» — один ориентир.
 */
export function bridgeCandidates(
  prevChapter:
    | Pick<Chapter, 'continuationSuggestions' | 'summary' | 'ideasInWork' | 'summaryStale'>
    | null
    | undefined,
  inWork?: Iterable<string> | null
): BridgeCandidates {
  const passed = new Set(
    normalizeIdeas(inWork ? Array.from(inWork) : prevChapter?.ideasInWork).map(idea =>
      idea.toLowerCase()
    )
  );
  const ideas: string[] = [];
  const carried: string[] = [];
  for (const idea of normalizeIdeas(prevChapter?.continuationSuggestions)) {
    if (passed.has(idea.toLowerCase())) carried.push(idea);
    else ideas.push(idea);
  }
  return {
    ideas,
    carried,
    summaryAvailable:
      !prevChapter?.summaryStale && !!normalizeMetaText(prevChapter?.summary ?? ''),
  };
}

/**
 * Блок промпта планировщика. Пустая строка — идей нет: промпт не меняется,
 * поэтому блок не «висит» пустым заголовком.
 */
export function buildIdeasInWorkBlock(ideas: string[], sourceNumber: number): string {
  const list = normalizeIdeas(ideas);
  if (list.length === 0) return '';
  const numbered = list.map((idea, index) => `${index + 1}. ${idea}`).join('\n');
  return `---\n[ИДЕИ В РАБОТУ (из главы ${sourceNumber})]\n${numbered}\nУчти эти идеи в плане главы, но не подменяй ими конфликт главы и не вводи факты, противоречащие Библии.\n\n`;
}

/** Готовый блок для промпта главы: идеи, переданные из предыдущей главы. */
export function ideasBlockFor(book: Book | null | undefined, targetChapterNumber: number): string {
  const prepared = ideasInWorkFor(book, targetChapterNumber);
  if (!prepared) return '';
  return buildIdeasInWorkBlock(prepared.ideas, prepared.sourceChapter.number);
}
