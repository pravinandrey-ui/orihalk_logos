/**
 * Правило записи меток стиля главы — чистая функция, без стора.
 *
 * Стор (`useBookStore.updateChapterStyleFeedback`) только читает книгу и
 * сохраняет результат, поэтому нормализацию, лимиты, дедуп, снятие отметки
 * «в стиле книги» и согласование с новым текстом можно проверить юнит-тестом без
 * Zustand.
 *
 * Два провенанса, две разные вещи:
 *  - `promotedAt` — «пункт подтверждённо перенесён в стиль книги»; относится к
 *    формулировке, поэтому правка текста (метки, заметки) её снимает;
 *  - `appliedAt` / `orphanedAt` — «что стало с замечанием после правки главы»:
 *    цитата ушла вместе с ревизией (`appliedAt`) или текст изменили сами
 *    (`orphanedAt`). Относится к **якорю** — цитате, — поэтому снимается только
 *    сменой цитаты (`reconcileStyleFeedback`).
 *
 * Замечание **без цитаты** автоматически не закрывается: у него нет якоря, по
 * которому можно проверить, выполнено ли оно, поэтому оно остаётся актуальным,
 * пока автор сам не удалит или не перенесёт его. Иначе ревизия «применяла» бы
 * замечание, которого модель могла не увидеть или не выполнить.
 *
 * Замечания никогда не исчезают молча: они меняют группу в секции «Замечания и
 * правки», а в промпт уходят только актуальные (`utils/styleFeedback`).
 */
import type { Chapter } from '../types/book';
import {
  STYLE_NOTE_MAX,
  type ChapterStyleFeedback,
  type StyleMark,
  type StyleNote,
  type StyleVerdict,
} from '../types/styleFeedback';
import { clampNote, clampQuote, normalizeFeedback } from '../utils/styleFeedback';
import { stripEditorMarkup } from '../utils/editorMarkup';
import { generateId } from '../utils/ids';

export type StyleFeedbackUpdater = (feedback: ChapterStyleFeedback) => ChapterStyleFeedback;

/** Чем закончилась правка текста для замечаний, чья цитата исчезла. */
export type StyleFeedbackOutcome = 'applied' | 'orphaned';

/** Новая метка «Хорошо/Плохо» с обрезанной цитатой. */
export function newStyleMark(verdict: StyleVerdict, quote: string, note?: string): StyleMark {
  return {
    id: generateId(),
    verdict,
    quote: clampQuote(quote),
    note: clampNote(note),
    createdAt: Date.now(),
  };
}

/**
 * Новая заметка к стилю главы. Цитата — необязательный якорь: заметка с
 * выделения знает, о каком фрагменте она, и по этой же цитате находит себя в
 * новом тексте.
 */
export function newStyleNote(text: string, quote?: string): StyleNote {
  const anchor = clampQuote(quote || '');
  return {
    id: generateId(),
    text: clampNote(text, STYLE_NOTE_MAX) || '',
    createdAt: Date.now(),
    ...(anchor ? { quote: anchor } : {}),
  };
}

/**
 * Отметка «в стиле книги» переживает правку набора, но не правку формулировки:
 * перенесённой была прежняя, новая — ещё нет. Провенанс относительно текста
 * (`appliedAt`/`orphanedAt`) держится за цитату и снимается только её сменой.
 */
function keepMarkProvenance(previous: StyleMark | undefined, next: StyleMark): StyleMark {
  if (!previous) return next;
  const sameAnchor = previous.quote === next.quote;
  const sameBody =
    sameAnchor && previous.verdict === next.verdict && (previous.note || '') === (next.note || '');
  if (sameBody) return next;

  const { promotedAt: _stalePromotion, ...rest } = next;
  if (sameAnchor) return rest;
  const { appliedAt: _staleApplied, orphanedAt: _staleOrphan, ...anchored } = rest;
  return anchored;
}

function keepNoteProvenance(previous: StyleNote | undefined, next: StyleNote): StyleNote {
  if (!previous) return next;
  const sameAnchor = (previous.quote || '') === (next.quote || '');
  if (sameAnchor && previous.text === next.text) return next;

  const { promotedAt: _stalePromotion, ...rest } = next;
  if (sameAnchor) return rest;
  const { appliedAt: _staleApplied, orphanedAt: _staleOrphan, ...anchored } = rest;
  return anchored;
}

/**
 * Новая версия главы после правки меток. Пустой набор снимает поле целиком —
 * в документе не остаётся пустого массива.
 */
export function applyStyleFeedbackUpdate(chapter: Chapter, updater: StyleFeedbackUpdater): Chapter {
  const previous = normalizeFeedback(chapter.styleFeedback);
  const next = normalizeFeedback(updater(previous));

  const prevMarks = new Map(previous.marks.map(mark => [mark.id, mark]));
  const prevNotes = new Map(previous.notes.map(note => [note.id, note]));

  const feedback: ChapterStyleFeedback = {
    marks: next.marks.map(mark => keepMarkProvenance(prevMarks.get(mark.id), mark)),
    notes: next.notes.map(note => keepNoteProvenance(prevNotes.get(note.id), note)),
  };

  if (feedback.marks.length === 0 && feedback.notes.length === 0) {
    const { styleFeedback: _cleared, ...rest } = chapter;
    return rest as Chapter;
  }
  return { ...chapter, styleFeedback: feedback };
}

/** Пометить пункты перенесёнными в стиль книги (после подтверждения правил). */
export function markFeedbackPromoted(
  feedback: ChapterStyleFeedback,
  ids: string[],
  stamp = Date.now()
): ChapterStyleFeedback {
  if (ids.length === 0) return feedback;
  const promoted = new Set(ids);
  return {
    marks: feedback.marks.map(mark =>
      promoted.has(mark.id) ? { ...mark, promotedAt: stamp } : mark
    ),
    notes: feedback.notes.map(note =>
      promoted.has(note.id) ? { ...note, promotedAt: stamp } : note
    ),
  };
}

/** Пункт ещё относится к текущему тексту главы (иначе — применён или устарел). */
export function styleFeedbackIsActual(item: StyleMark | StyleNote): boolean {
  return item.appliedAt === undefined && item.orphanedAt === undefined;
}

interface StyleFeedbackPartition {
  /** К этому тексту: уйдёт в следующий прогон и считается кнопкой «Переписать». */
  actual: ChapterStyleFeedback;
  /** Ушло в ревизию/редактуру, цитаты в тексте больше нет. */
  applied: ChapterStyleFeedback;
  /** Текст изменили мимо ревизии (ручная правка, прогон писателя) — якорь потерян. */
  orphaned: ChapterStyleFeedback;
}

/** Разложить замечания по трём группам секции «Замечания и правки». */
export function partitionFeedback(
  feedback?: ChapterStyleFeedback | null
): StyleFeedbackPartition {
  const normalized = normalizeFeedback(feedback);
  // Различитель — вердикт, а не наличие цитаты: заметка тоже бывает с цитатой
  // (якорь), и по `quote` она попадала бы в метки — без `verdict`, то есть в
  // карточку с несуществующим тоном.
  const pick = (items: Array<StyleMark | StyleNote>) => ({
    marks: items.filter((item): item is StyleMark => 'verdict' in item),
    notes: items.filter((item): item is StyleNote => 'text' in item),
  });

  return {
    actual: pick(
      [...normalized.marks, ...normalized.notes].filter(item => styleFeedbackIsActual(item))
    ),
    applied: pick(
      [...normalized.marks, ...normalized.notes].filter(item => item.appliedAt !== undefined)
    ),
    orphaned: pick(
      [...normalized.marks, ...normalized.notes].filter(item => item.orphanedAt !== undefined)
    ),
  };
}

/**
 * Замечания, из которых собираются правила стиля: только актуальные.
 * Применённые и устаревшие пункты уже не про этот текст и в кандидаты не
 * попадают — иначе секретарь обобщал бы потерянные цитаты.
 */
export function actualStyleFeedback(
  feedback?: ChapterStyleFeedback | null
): ChapterStyleFeedback {
  return partitionFeedback(feedback).actual;
}

/**
 * Нормализованный текст главы для поиска цитаты: без редакторской разметки
 * (`**жирный**`, `> цитата`), со схлопнутыми пробелами и в нижнем регистре.
 * Цитата и текст проходят через одну функцию — иначе `**Тьма** сгущалась` не
 * нашлась бы в тексте, где автор поставил акцент уже после метки.
 */
function normalizeProseForQuote(content: string): string {
  return stripEditorMarkup(content || '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Цитата ещё есть в тексте. Обрезанная цитата заканчивается многоточием —
 * ищем по префиксу: `clampQuote` режет и по слову, и по границе предложения.
 */
function quoteSurvivesText(quote: string, normalizedText: string): boolean {
  const needle = normalizeProseForQuote(quote).replace(/…$/, '');
  if (!needle) return true;
  return normalizedText.includes(needle);
}

/**
 * Согласование замечаний с текстом после правки главы.
 *
 * `outcome` берётся из провенанса прогона (`applyContentUpdate` уже знает
 * `pendingRun`): текст заменила ревизия или редактура — исчезнувшая цитата
 * «применена»; текст заменил писатель или ручная правка — «устарела».
 *
 * Цитата, сохранившаяся дословно, оставляет замечание актуальным: ревизия его
 * не исправила. Вернувшаяся цитата снимает «устарело» — текст откатили.
 */
export function reconcileStyleFeedback(
  feedback: ChapterStyleFeedback | null | undefined,
  content: string,
  outcome: StyleFeedbackOutcome,
  stamp = Date.now()
): ChapterStyleFeedback {
  const normalized = normalizeFeedback(feedback);
  const text = normalizeProseForQuote(content);

  const resolve = <T extends StyleMark | StyleNote>(item: T): T => {
    const quote = item.quote || '';
    const survived = quote ? quoteSurvivesText(quote, text) : true;

    // Откат текста: цитата вернулась — замечание снова к этому тексту.
    if (item.orphanedAt !== undefined) {
      if (!survived) return item;
      const { orphanedAt: _stale, ...rest } = item;
      return rest as T;
    }
    if (item.appliedAt !== undefined) return item;
    // Заметка без цитаты: искать нечего, и проверить, выполнено ли замечание,
    // нельзя. Ревизия не закрывает его как «применено» — иначе авторское
    // замечание тихо терялось бы, даже если модель его не выполнила. Такой
    // пункт остаётся актуальным, пока автор сам не удалит или не перенесёт его.
    if (!quote) return item;
    if (survived) return item;
    return outcome === 'applied'
      ? ({ ...item, appliedAt: stamp } as T)
      : ({ ...item, orphanedAt: stamp } as T);
  };

  return {
    marks: normalized.marks.map(resolve),
    notes: normalized.notes.map(resolve),
  };
}
