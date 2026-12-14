/**
 * Контракт главы против ранней развязки.
 *
 * Писатель видит финал в контексте и любит «дозакрыть» главный конфликт за
 * несколько глав до конца. Общее правило «не разрешай конфликт» слишком слабое:
 * ему нужен список линий, которые **нельзя** закрывать именно в этой главе.
 *
 * Источники:
 *  - `finaleConfig.lastPlan` — назначенные главы закрытия (факт плана);
 *  - эвристика для основных линий: главный конфликт, арка героя и финальная
 *    линия не закрываются раньше двух последних глав.
 *
 * Контракт не запрещает развитие линии: `in_progress` и `progressNotes`
 * проходят. Запрещены только `resolved` и `abandoned` до назначенной главы.
 */
import type { Book } from '../types/book';
import type { ExtractedEntityDiff } from '../types/agent';
import { isPlotLineClosedStatus } from '../types/entities';

export interface ChapterContract {
  chapterNumber: number;
  /** Линии, которые нельзя закрывать в этой главе. */
  mustNotResolve: string[];
  /** Линии, которые эта глава может/должна закрыть. */
  mayResolve: string[];
  /** Чем закончить главу: локальный выбор/крючок, не глобальная развязка. */
  endsWith: string;
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/ё/g, 'е');
}

function plannedClosures(book: Book): Array<{ name: string; chapter: number }> {
  const plan = book.finaleConfig?.lastPlan;
  if (!plan) return [];
  const closures: Array<{ name: string; chapter: number }> = [];
  for (const chapter of plan.chapters || []) {
    const number = Number(chapter.number);
    if (!Number.isFinite(number) || number <= 0) continue;
    for (const name of chapter.closes || []) {
      if (name.trim()) closures.push({ name: name.trim(), chapter: number });
    }
  }
  for (const thread of plan.threads || []) {
    if (thread.verdict !== 'to_close') continue;
    const number = Number(thread.resolutionChapter);
    if (!Number.isFinite(number) || number <= 0) continue;
    if (thread.name.trim()) closures.push({ name: thread.name.trim(), chapter: number });
  }
  return closures;
}

/** Основные линии, которые по умолчанию не закрываются в первой половине книги. */
function isCoreLine(name: string): boolean {
  const normalized = normalizeName(name);
  return /главн|конфликт|арк[аи]|финал|развязк|герой/.test(normalized);
}

/**
 * Линии, которые нельзя закрывать в главе `chapterNumber`.
 *
 * Плановые закрытия важнее эвристики: если финализатор назначил линию на главу
 * 15, то в главе 14 она попадает в `mustNotResolve`. Если плана нет, основные
 * линии защищены до двух последних глав.
 */
export function deriveMustNotResolve(book: Book, chapterNumber: number, nonFinalVolume = false): string[] {
  const names = new Set<string>();
  if (nonFinalVolume) {
    for (const line of book.entities?.plotLines ?? []) {
      if (line.scope === 'series' && !isPlotLineClosedStatus(line.status)) names.add(line.name);
    }
  }
  const planned = plannedClosures(book);
  for (const closure of planned) {
    if (closure.chapter > chapterNumber) names.add(closure.name);
  }

  const total = Math.max(
    1,
    Number(book.generationConfig?.targetChapterCount) || book.chapters.length || 1
  );
  const protectedThrough = Math.max(1, total - 1);
  if (chapterNumber < protectedThrough) {
    for (const line of book.entities?.plotLines || []) {
      if (isPlotLineClosedStatus(line.status)) continue;
      if (line.importance === 'main' || isCoreLine(line.name)) names.add(line.name);
    }
  }

  return [...names];
}

/** Линии, которые эта глава может закрыть: назначенные на неё или последняя глава. */
export function deriveMayResolve(book: Book, chapterNumber: number): string[] {
  const total = Math.max(
    1,
    Number(book.generationConfig?.targetChapterCount) || book.chapters.length || 1
  );
  const names = new Set<string>();
  for (const closure of plannedClosures(book)) {
    if (closure.chapter === chapterNumber) names.add(closure.name);
  }
  if (chapterNumber >= total) {
    for (const line of book.entities?.plotLines || []) {
      if (!isPlotLineClosedStatus(line.status)) names.add(line.name);
    }
  }
  return [...names];
}

export function buildChapterContract(book: Book, chapterNumber: number, nonFinalVolume = false): ChapterContract {
  const mustNotResolve = deriveMustNotResolve(book, chapterNumber, nonFinalVolume);
  const mayResolve = deriveMayResolve(book, chapterNumber).filter(
    name => !mustNotResolve.some(blocked => normalizeName(blocked) === normalizeName(name))
  );
  return {
    chapterNumber,
    mustNotResolve,
    mayResolve,
    endsWith:
      'Локальный итог, выбор или крючок. Не закрывай главный конфликт и не подписывай финальное решение раньше назначенной главы.',
  };
}

/** Блок для планировщика и писателя. */
export function buildChapterContractBlock(book: Book, chapterNumber: number, nonFinalVolume = false): string {
  const contract = buildChapterContract(book, chapterNumber, nonFinalVolume);
  const target = book.generationConfig?.targetChapterCount;
  const finale = target && chapterNumber >= target;
  const lines: string[] = [
    `[КОНТРАКТ ГЛАВЫ ${chapterNumber} — обязательство]`,
    finale
      ? nonFinalVolume
        ? 'Разреши конфликт этого тома. Сквозные линии развивай без окончательной развязки.'
        : 'Заверши главный конфликт произведения и покажи последствия выбора героя.'
      : 'Разрешай только локальную задачу главы. Глобальная развязка — не здесь.',
  ];
  if (contract.mustNotResolve.length > 0) {
    lines.push(
      `НЕ закрывай в этой главе (никаких status=resolved/abandoned и окончательных решений): ${contract.mustNotResolve
        .map(name => `«${name}»`)
        .join(', ')}.`
    );
  }
  if (contract.mayResolve.length > 0) {
    lines.push(
      `Эта глава может закрыть: ${contract.mayResolve.map(name => `«${name}»`).join(', ')}.`
    );
  }
  if (!finale) lines.push(`Закончи главу так: ${contract.endsWith}`);
  return lines.join('\n');
}

export interface PrematureResolutionGuard {
  /** Дифф без преждевременных закрытий. */
  diff: ExtractedEntityDiff;
  /** Имена линий, закрытие которых отложено. */
  blocked: string[];
}

/**
 * Убирает из диффа `plotLinesToUpdate` со статусом resolved/abandoned, если
 * линия ещё не назначена на эту главу. Остальные обновления (in_progress,
 * progressNotes, canonFacts) проходят: линия может развиваться, но не закрываться.
 */
export function filterPrematureResolutions(
  book: Book,
  chapterNumber: number,
  diff: ExtractedEntityDiff,
  nonFinalVolume = false
): PrematureResolutionGuard {
  const blockedNames = new Set(deriveMustNotResolve(book, chapterNumber, nonFinalVolume).map(normalizeName));
  if (blockedNames.size === 0) return { diff, blocked: [] };
  for (const line of book.entities.plotLines) {
    if (!blockedNames.has(normalizeName(line.name))) continue;
    for (const alias of line.aliases ?? []) {
      if (alias.trim()) blockedNames.add(normalizeName(alias));
    }
  }

  const blocked: string[] = [];
  const updates = (diff.plotLinesToUpdate || []).filter(update => {
    if (!isPlotLineClosedStatus(update.status)) return true;
    const key = normalizeName(update.name || '');
    if (!blockedNames.has(key)) return true;
    blocked.push(update.name);
    return false;
  });

  if (blocked.length === 0) return { diff, blocked: [] };
  return { diff: { ...diff, plotLinesToUpdate: updates }, blocked };
}
