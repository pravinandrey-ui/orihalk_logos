import { Chapter } from '../types/book';
import { FinalePlanResult } from '../types/finale';
import { normalizeChapterTitle } from './chapterTitle';
import { generateId } from './ids';

interface FinaleChapterPlanOptions {
  /** `false` — план только сохраняется, главы книги не трогаем. */
  applyChapters: boolean;
  /** Сократить книгу до этого числа глав (написанные главы не удаляются). */
  targetChapterCount?: number;
}

interface FinaleChapterPlanResult {
  chapters: Chapter[];
  /**
   * План с итоговыми номерами глав: «эта глава закрывает линию X» должно
   * указывать на ту главу, которая действительно существует в книге.
   */
  lastPlan: FinalePlanResult;
}

/**
 * Применить план завершения к главам книги: обновить заголовки/планы пустых
 * глав, добавить недостающие и (по подтверждению) сократить лишние без текста.
 *
 * Библию функция не трогает: план закрытия — не факт, главу закрытия и «как
 * закрыта» фиксирует Хранитель мира по тексту. Чистая функция — тестируется без
 * стора, второй путь записи книги не появляется (стор остаётся единственным
 * писателем).
 */
export function applyFinalePlanToChapters(
  current: Chapter[],
  plan: FinalePlanResult,
  options: FinaleChapterPlanOptions
): FinaleChapterPlanResult {
  let chapters = [...current];

  // «Сократить»: удаляем лишние главы, но никогда — написанные (иначе потеряем текст).
  if (options.applyChapters && typeof options.targetChapterCount === 'number') {
    const target = Math.max(1, Math.floor(options.targetChapterCount));
    if (target < chapters.length) {
      const kept = chapters.slice(0, target);
      const tailWithText = chapters
        .slice(target)
        .filter(ch => (ch.content || '').trim().length > 0);
      chapters = [...kept, ...tailWithText];
    }
  }

  // `planChapterIds` связывает предложение плана с конкретной главой книги:
  // после сортировки и сокращения номера съезжают, и без этой связи блок
  // «[ПЛАН ЗАВЕРШЕНИЯ]» в промптах указывал бы на чужую главу.
  const planChapterIds = new Map<number, string>();
  if (options.applyChapters && plan.chapters.length > 0) {
    plan.chapters.forEach((proposal, idx) => {
      const number = proposal.number && proposal.number > 0 ? Math.floor(proposal.number) : idx + 1;
      const existing = chapters.find(ch => ch.number === number);
      if (existing) {
        planChapterIds.set(idx, existing.id);
        // Написанную главу план не переписывает: текст — сильнее плана.
        if ((existing.content || '').trim().length > 0) return;
        chapters = chapters.map(ch =>
          ch.id === existing.id
            ? {
                ...ch,
                title: normalizeChapterTitle(proposal.title, ch.title),
                plan: proposal.plan?.trim() ? proposal.plan.trim() : ch.plan,
              }
            : ch
        );
        return;
      }
      const created: Chapter = {
        id: generateId(),
        number,
        title: normalizeChapterTitle(proposal.title, `Глава ${number}`),
        plan: proposal.plan?.trim() || '',
        content: '',
        entitiesChanged: [],
        contentHistory: [],
        wordCount: 0,
      };
      chapters.push(created);
      planChapterIds.set(idx, created.id);
    });
  }

  chapters = chapters.sort((a, b) => a.number - b.number).map((ch, index) => ({ ...ch, number: index + 1 }));

  const finalNumberById = new Map(chapters.map(ch => [ch.id, ch.number] as const));
  const lastPlan: FinalePlanResult = {
    ...plan,
    // Предложения, чьи главы не попали в книгу, остаются с исходными номерами:
    // блок плана читает только существующие главы.
    chapters: plan.chapters.map((proposal, idx) => {
      const id = planChapterIds.get(idx);
      const number = id ? finalNumberById.get(id) : undefined;
      return number ? { ...proposal, number } : proposal;
    }),
  };

  return { chapters, lastPlan };
}
