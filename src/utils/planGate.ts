/**
 * План-гейт: проверка плана главы до прозы.
 *
 * Проза-гейт ловит сломанный текст, но поздно: если план вводит учреждение,
 * которого нет в каноне, или повторяет третий одинаковый бит, писатель честно
 * выполнит плохой план. Здесь те же правила проверяются до вызова «Мастера
 * прозы» — по тексту плана и карточке сцены.
 *
 * Уровни: P0 останавливает прогон только на критическом противоречии канона
 * (например, план закрывает линию в главе, назначенной позже планом финала),
 * P1 показывается предупреждением и не мешает писать. Новые сущности в
 * `scenePlan.introduces` допустимы: это художественное введение, а не ошибка.
 */
import type { Book } from '../types/book';
import type { PlotLine } from '../types/entities';
import { isPlotLineClosedStatus } from '../types/entities';
import { deriveMustNotResolve } from './chapterContract';
import {
  normalizeObligations,
  obligationMentioned,
  scenePlanSearchText,
  textMentionsPlotLine,
} from './storyContract';

export type PlanGateCode =
  | 'plan-missing'
  | 'scene-incomplete'
  | 'scene-contract'
  | 'institution-number'
  | 'beat-repeat'
  | 'plotline-premature-resolve'
  | 'plotline-closed'
  | 'plotline-obligation'
  | 'premature-reveal'
  | 'character-state';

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

function normalized(value: string): string {
  return value.trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ');
}

function lineKeyMatches(line: PlotLine, name: string): boolean {
  const target = normalized(name);
  if (!target) return false;
  return [line.name, ...(line.aliases ?? [])].some(form => normalized(form) === target);
}

/** Глава, назначенная линии планом завершения (если план есть). */
function plannedClosureChapter(book: Book, line: PlotLine): number | undefined {
  const plan = book.finaleConfig?.lastPlan;
  if (!plan) return undefined;
  for (const chapter of plan.chapters || []) {
    const number = Number(chapter.number);
    if (!Number.isFinite(number) || number <= 0) continue;
    if ((chapter.closes || []).some(name => lineKeyMatches(line, name))) return number;
  }
  for (const thread of plan.threads || []) {
    if (thread.verdict !== 'to_close') continue;
    const number = Number(thread.resolutionChapter);
    if (!Number.isFinite(number) || number <= 0) continue;
    if (lineKeyMatches(line, thread.name)) return number;
  }
  return undefined;
}

function checkPlotLineContract(
  book: Book,
  chapterNumber: number,
  planText: string,
  sceneText: string,
  issues: PlanGateIssue[]
): void {
  const chapter = book.chapters.find(item => item.number === chapterNumber);
  const scenePlan = chapter?.scenePlan;
  if (!scenePlan) return;
  const lines = book.entities?.plotLines ?? [];
  if (lines.length === 0) return;

  const forbiddenResolve = deriveMustNotResolve(book, chapterNumber);
  const fullText = `${planText}\n${sceneText}`;

  for (const line of lines) {
    if (!textMentionsPlotLine(scenePlan.resolves || '', line)) continue;

    if (isPlotLineClosedStatus(line.status)) {
      issues.push({
        code: 'plotline-closed',
        severity: 'P1',
        message: `Глава ${chapterNumber}: план закрывает уже закрытую линию «${line.name}». Проверьте статус в Библии.`,
      });
      continue;
    }

    const blocked = forbiddenResolve.some(name => lineKeyMatches(line, name));
    if (blocked) {
      const planned = plannedClosureChapter(book, line);
      // Явное назначение закрытия в плане финала на другую главу — критическое
      // противоречие канона: P0 останавливает прозу. Эвристика «основная линия
      // не закрывается в первой половине» мягче — только P1.
      const critical = planned !== undefined && planned > chapterNumber;
      issues.push({
        code: 'plotline-premature-resolve',
        severity: critical ? 'P0' : 'P1',
        message: critical
          ? `Глава ${chapterNumber}: линия «${line.name}» по плану завершения закрывается в главе ${planned}, а план закрывает её раньше.`
          : `Глава ${chapterNumber}: план закрывает линию «${line.name}» раньше назначенного момента — развитие разрешено, окончательная развязка нет.`,
      });
    }

    const obligations = [
      ...normalizeObligations(line.mustAdvance).map(text => ({ kind: 'продвинуть' as const, text })),
      ...normalizeObligations(line.mustReveal).map(text => ({ kind: 'раскрыть' as const, text })),
    ];
    for (const obligation of obligations) {
      if (obligationMentioned(obligation.text, fullText)) continue;
      issues.push({
        code: 'plotline-obligation',
        severity: 'P1',
        message: `Глава ${chapterNumber}: линия «${line.name}» закрывается, но обязательство «${obligation.kind}: ${obligation.text}» в плане не отражено.`,
      });
    }
  }
}

/** Проверка преждевременного раскрытия по канону (`BookCanon.reveals`). */
function checkPrematureReveals(
  book: Book,
  chapterNumber: number,
  planText: string,
  sceneText: string,
  issues: PlanGateIssue[]
): void {
  const rules = book.canon?.reveals ?? [];
  if (rules.length === 0) return;
  const fullText = `${planText}\n${sceneText}`;
  for (const rule of rules) {
    const fact = (rule.fact || '').trim();
    const notBefore = Number(rule.notBeforeChapter);
    if (!fact || !Number.isFinite(notBefore) || notBefore <= chapterNumber) continue;
    if (!obligationMentioned(fact, fullText)) continue;
    issues.push({
      code: 'premature-reveal',
      severity: 'P1',
      message: `Глава ${chapterNumber}: план раскрывает «${fact}» раньше главы ${notBefore}. Перенесите раскрытие или поправьте канон.`,
    });
  }
}

export function evaluatePlanGate(book: Book, chapterNumber: number): PlanGateIssue[] {
  const chapter = book.chapters.find(item => item.number === chapterNumber);
  if (!chapter) return [];

  const issues: PlanGateIssue[] = [];
  const planText = (chapter.plan || '').trim();
  const scene = chapter.scenePlan;
  const sceneText = scenePlanSearchText(scene);
  if (!planText && !scene) {
    issues.push({
      code: 'plan-missing',
      severity: 'P1',
      message: `Глава ${chapterNumber}: плана нет — проза пойдёт от общей идеи и повторит прошлую главу.`,
    });
  }

  // Карточка планировщика — тип сцены, уникальное действие и сдвиг. Пять полей
  // «цель/препятствие/поворот/решение/цена» живут в тексте плана, и требовать их
  // в карточке значило бы предупреждать каждую главу без причины.
  if (planText && (!scene?.beat || !scene?.uniqueAction?.trim())) {
    issues.push({
      code: 'scene-incomplete',
      severity: 'P1',
      message: `Глава ${chapterNumber}: в плане нет типа сцены или уникального действия — проверка разнообразия не сработает.`,
    });
  }

  // Усиленный контракт сцены: если тип и действие уже есть, но не сказано, что
  // изменилось и когда происходит сцена, предупреждаем отдельным кодом (старые
  // планы остаются валидными — это P1, не блок).
  if (scene?.beat && scene?.uniqueAction?.trim()) {
    const gaps: string[] = [];
    if (!scene.powerShift) gaps.push('что меняется (powerShift)');
    if (!scene.time?.trim() && !scene.place?.trim()) gaps.push('время/место');
    if (gaps.length > 0) {
      issues.push({
        code: 'scene-contract',
        severity: 'P1',
        message: `Глава ${chapterNumber}: карточка сцены не называет ${gaps.join(' и ')} — контракт сцены неполон.`,
      });
    }
  }

  // Блокировать прогон каждой выдуманной «школой № 114» — значит останавливать
  // работу на пустом месте: писатель получает канон-блок и не должен её
  // использовать, а фактическое нарушение в тексте ловит проза-гейт. Новые
  // сущности в `introduces` допустимы и не считаются ошибкой.
  for (const token of unknownInstitutions(planText, book)) {
    issues.push({
      code: 'institution-number',
      severity: 'P1',
      message: `Глава ${chapterNumber}: «${token}» нет в Библии. Внесите сущность в канон или не используйте её в тексте.`,
    });
  }

  checkPlotLineContract(book, chapterNumber, planText, sceneText, issues);
  checkPrematureReveals(book, chapterNumber, planText, sceneText, issues);

  const beat = scene?.beat;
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
