/**
 * Варианты сцен: альтернативные тексты одной сцены без копирования главы.
 *
 * Активный текст всегда живёт в `Chapter.content`; `Chapter.sceneVariants`
 * хранит только альтернативы, выровненные по индексу сцены (как `scenePovs` и
 * `sceneLinks`). Применение варианта — обычная запись текста главы с срезом
 * истории, а не отдельный документ.
 */
import type { Book, Chapter, SceneVariant } from '../types/book';
import { generateId } from './ids';
import { isSceneBreakLine } from './editorMarkupCore';
import { splitSceneSegments } from './chapterScenes';

export const MAX_SCENE_VARIANTS = 8;
export const MAX_SCENE_VARIANT_CHARS = 50_000;

export type SceneVariantResult =
  | { ok: true; book: Book; variantId?: string }
  | { ok: false; error: string };

export type SceneVariantActionError = { ok: false; error: string };

/** Сколько сцен в главе по текущему тексту. */
export function sceneCountOf(chapter: Chapter): number {
  return splitSceneSegments(chapter.content ?? '').length;
}

/** Текущий текст сцены без внешних пробелов; `null` — сцены нет. */
export function sceneTextAt(chapter: Chapter, sceneIndex: number): string | null {
  const segment = splitSceneSegments(chapter.content ?? '')[sceneIndex];
  if (!segment) return null;
  return (segment.text ?? '').trim();
}

export function sceneVariantsOf(chapter: Chapter, sceneIndex: number): SceneVariant[] {
  return chapter.sceneVariants?.[sceneIndex] ?? [];
}

/**
 * Нормализовать сетку вариантов: выровнять по числу сцен, обрезать лишние
 * пустые хвосты и не хранить пустое поле у главы без вариантов.
 */
export function withSceneVariants(chapter: Chapter, variants: SceneVariant[][]): Chapter {
  const count = sceneCountOf(chapter);
  const grid: SceneVariant[][] = Array.from({ length: count }, (_, index) =>
    (variants[index] ?? []).slice(0, MAX_SCENE_VARIANTS)
  );
  while (grid.length > 0 && grid[grid.length - 1].length === 0) grid.pop();
  const { sceneVariants: _drop, ...rest } = chapter;
  if (grid.some(list => list.length > 0)) return { ...rest, sceneVariants: grid } as Chapter;
  return rest as Chapter;
}

/** Проверка текста варианта: непустой, в пределах лимита и без разрыва сцены. */
export function validateSceneVariantText(raw: string): string | null {
  const text = (raw ?? '').trim();
  if (!text) return 'Текст варианта не может быть пустым';
  if (text.length > MAX_SCENE_VARIANT_CHARS) {
    return `Вариант слишком большой: максимум ${MAX_SCENE_VARIANT_CHARS.toLocaleString('ru-RU')} знаков`;
  }
  if (text.split('\n').some(line => isSceneBreakLine(line.trim()))) {
    return 'Вариант сцены не должен содержать разрыв сцены «* * *» — иначе он изменит структуру главы';
  }
  return null;
}

/** Стабильная подпись нового варианта. */
function nextVariantTitle(list: SceneVariant[]): string {
  const used = new Set(list.map(variant => variant.title.trim().toLowerCase()));
  for (let number = list.length + 1; number <= MAX_SCENE_VARIANTS + 1; number += 1) {
    const title = `Вариант ${number}`;
    if (!used.has(title.toLowerCase())) return title;
  }
  return 'Вариант';
}

/**
 * Заменить текст сцены, сохраняя пробелы вокруг неё (разделители не трогаем —
 * они принадлежат соседним сценам).
 */
export function replaceSceneTextAt(
  content: string,
  sceneIndex: number,
  nextText: string
): string | null {
  const segment = splitSceneSegments(content)[sceneIndex];
  if (!segment) return null;
  const raw = segment.text ?? '';
  const trimmed = raw.trim();
  const cleaned = nextText.trim();
  if (!trimmed) {
    return `${content.slice(0, segment.start)}${cleaned}${content.slice(segment.end)}`;
  }
  const leading = raw.match(/^\s*/)?.[0] ?? '';
  const trailing = raw.match(/\s*$/)?.[0] ?? '';
  const replacement = `${leading}${cleaned}${trailing}`;
  return `${content.slice(0, segment.start)}${replacement}${content.slice(segment.end)}`;
}

export function addSceneVariantInBook(
  book: Book,
  chapterId: string,
  sceneIndex: number,
  title?: string
): SceneVariantResult {
  const chapter = book.chapters.find(item => item.id === chapterId);
  if (!chapter) return { ok: false, error: 'Глава не найдена' };
  const text = sceneTextAt(chapter, sceneIndex);
  if (text === null) return { ok: false, error: 'Сцена не найдена' };
  if (!text) return { ok: false, error: 'Пустую сцену нельзя сохранить как вариант' };
  const list = sceneVariantsOf(chapter, sceneIndex);
  if (list.length >= MAX_SCENE_VARIANTS) {
    return {
      ok: false,
      error: `У сцены уже ${MAX_SCENE_VARIANTS} вариантов — больше нельзя добавить`,
    };
  }
  if (list.some(variant => variant.text.trim() === text)) {
    return { ok: false, error: 'Текущий текст сцены уже сохранён как вариант' };
  }
  const variant: SceneVariant = {
    id: generateId(),
    title: title?.trim() || nextVariantTitle(list),
    text,
    createdAt: Date.now(),
    source: 'manual',
  };
  const grid = Array.from({ length: Math.max(sceneCountOf(chapter), sceneIndex + 1) }, (_, i) => [
    ...(chapter.sceneVariants?.[i] ?? []),
  ]);
  grid[sceneIndex] = [...list, variant];
  const nextChapter = withSceneVariants(chapter, grid);
  return {
    ok: true,
    variantId: variant.id,
    book: {
      ...book,
      chapters: book.chapters.map(item => (item.id === chapterId ? nextChapter : item)),
      updatedAt: Date.now(),
    },
  };
}

export function updateSceneVariantInBook(
  book: Book,
  chapterId: string,
  sceneIndex: number,
  variantId: string,
  patch: { title?: string; text?: string }
): SceneVariantResult {
  const chapter = book.chapters.find(item => item.id === chapterId);
  if (!chapter) return { ok: false, error: 'Глава не найдена' };
  if (sceneIndex < 0 || sceneIndex >= sceneCountOf(chapter)) {
    return { ok: false, error: 'Сцена не найдена' };
  }
  const list = sceneVariantsOf(chapter, sceneIndex);
  const existing = list.find(variant => variant.id === variantId);
  if (!existing) return { ok: false, error: 'Вариант не найден' };
  const title = patch.title !== undefined ? patch.title.trim() : existing.title;
  if (!title) return { ok: false, error: 'Название варианта не может быть пустым' };
  const text = patch.text !== undefined ? patch.text.trim() : existing.text;
  if (patch.text !== undefined) {
    const error = validateSceneVariantText(text);
    if (error) return { ok: false, error };
  }
  const nextVariant: SceneVariant = {
    ...existing,
    title,
    text,
    updatedAt: Date.now(),
  };
  const grid = Array.from({ length: Math.max(sceneCountOf(chapter), sceneIndex + 1) }, (_, i) => [
    ...(chapter.sceneVariants?.[i] ?? []),
  ]);
  grid[sceneIndex] = list.map(variant => (variant.id === variantId ? nextVariant : variant));
  const nextChapter = withSceneVariants(chapter, grid);
  return {
    ok: true,
    variantId,
    book: {
      ...book,
      chapters: book.chapters.map(item => (item.id === chapterId ? nextChapter : item)),
      updatedAt: Date.now(),
    },
  };
}

export function deleteSceneVariantInBook(
  book: Book,
  chapterId: string,
  sceneIndex: number,
  variantId: string
): SceneVariantResult {
  const chapter = book.chapters.find(item => item.id === chapterId);
  if (!chapter) return { ok: false, error: 'Глава не найдена' };
  const list = sceneVariantsOf(chapter, sceneIndex);
  if (!list.some(variant => variant.id === variantId)) {
    return { ok: false, error: 'Вариант не найден' };
  }
  const grid = Array.from({ length: sceneCountOf(chapter) }, (_, i) => [
    ...(chapter.sceneVariants?.[i] ?? []),
  ]);
  grid[sceneIndex] = list.filter(variant => variant.id !== variantId);
  const nextChapter = withSceneVariants(chapter, grid);
  return {
    ok: true,
    book: {
      ...book,
      chapters: book.chapters.map(item => (item.id === chapterId ? nextChapter : item)),
      updatedAt: Date.now(),
    },
  };
}

export function sceneVariantContent(
  book: Book,
  chapterId: string,
  sceneIndex: number,
  variantId: string
): { ok: true; content: string; title: string } | SceneVariantActionError {
  const chapter = book.chapters.find(item => item.id === chapterId);
  if (!chapter) return { ok: false, error: 'Глава не найдена' };
  const variant = sceneVariantsOf(chapter, sceneIndex).find(item => item.id === variantId);
  if (!variant) return { ok: false, error: 'Вариант не найден' };
  const content = replaceSceneTextAt(chapter.content ?? '', sceneIndex, variant.text);
  if (content === null) return { ok: false, error: 'Сцена не найдена' };
  return { ok: true, content, title: variant.title };
}
