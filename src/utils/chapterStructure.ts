import type { Book, Chapter } from '../types/book';
import type { ReviewComment } from '../types/reviewComment';
import { generateId } from './ids';
import { countWords } from './words';
import { stripEditorMarkup } from './editorMarkup';
import { rebaseReviewComment } from './reviewComments';
import { projectNumbersFor } from './narrativeGraph';
import { pushSnapshot } from './chapterHistory';
import {
  MAX_SCENE_VARIANTS,
  withSceneVariants,
} from './sceneVariants';
import {
  contentRevision,
  insertSceneBreakBeforeSelection,
  mergeSceneWithNext,
  resolveSelectionRange,
  sceneCount,
  splitChapterAtSelection,
  splitSceneSegments,
  type TextSelection,
} from './chapterScenes';

/** Глава с обновлённым текстом, счётчиком и переякоренными комментариями. */
function withChapterContent(chapter: Chapter, content: string): Chapter {
  const comments = chapter.reviewComments
    ? chapter.reviewComments.map(comment => rebaseReviewComment(content, comment))
    : undefined;
  return {
    ...chapter,
    content,
    wordCount: countWords(stripEditorMarkup(content)),
    contentUpdatedAt: Date.now(),
    ...(comments && comments.length > 0 ? { reviewComments: comments } : {}),
  };
}

/** Нормализует массив POV сцен: убирает хвост, если сцен стало меньше. */
function normalizeScenePovs(povs: Array<string | undefined> | undefined, count: number) {
  if (!povs || !povs.some(Boolean)) return undefined;
  const result = Array.from({ length: count }, (_, index) => povs[index] ?? '');
  return result.some(Boolean) ? result : undefined;
}

/** Начинает новую сцену перед выделенным текстом. */
export function startSceneBeforeSelectionInBook(
  book: Book,
  chapterId: string,
  selection: string | TextSelection
): Book | null {
  const chapter = book.chapters.find(item => item.id === chapterId);
  if (!chapter) return null;
  if (
    typeof selection !== 'string' &&
    selection.revision !== undefined &&
    selection.revision !== contentRevision(chapter.content)
  ) {
    return null;
  }
  const inserted = insertSceneBreakBeforeSelection(chapter.content, selection);
  if (!inserted) return null;
  const nextContent = inserted.value;
  const segmentsBefore = splitSceneSegments(chapter.content);
  const sceneIndex = Math.max(
    0,
    segmentsBefore.findIndex(segment => inserted.at >= segment.start && inserted.at <= segment.end)
  );
  const povs = chapter.scenePovs ? [...chapter.scenePovs] : [];
  // Новая сцена наследует POV сцены, из которой её выделили.
  povs.splice(sceneIndex + 1, 0, povs[sceneIndex] ?? '');
  const normalized = normalizeScenePovs(povs, sceneCount(nextContent));
  const variants: Chapter['sceneVariants'] = segmentsBefore.map((_, index) => [
    ...(chapter.sceneVariants?.[index] ?? []),
  ]);
  variants.splice(sceneIndex + 1, 0, []);
  const nextChapter = withSceneVariants(
    {
      ...withChapterContent(chapter, nextContent),
      ...(normalized ? { scenePovs: normalized } : { scenePovs: undefined }),
    },
    variants
  );
  return {
    ...book,
    chapters: book.chapters.map(item => (item.id === chapterId ? nextChapter : item)),
    updatedAt: Date.now(),
  };
}

/** Удаляет разрыв после сцены `sceneIndex`, объединяя её со следующей. */
export function mergeSceneWithNextInBook(
  book: Book,
  chapterId: string,
  sceneIndex: number
): Book | null {
  const chapter = book.chapters.find(item => item.id === chapterId);
  if (!chapter) return null;
  const merged = mergeSceneWithNext(chapter.content, sceneIndex);
  if (merged == null) return null;
  const povs = chapter.scenePovs ? [...chapter.scenePovs] : [];
  if (povs.length > 0) {
    // При слиянии остаётся POV первой сцены, а пустой слот берёт значение второй.
    povs[sceneIndex] = povs[sceneIndex] || povs[sceneIndex + 1] || '';
    povs.splice(sceneIndex + 1, 1);
  }
  const normalized = normalizeScenePovs(povs, sceneCount(merged));
  const variants: Chapter['sceneVariants'] = Array.from(
    { length: sceneCount(chapter.content) },
    (_, index) => [...(chapter.sceneVariants?.[index] ?? [])]
  );
  if (variants.length > 0) {
    const mergedVariants = [
      ...(variants[sceneIndex] ?? []),
      ...(variants[sceneIndex + 1] ?? []),
    ].slice(0, MAX_SCENE_VARIANTS);
    variants.splice(sceneIndex, 2, mergedVariants);
  }
  const nextChapter = withSceneVariants(
    {
      ...withChapterContent(chapter, merged),
      ...(normalized ? { scenePovs: normalized } : { scenePovs: undefined }),
    },
    variants
  );
  return {
    ...book,
    chapters: book.chapters.map(item => (item.id === chapterId ? nextChapter : item)),
    updatedAt: Date.now(),
  };
}

/** Меняет POV одной сцены; пустое значение возвращает наследование от главы. */
export function setScenePovInBook(
  book: Book,
  chapterId: string,
  sceneIndex: number,
  pov: string | null
): Book | null {
  const chapter = book.chapters.find(item => item.id === chapterId);
  if (!chapter || sceneIndex < 0 || sceneIndex >= sceneCount(chapter.content)) return null;
  const povs = chapter.scenePovs ? [...chapter.scenePovs] : [];
  while (povs.length < sceneCount(chapter.content)) povs.push('');
  povs[sceneIndex] = (pov ?? '').trim();
  const normalized = normalizeScenePovs(povs, sceneCount(chapter.content));
  const nextChapter = {
    ...chapter,
    ...(normalized ? { scenePovs: normalized } : { scenePovs: undefined }),
  };
  return {
    ...book,
    chapters: book.chapters.map(item => (item.id === chapterId ? nextChapter : item)),
    updatedAt: Date.now(),
  };
}

/** Делит комментарии между первой и второй частью главы по позиции разреза. */
function splitComments(
  comments: ReviewComment[] | undefined,
  splitAt: number,
  firstContent: string,
  secondContent: string
): { first?: ReviewComment[]; second?: ReviewComment[] } {
  if (!comments || comments.length === 0) return {};
  const first: ReviewComment[] = [];
  const second: ReviewComment[] = [];
  for (const comment of comments) {
    if (comment.orphaned) {
      first.push(comment);
      continue;
    }
    if (comment.start >= splitAt) {
      second.push({
        ...comment,
        start: Math.max(0, comment.start - splitAt),
        end: Math.max(0, comment.end - splitAt),
      });
      continue;
    }
    if (comment.end <= splitAt) {
      first.push(comment);
      continue;
    }
    // Комментарий пересёк границу — оставляем его у первой части осиротевшим,
    // чтобы автор видел проблему, а не потерял заметку молча.
    first.push({ ...comment, orphaned: true, start: 0, end: 0 });
  }
  const rebaseFirst = first.map(comment => rebaseReviewComment(firstContent, comment));
  const rebaseSecond = second.map(comment => rebaseReviewComment(secondContent, comment));
  return {
    ...(rebaseFirst.length > 0 ? { first: rebaseFirst } : {}),
    ...(rebaseSecond.length > 0 ? { second: rebaseSecond } : {}),
  };
}

/**
 * Делит главу на две в начале выделенного фрагмента. Новый текст не теряется:
 * первая часть остаётся в текущей главе, вторая становится новой главой сразу
 * после неё. Комментарии и POV сцен распределяются по частям.
 */
export function splitChapterAtSelectionInBook(
  book: Book,
  chapterId: string,
  selection: string | TextSelection
): { book: Book; newChapterId: string } | null {
  const index = book.chapters.findIndex(item => item.id === chapterId);
  if (index < 0) return null;
  const chapter = book.chapters[index];
  if (
    typeof selection !== 'string' &&
    selection.revision !== undefined &&
    selection.revision !== contentRevision(chapter.content)
  ) {
    return null;
  }
  const split = splitChapterAtSelection(chapter.content, selection);
  if (!split) return null;

  const oldSegments = splitSceneSegments(chapter.content);
  const boundaryScene = Math.max(
    0,
    oldSegments.findIndex(segment => split.at >= segment.start && split.at <= segment.end)
  );
  const oldPovs = chapter.scenePovs ?? [];
  const firstPovs = normalizeScenePovs(
    oldPovs.slice(0, boundaryScene + 1),
    sceneCount(split.first)
  );
  const secondPovs = normalizeScenePovs(
    [oldPovs[boundaryScene] ?? '', ...oldPovs.slice(boundaryScene + 1)],
    sceneCount(split.second)
  );
  const oldVariants: Chapter['sceneVariants'] = Array.from(
    { length: oldSegments.length },
    (_, index) => [...(chapter.sceneVariants?.[index] ?? [])]
  );
  const firstSceneCount = sceneCount(split.first);
  const firstVariants = oldVariants.slice(0, firstSceneCount);
  const secondVariants =
    firstSceneCount === boundaryScene
      ? oldVariants.slice(boundaryScene)
      : [[], ...oldVariants.slice(boundaryScene + 1)];

  // Перед разбиением сохраняем исходную версию с итогом и планом: старые поля
  // больше не описывают ни одну из частей, но могут понадобиться автору.
  const history = pushSnapshot({
    history: chapter.contentHistory ?? [],
    content: chapter.content,
    wordCount: chapter.wordCount ?? countWords(stripEditorMarkup(chapter.content)),
    description: 'До разделения главы',
    source: 'manual',
    id: generateId(),
    historyCount: chapter.historyCount,
    ...(chapter.summary ? { summary: chapter.summary } : {}),
    ...(chapter.plan ? { plan: chapter.plan } : {}),
  });
  const historyCount = Math.max(chapter.historyCount ?? 0, history.length);

  const comments = splitComments(chapter.reviewComments, split.at, split.first, split.second);
  const firstChapterBase: Chapter = {
    ...withChapterContent(chapter, split.first),
    ...(comments.first ? { reviewComments: comments.first } : { reviewComments: undefined }),
    ...(firstPovs ? { scenePovs: firstPovs } : { scenePovs: undefined }),
    contentHistory: history,
    historyCount,
    // Старые итог и план относятся к целой главе: сохраняем их для просмотра,
    // но помечаем устаревшими — в контекст они не попадут до обновления.
    ...(chapter.summary || chapter.summaryStale ? { summaryStale: true } : {}),
    ...(chapter.plan || chapter.planStale ? { planStale: true } : {}),
  };
  const firstChapter = withSceneVariants(firstChapterBase, firstVariants);

  const newChapterId = generateId();
  const secondChapterBase: Chapter = {
    id: newChapterId,
    number: chapter.number + 1,
    title: 'Новая глава',
    plan: '',
    content: split.second,
    ...(chapter.pov ? { pov: chapter.pov } : {}),
    ...(chapter.storyId ? { storyId: chapter.storyId } : {}),
    ...(comments.second ? { reviewComments: comments.second } : {}),
    ...(secondPovs ? { scenePovs: secondPovs } : {}),
    entitiesChanged: [],
    contentHistory: [],
    wordCount: countWords(stripEditorMarkup(split.second)),
    contentUpdatedAt: Date.now(),
  };
  const secondChapter = withSceneVariants(secondChapterBase, secondVariants);

  const chapters = [...book.chapters];
  chapters[index] = firstChapter;
  chapters.splice(index + 1, 0, secondChapter);
  const projected = projectNumbersFor(chapters, book.branches ?? []);
  const withTitle = projected.map(item =>
    item.id === newChapterId ? { ...item, title: `Глава ${item.number}` } : item
  );
  return {
    book: { ...book, chapters: withTitle, updatedAt: Date.now() },
    newChapterId,
  };
}

/** Находит выделение в главе; используется контекстным меню редактора. */
export function canSplitChapterAtSelection(
  chapter: Chapter,
  selection: string | TextSelection
): boolean {
  if (
    typeof selection !== 'string' &&
    selection.revision !== undefined &&
    selection.revision !== contentRevision(chapter.content)
  ) {
    return false;
  }
  return resolveSelectionRange(chapter.content, selection) !== null;
}
