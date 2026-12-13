/**
 * Дрейф «план завершения ↔ факт главы».
 *
 * Финализатор назначает, какая глава какую линию закрывает. Хранитель мира
 * записывает закрытие по тексту. Между этими двумя фактами раньше не было
 * **ничего**: план говорил «глава 12 закрывает линию X», глава 12 выходила без
 * развязки, а прогон шёл дальше — и следующая глава закрывала линию «задним
 * числом», ломая ритм финала.
 *
 * Хранилища не появляется: дрейф считается **на чтении** из
 * `finaleConfig.lastPlan` (план) и Библии (факт). Поэтому нет ни второго пути
 * записи, ни решения «бэкапить ли это», ни расхождения между копиями.
 *
 * Потребителей ровно два: причина `finale-plan-drift` в `bookDiagnostics` и
 * строка в мониторе прогона. Событий в местах применения диффа не пишем: там их
 * пришлось бы добавлять четыре раза (API-прогон, внешний чат, непрерывная
 * генерация и актуализация Библии), и четыре копии одного текста разъехались бы.
 */

import type { Book } from '../types/book';
import { hasBookFinale } from '../data/workTypes';
import { isPlotLineClosedStatus, type PlotLine } from '../types/entities';
import { collapseWhitespace, normalizeKey } from './strings';
import { plannedClosuresForChapter } from './finalePromptBlocks';

/** Одна незакрытая линия, закрытие которой было назначено написанной главе. */
export interface FinaleDrift {
  /** Глава, которой план назначал закрытие, — и с текстом которой он разошёлся. */
  chapterNumber: number;
  chapterId: string;
  lineName: string;
  /** Статус линии на сейчас: видно, «забыли закрыть» или «отложили». */
  status: PlotLine['status'];
}

/**
 * Где план завершения разошёлся с фактом.
 *
 * Считаем только по главам **с текстом**: неписаная глава ещё ничего не
 * провалила — назначение в будущем это план, а не долг. Линия, которой нет в
 * Библии, тоже не дрейф: её не с чем сверять (это уже дело валидации плана).
 */
export function finalePlanDrift(book: Book | null | undefined): FinaleDrift[] {
  if (!book) return [];
  // У сборника движка финала нет: закрытость рассказа обеспечивают промпты
  // набора, а не план завершения книги.
  if (!hasBookFinale(book)) return [];
  const plan = book.finaleConfig?.lastPlan;
  if (!plan || plan.chapters.length === 0) return [];

  // Ключ имени — регистр и лишние пробелы не в счёт: план писал человек, имя
  // линии могло приехать из двух мест.
  const lineKey = (name: string) => normalizeKey(collapseWhitespace(name));
  const lines = new Map<string, PlotLine>();
  for (const line of book.entities?.plotLines || []) {
    const key = lineKey(line.name);
    if (key) lines.set(key, line);
  }

  const drift: FinaleDrift[] = [];
  for (const proposal of plan.chapters) {
    const chapterNumber = proposal.number;
    if (!chapterNumber || chapterNumber <= 0) continue;
    const chapter = book.chapters.find(entry => entry.number === chapterNumber);
    if (!chapter || !(chapter.content || '').trim()) continue;

    for (const name of plannedClosuresForChapter(book, chapterNumber)) {
      const line = lines.get(lineKey(name));
      if (!line) continue;
      if (isPlotLineClosedStatus(line.status)) continue;
      drift.push({
        chapterNumber,
        chapterId: chapter.id,
        lineName: line.name,
        status: line.status,
      });
    }
  }

  return drift.sort((a, b) => a.chapterNumber - b.chapterNumber);
}

/**
 * Одна строка для монитора прогона и причины книги. Пустой список — пустая
 * строка (потребитель не рисует пустой блок).
 */
export function describeFinaleDrift(drift: FinaleDrift[]): string {
  if (drift.length === 0) return '';
  const [first, ...rest] = drift;
  const head = `Глава ${first.chapterNumber} не закрыла линию «${first.lineName}», хотя план завершения назначал закрытие ей`;
  if (rest.length === 0) return `${head}.`;
  return `${head}. Ещё линий с тем же расхождением: ${rest.length}.`;
}
