/**
 * Граф повествования: единственный источник порядка чтения.
 *
 * Ключевое решение: **граф — истина, номер — проекция**. `chapter.number`
 * используется в промптах, `stageMarks`, `analysis`, финале, экспорте и дереве,
 * и переписывать всех потребителей разом — регресс на полгода. При этом номер и
 * раньше был проекцией: `renumberChapters` пересобирал его после каждой
 * структурной правки. Теперь проекцию считает граф — с той разницей, что у
 * вариантов есть развилки и слияния.
 *
 * Модуль чистый: без React, без сторов, без хранилища. Всё, что он делает —
 * читает главы и возвращает новые массивы; пишет по-прежнему только
 * `useBookStore`.
 *
 * Обратная совместимость: у книги без `predecessorIds` рёбра синтезируются из
 * порядка массива (предыдущая глава рассказа), поэтому старая книга даёт
 * линейный граф и ровно те же номера, что и до появления графа. Архивных
 * миграций нет.
 */
import type { Book, Chapter, NarrativeBranch } from '../types/book';
import { generateId } from './ids';
import { normalizeChapterTitle } from './chapterTitle';

export interface NarrativeNode {
  id: string;
  chapter: Chapter;
  /** Индекс в массиве книги — тай-брейкер детерминизма. */
  index: number;
  branchId?: string;
  /** Предки в графе (0 — начало, 1 — линейно, 2+ — слияние). */
  predecessors: string[];
}

export interface NarrativeEdge {
  from: string;
  to: string;
}

type NarrativeIssueCode =
  | 'cycle'
  | 'dangling-predecessor'
  | 'branch-without-fork'
  | 'merge-without-parents';

/** Нарушение структуры: не исключение, а повод показать предупреждение. */
interface NarrativeIssue {
  code: NarrativeIssueCode;
  chapterIds: string[];
  message: string;
}

export interface NarrativeGraph {
  nodes: NarrativeNode[];
  byId: Map<string, NarrativeNode>;
  edges: NarrativeEdge[];
  branches: NarrativeBranch[];
  /** Порядок чтения: основная линия раньше вариантов, внутри — по массиву. */
  order: NarrativeNode[];
  /** Узлы слияния (два и более предка). */
  merges: string[];
  issues: NarrativeIssue[];
}

/** Ранг рассказа: блоки рассказов не должны перемешиваться при сортировке. */
function storyRanks(chapters: Chapter[]): Map<string, number> {
  const ranks = new Map<string, number>();
  for (const chapter of chapters) {
    const key = chapter.storyId ?? '';
    if (!ranks.has(key)) ranks.set(key, ranks.size);
  }
  return ranks;
}

function branchRanks(branches: NarrativeBranch[]): Map<string, number> {
  return new Map(branches.map((branch, index) => [branch.id, index] as const));
}

/** Рёбра главы: явные или синтезированные из порядка массива. */
function resolvePredecessors(
  chapters: Chapter[],
  index: number,
  ids: Set<string>,
  issues: NarrativeIssue[]
): string[] {
  const chapter = chapters[index];
  const declared = chapter.predecessorIds;
  if (Array.isArray(declared)) {
    const valid: string[] = [];
    const dangling: string[] = [];
    for (const id of declared) {
      if (!ids.has(id) || id === chapter.id) dangling.push(id);
      else if (!valid.includes(id)) valid.push(id);
    }
    if (dangling.length > 0) {
      issues.push({
        code: 'dangling-predecessor',
        chapterIds: [chapter.id],
        message: `Глава «${chapter.title}» ссылается на несуществующую предыдущую главу`,
      });
    }
    return valid;
  }
  // Линейная книга: предок — предыдущая глава того же рассказа.
  for (let i = index - 1; i >= 0; i -= 1) {
    if ((chapters[i].storyId ?? '') === (chapter.storyId ?? '')) return [chapters[i].id];
  }
  return [];
}

/**
 * Граф из двух массивов, без книги.
 *
 * Отдельный вход нужен нумераторам (`bookStoryActions.renumberChapters`): они
 * собирают новый массив глав до того, как книга существует, и не должны
 * изобретать второй способ считать порядок. `buildNarrativeGraph` делегирует
 * сюда — источник порядка остаётся один.
 */
function buildGraphFor(
  chapters: Chapter[],
  branches: NarrativeBranch[] = []
): NarrativeGraph {
  const ids = new Set(chapters.map(chapter => chapter.id));
  const issues: NarrativeIssue[] = [];
  const storyRank = storyRanks(chapters);
  const branchRank = branchRanks(branches);

  const nodes: NarrativeNode[] = chapters.map((chapter, index) => ({
    id: chapter.id,
    chapter,
    index,
    branchId: chapter.branchId,
    predecessors: resolvePredecessors(chapters, index, ids, issues),
  }));
  const byId = new Map(nodes.map(node => [node.id, node] as const));

  const edges: NarrativeEdge[] = [];
  const indegree = new Map<string, number>();
  const children = new Map<string, string[]>();
  for (const node of nodes) {
    indegree.set(node.id, node.predecessors.length);
    for (const from of node.predecessors) {
      edges.push({ from, to: node.id });
      const list = children.get(from);
      if (list) list.push(node.id);
      else children.set(from, [node.id]);
    }
  }

  // Приоритет готового узла: рассказ → основная линия → порядок массива.
  // Детерминизм важен не «для красоты»: от него зависят снапшоты и тесты.
  const priority = (node: NarrativeNode): [number, number, number] => [
    storyRank.get(node.chapter.storyId ?? '') ?? 0,
    node.branchId ? 1 + (branchRank.get(node.branchId) ?? 999) : 0,
    node.index,
  ];
  const byPriority = (a: NarrativeNode, b: NarrativeNode): number => {
    const left = priority(a);
    const right = priority(b);
    return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
  };

  const ready = nodes.filter(node => (indegree.get(node.id) ?? 0) === 0).sort(byPriority);
  const order: NarrativeNode[] = [];
  while (ready.length > 0) {
    const node = ready.shift()!;
    order.push(node);
    for (const childId of children.get(node.id) ?? []) {
      const left = (indegree.get(childId) ?? 0) - 1;
      indegree.set(childId, left);
      if (left === 0) {
        const child = byId.get(childId);
        if (child) {
          ready.push(child);
          ready.sort(byPriority);
        }
      }
    }
  }

  if (order.length < nodes.length) {
    // Цикл: не падаем и не теряем главы — досортировываем по массиву.
    const placed = new Set(order.map(node => node.id));
    const rest = nodes.filter(node => !placed.has(node.id)).sort((a, b) => a.index - b.index);
    issues.push({
      code: 'cycle',
      chapterIds: rest.map(node => node.id),
      message: 'В графе повествования есть цикл: порядок глав восстановлен по порядку документа',
    });
    order.push(...rest);
  }

  const merges = nodes.filter(node => node.predecessors.length > 1).map(node => node.id);

  for (const branch of branches) {
    if (!ids.has(branch.forkChapterId)) {
      issues.push({
        code: 'branch-without-fork',
        chapterIds: [],
        message: `Ветка «${branch.title}» не имеет главы-развилки`,
      });
    }
  }

  return { nodes, byId, edges, branches, order, merges, issues };
}

/** Граф книги: тонкая обёртка над `buildGraphFor` (один источник порядка). */
export function buildNarrativeGraph(book: Book): NarrativeGraph {
  return buildGraphFor(book.chapters, book.branches ?? []);
}

/** Только основная линия: финал, объём и экспорт по умолчанию. */
export function mainlineChapters(book: Book): Chapter[] {
  return buildNarrativeGraph(book)
    .order.filter(node => !node.branchId)
    .map(node => node.chapter);
}

/**
 * Глава основной линии. Свойство самой главы, а не графа: «вариант» — это
 * `branchId`, поэтому счётчики («написано глав», объём основной линии) не
 * обязаны строить граф, чтобы задать вопрос.
 */
export function isMainlineChapter(chapter: Chapter): boolean {
  return !chapter.branchId;
}

/** Пересчёт номеров по графу: номер = позиция в порядке чтения. */
export function projectNumbersFor(
  chapters: Chapter[],
  branches: NarrativeBranch[] = []
): Chapter[] {
  const graph = buildGraphFor(chapters, branches);
  let changed = false;
  const projected = graph.order.map((node, index) => {
    if (node.chapter.number === index + 1) return node.chapter;
    changed = true;
    return { ...node.chapter, number: index + 1 };
  });
  // Идентичность массива сохраняем: вызывающий код (стор, memo) сравнивает её
  // и не должен видеть «правку», которой не было.
  return changed ? projected : chapters;
}

/** Пересчёт номеров по графу: номер = позиция в порядке чтения. */
function projectChapterNumbers(book: Book): Chapter[] {
  return projectNumbersFor(book.chapters, book.branches ?? []);
}

/** Книга с номерами, пересчитанными по графу. */
function projectBookNumbers(book: Book): Book {
  const chapters = projectChapterNumbers(book);
  return chapters === book.chapters ? book : { ...book, chapters };
}

/**
 * Нарушения структуры книги: цикл, висячая ссылка, ветка без развилки.
 *
 * Публичный вход для тех, кому нужны **только** проблемы (диагностика книги):
 * граф строить им не нужно, а второй список проверок завёл бы вторую правду о
 * том, что считается поломкой.
 */
export function validateGraph(book: Book): NarrativeIssue[] {
  return buildNarrativeGraph(book).issues;
}

/** Все предки главы в порядке чтения (для хроники контекста). */
export function ancestorsOf(graph: NarrativeGraph, chapterId: string): NarrativeNode[] {
  const found = new Set<string>();
  const stack = [...(graph.byId.get(chapterId)?.predecessors ?? [])];
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (found.has(id)) continue;
    found.add(id);
    const node = graph.byId.get(id);
    if (node) stack.push(...node.predecessors);
  }
  return graph.order.filter(node => found.has(node.id));
}

/** Ветка главы или `null` для основной линии. */
export function branchOf(book: Book, branchId: string | undefined): NarrativeBranch | null {
  if (!branchId) return null;
  return (book.branches ?? []).find(branch => branch.id === branchId) ?? null;
}

/**
 * Вариант от главы-источника: тот же набор предков, новая ветка.
 *
 * «Вариант» — это альтернативное продолжение, а не копия сцены: глава получает
 * предков источника, поэтому в чтении она стоит там же, где её развилка, но
 * относится к своей ветке. `storyId` наследуется — смежность рассказов не
 * ломается (`repairStoryStructure` остаётся стражем).
 */
export function addVariantToBook(book: Book, sourceChapterId: string, title?: string): Book | null {
  const source = book.chapters.find(chapter => chapter.id === sourceChapterId);
  if (!source) return null;

  const graph = buildNarrativeGraph(book);
  const predecessors = [...(graph.byId.get(sourceChapterId)?.predecessors ?? [])];
  const branchId = generateId();
  const variantTitle = title?.trim() || `Вариант: ${source.title}`;
  const variant: Chapter = {
    id: generateId(),
    number: book.chapters.length + 1,
    title: normalizeChapterTitle(variantTitle, variantTitle),
    plan: '',
    content: '',
    ...(source.storyId ? { storyId: source.storyId } : {}),
    branchId,
    predecessorIds: predecessors,
    entitiesChanged: [],
    contentHistory: [],
    wordCount: 0,
  };
  const branch: NarrativeBranch = {
    id: branchId,
    title: variantTitle,
    forkChapterId: sourceChapterId,
  };

  // Вставка — в конец блока своего рассказа: рассказы остаются смежными.
  const chapters = [...book.chapters];
  let insertAt = chapters.length;
  for (let i = chapters.length - 1; i >= 0; i -= 1) {
    if ((chapters[i].storyId ?? '') === (source.storyId ?? '')) {
      insertAt = i + 1;
      break;
    }
  }
  chapters.splice(insertAt, 0, variant);

  return projectBookNumbers({
    ...book,
    branches: [...(book.branches ?? []), branch],
    chapters,
    updatedAt: Date.now(),
  });
}

/** Точка зрения главы. Пустая строка снимает поле (третье лицо). */
export function setChapterPov(book: Book, chapterId: string, pov: string | null): Book {
  const value = (pov ?? '').trim();
  return {
    ...book,
    chapters: book.chapters.map(chapter => {
      if (chapter.id !== chapterId) return chapter;
      const next = { ...chapter };
      if (value) next.pov = value;
      else delete next.pov;
      return next;
    }),
    updatedAt: Date.now(),
  };
}

/** Явные предки главы (слияние веток). Неизвестные id отбрасываются. */
export function setChapterPredecessors(book: Book, chapterId: string, ids: string[]): Book {
  const known = new Set(book.chapters.map(chapter => chapter.id));
  const predecessors = [...new Set(ids)].filter(id => known.has(id) && id !== chapterId);
  const chapters = book.chapters.map(chapter =>
    chapter.id === chapterId ? { ...chapter, predecessorIds: predecessors } : chapter
  );
  return projectBookNumbers({ ...book, chapters, updatedAt: Date.now() });
}

/** Удалить ветку целиком: её главы и запись о ней. */
export function removeBranchFromBook(book: Book, branchId: string): Book | null {
  const chapters = book.chapters.filter(chapter => chapter.branchId !== branchId);
  if (chapters.length === 0) return null;
  const branches = (book.branches ?? []).filter(branch => branch.id !== branchId);
  return projectBookNumbers({
    ...book,
    branches: branches.length > 0 ? branches : undefined,
    chapters,
    updatedAt: Date.now(),
  });
}
