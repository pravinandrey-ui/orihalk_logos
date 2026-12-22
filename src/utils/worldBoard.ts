import type { Book } from '../types/book';
import type { Chapter, SceneLink, SceneVariant } from '../types/chapter';
import { joinSceneTexts, splitSceneSegments } from './chapterScenes';
import { sceneVariantsOf, withSceneVariants } from './sceneVariants';
import { stripEditorMarkup } from './editorMarkup';
import { countWords } from './words';

/** Пустые/лишние id из ручной связи: одна нормализация на запись и чтение. */
export function normalizeSceneLink(link: SceneLink | null | undefined): SceneLink | undefined {
  if (!link) return undefined;
  const clean = (values?: string[]) => [...new Set((values ?? []).filter(Boolean))];
  // Пустой объект — осознанная ручная связь «в сцене никого»: она не должна
  // превращаться в отсутствие записи и возвращать автоподсказки.
  return {
    characterIds: clean(link.characterIds),
    locationIds: clean(link.locationIds),
    plotLineIds: clean(link.plotLineIds),
  };
}

export function sceneLinkAt(chapter: Chapter, sceneIndex: number): SceneLink | undefined {
  return normalizeSceneLink(chapter.sceneLinks?.[sceneIndex]);
}

/** Записать ручную связь сцены; `null` возвращает автоподсказки. */
export function setSceneLinkInBook(
  book: Book,
  chapterId: string,
  sceneIndex: number,
  link: SceneLink | null
): Book | null {
  const chapter = book.chapters.find(item => item.id === chapterId);
  if (!chapter || sceneIndex < 0) return null;
  const total = splitSceneSegments(chapter.content ?? '').length;
  if (sceneIndex >= total) return null;
  const links = chapter.sceneLinks ? [...chapter.sceneLinks] : [];
  while (links.length <= sceneIndex) links.push(undefined);
  links[sceneIndex] = normalizeSceneLink(link);
  // Хвост из пустых записей не копим: у главы без ручных связей поля нет.
  while (links.length > 0 && links[links.length - 1] === undefined) links.pop();
  const { sceneLinks: _drop, ...rest } = chapter;
  const nextChapter: Chapter = links.some(Boolean) ? { ...rest, sceneLinks: links } : rest;
  return {
    ...book,
    chapters: book.chapters.map(item => (item.id === chapterId ? nextChapter : item)),
    updatedAt: Date.now(),
  };
}

/** Одна сцена вместе с её метаданными — неразрывная единица переноса. */
interface SceneEntry {
  text: string;
  pov: string;
  link: SceneLink | undefined;
  variants: SceneVariant[];
}

/**
 * Разбирает главу на сцены, сохраняя позиционное соответствие `scenePovs` и
 * `sceneLinks` (индекс в массиве = индекс сцены). Пустые сегменты остаются на
 * месте: так номер сцены из UI всегда совпадает с номером в исходном `content`.
 */
function sceneEntries(chapter: Chapter): SceneEntry[] {
  const segments = splitSceneSegments(chapter.content ?? '');
  return segments.map((segment, index) => ({
    text: (segment.text ?? '').trim(),
    pov: chapter.scenePovs?.[index] ?? '',
    link: normalizeSceneLink(chapter.sceneLinks?.[index]),
    variants: sceneVariantsOf(chapter, index).map(variant => ({ ...variant })),
  }));
}

/**
 * Собирает главу из сцен, выбрасывая пустые сегменты (лишних сцен не создаём).
 * Хвосты очищаются: пустые POV и отсутствующие ручные связи не копятся в книге.
 */
function withSceneEntries(chapter: Chapter, entries: SceneEntry[]): Chapter {
  const kept = entries.filter(entry => entry.text.length > 0);
  const content = joinSceneTexts(kept.map(entry => entry.text));
  const next: Chapter = {
    ...chapter,
    content,
    // Текст уехал в другую главу — объём должен пересчитаться той же мерой,
    // что и при обычной правке прозы.
    wordCount: countWords(stripEditorMarkup(content)),
  };

  const povs = kept.map(entry => entry.pov);
  while (povs.length > 0 && povs[povs.length - 1] === '') povs.pop();
  if (povs.length) next.scenePovs = povs;
  else delete next.scenePovs;

  const links = kept.map(entry => entry.link);
  while (links.length > 0 && links[links.length - 1] === undefined) links.pop();
  if (links.some(Boolean)) next.sceneLinks = links.map(normalizeSceneLink);
  else delete next.sceneLinks;

  return withSceneVariants(
    next,
    kept.map(entry => entry.variants ?? [])
  );
}

/**
 * Переносит сцену из одной главы книги в другую (или переставляет внутри главы).
 *
 * `toSceneIndex` — позиция вступающей сцены в целевой главе: `0` — в начало,
 * `sceneCount` — в конец, промежуточное значение — перед сценой с этим номером.
 * Индексы проверяются: невалидный перенос возвращает `null` и не меняет книгу.
 * Текст сцены едет вместе с разрывами, POV и ручными связями; границы сцен
 * нормализуются через канонический `* * *`, без потери символов текста сцен.
 */
export function moveSceneInBook(
  book: Book,
  fromChapterId: string,
  fromSceneIndex: number,
  toChapterId: string,
  toSceneIndex: number
): Book | null {
  const fromChapter = book.chapters.find(item => item.id === fromChapterId);
  const toChapter = book.chapters.find(item => item.id === toChapterId);
  if (!fromChapter || !toChapter) return null;

  const sameChapter = fromChapter.id === toChapter.id;
  const fromCount = splitSceneSegments(fromChapter.content ?? '').length;
  const toCount = sameChapter ? fromCount : splitSceneSegments(toChapter.content ?? '').length;
  if (
    !Number.isInteger(fromSceneIndex) ||
    !Number.isInteger(toSceneIndex) ||
    fromSceneIndex < 0 ||
    fromSceneIndex >= fromCount ||
    toSceneIndex < 0 ||
    toSceneIndex > toCount ||
    (sameChapter && fromSceneIndex === toSceneIndex)
  ) {
    return null;
  }

  const source = sceneEntries(fromChapter);
  const moved = source[fromSceneIndex];
  // Пустую сцену некуда переносить: она не даёт тексту и исчезла бы при сборке.
  if (!moved?.text) return null;

  const rebuild = (chapter: Chapter, entries: SceneEntry[]): Chapter => withSceneEntries(chapter, entries);

  let fromNext: Chapter;
  let toNext: Chapter | undefined;
  if (sameChapter) {
    const entries = [...source];
    entries.splice(fromSceneIndex, 1);
    entries.splice(toSceneIndex, 0, moved);
    fromNext = rebuild(fromChapter, entries);
  } else {
    const entries = [...source];
    entries.splice(fromSceneIndex, 1);
    fromNext = rebuild(fromChapter, entries);

    const target = sceneEntries(toChapter);
    target.splice(toSceneIndex, 0, moved);
    toNext = rebuild(toChapter, target);
  }

  return {
    ...book,
    chapters: book.chapters.map(item => {
      if (item.id === fromChapterId) return fromNext;
      if (toNext && item.id === toChapterId) return toNext;
      return item;
    }),
    updatedAt: Date.now(),
  };
}

/**
 * Переставить сцены главы: частный случай `moveSceneInBook`.
 * Текст пересобирается через канонический разделитель, POV и ручные связи едут
 * вместе со сценой.
 */
export function reorderScenesInBook(
  book: Book,
  chapterId: string,
  fromIndex: number,
  toIndex: number
): Book | null {
  return moveSceneInBook(book, chapterId, fromIndex, chapterId, toIndex);
}
