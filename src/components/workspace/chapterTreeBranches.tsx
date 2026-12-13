/**
 * Сервис дерева глав: какие главы принадлежат веткам и где начинается группа.
 *
 * Вынесено из `ChapterTreeSidebar`, чтобы дерево не росло до предела бюджета и
 * чтобы группировка была проверяема без React. Правило одно: **пилюля ветки
 * стоит над первой главой ветки**, остальные главы группы идут под ней.
 *
 * Книга без `branches` получает пустую карту — дерево выглядит ровно как раньше.
 */
import type { Chapter, NarrativeBranch } from '../../types/book';

export interface ChapterBranchMark {
  branch: NarrativeBranch;
  /** Первая глава ветки в дереве — над ней рисуется пилюля. */
  isFirst: boolean;
}

export function chapterBranchMarks(
  chapters: Chapter[],
  branches: NarrativeBranch[] | undefined
): Map<string, ChapterBranchMark> {
  const marks = new Map<string, ChapterBranchMark>();
  if (!branches?.length) return marks;

  const byId = new Map(branches.map(branch => [branch.id, branch] as const));
  const seen = new Set<string>();

  for (const chapter of chapters) {
    const branch = chapter.branchId ? byId.get(chapter.branchId) : undefined;
    if (!branch) continue;
    marks.set(chapter.id, { branch, isFirst: !seen.has(branch.id) });
    seen.add(branch.id);
  }

  return marks;
}

/** Сколько глав в ветке: число в пилюле. */
export function countBranchChapters(chapters: Chapter[], branchId: string): number {
  return chapters.filter(chapter => chapter.branchId === branchId).length;
}
