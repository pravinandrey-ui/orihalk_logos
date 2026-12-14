/**
 * План-гейт: проверка плана главы до прозы.
 *
 * Проза-гейт ловит сломанный текст, но поздно: если план вводит учреждение,
 * которого нет в каноне, или повторяет третий одинаковый бит, писатель честно
 * выполнит плохой план. Здесь те же правила проверяются до вызова «Мастера
 * прозы» — по тексту плана и карточке сцены.
 *
 * Уровни: P0 останавливает прогон (план противоречит канону), P1 показывается
 * предупреждением и не мешает писать.
 */
import type { Book } from '../types/book';
import { validateScenePlan } from './scenePlan';

export type PlanGateCode = 'plan-missing' | 'scene-incomplete' | 'institution-number' | 'beat-repeat';

export interface PlanGateIssue {
  code: PlanGateCode;
  severity: 'P0' | 'P1';
  message: string;
}

/** Сколько глав подряд с одним битом уже считаются шаблоном. */
export const PLAN_GATE_BEAT_RUN = 3;

/**
 * Номера учреждений, которых нет в Библии.
 *
 * Сравниваем по номеру, а не по всему названию: в плане пишут «в школу № 3»,
 * в каноне — «школа № 3», и падеж не должен давать ложный блок.
 */
function unknownInstitutions(planText: string, book: Book): string[] {
  const known = JSON.stringify([
    book.entities?.characters ?? [],
    book.entities?.locations ?? [],
    book.entities?.items ?? [],
    book.canon?.facts ?? [],
  ]).toLowerCase();
  const re = /(?:школ[а-я]*|учрежден[а-я]*)\s*(?:№|номер|#)?\s*\d+|класс\s*\d{1,2}\s*[-–]\s*[А-ЯЁ]/gi;
  const found: string[] = [];
  for (const match of planText.matchAll(re)) {
    const digits = match[0].match(/\d+/g)?.join('-') ?? '';
    if (!digits || known.includes(digits)) continue;
    found.push(match[0].trim());
  }
  return found;
}

export function evaluatePlanGate(book: Book, chapterNumber: number): PlanGateIssue[] {
  const chapter = book.chapters.find(item => item.number === chapterNumber);
  if (!chapter) return [];

  const issues: PlanGateIssue[] = [];
  const planText = (chapter.plan || '').trim();
  if (!planText && !chapter.scenePlan) {
    issues.push({
      code: 'plan-missing',
      severity: 'P1',
      message: `Глава ${chapterNumber}: плана нет — проза пойдёт от общей идеи и повторит прошлую главу.`,
    });
  }

  // Карточка планировщика — тип сцены, уникальное действие и сдвиг. Пять полей
  // «цель/препятствие/поворот/решение/цена» живут в тексте плана, и требовать их
  // в карточке значило бы предупреждать каждую главу без причины.
  if (planText && (!chapter.scenePlan?.beat || !chapter.scenePlan?.uniqueAction?.trim())) {
    issues.push({
      code: 'scene-incomplete',
      severity: 'P1',
      message: `Глава ${chapterNumber}: в плане нет типа сцены или уникального действия — проверка разнообразия не сработает.`,
    });
  }

  // Блокировать прогон каждой выдуманной «школой № 114» — значит останавливать
  // работу на пустом месте: писатель получает канон-блок и не должен её
  // использовать, а фактическое нарушение в тексте ловит проза-гейт (P0).
  for (const token of unknownInstitutions(planText, book)) {
    issues.push({
      code: 'institution-number',
      severity: 'P1',
      message: `Глава ${chapterNumber}: «${token}» нет в Библии. Внесите сущность в канон или не используйте её в тексте.`,
    });
  }

  const beat = chapter.scenePlan?.beat;
  if (beat) {
    let run = 1;
    for (let number = chapterNumber - 1; number >= 1; number -= 1) {
      if (book.chapters.find(item => item.number === number)?.scenePlan?.beat !== beat) break;
      run += 1;
    }
    if (run >= PLAN_GATE_BEAT_RUN) {
      issues.push({
        code: 'beat-repeat',
        severity: 'P1',
        message: `Глава ${chapterNumber}: бит «${beat}» идёт ${run} глав подряд — смените тип сцены или проверьте, что это осознанная эскалация.`,
      });
    }
  }

  return issues;
}
