/**
 * Правило записи текста главы — чистая функция, без стора.
 *
 * Здесь живёт всё, что отличает правку прозы от правки разметки: версия текста
 * (`contentUpdatedAt`), промоушен провенанса прогона, срез журнала версий и
 * автоназвание незапланированной главы. Стор (`useBookStore`) только читает
 * книгу, нормализует саммари и идеи и сохраняет результат — поэтому правило
 * можно проверить юнит-тестом без Zustand.
 *
 * Разметка ≠ правка текста: если чистый текст не изменился, версия стоит на
 * месте. Следствие осознанное — «Мир» по такой правке не спросят, спрашивать
 * не о чем.
 */
import type { Chapter, VersionSnapshot } from '../types/book';
import { pushSnapshot } from '../utils/chapterHistory';
import { isDefaultChapterTitle, pickChapterTitle } from '../utils/chapterAutoTitle';
import { normalizeChapterTitle } from '../utils/chapterTitle';
import { stripEditorMarkup } from '../utils/editorMarkup';
import { isMarkupOnlyChange } from '../utils/textVersion';
import { countWords } from '../utils/words';
import { generateId } from '../utils/ids';
import { reconcileStyleFeedback, type StyleFeedbackOutcome } from './chapterStyleFeedback';

/**
 * Кто заменил текст — от этого зависит судьба замечаний автора. Ревизия и
 * редактура правят по замечаниям, значит исчезнувшая цитата — «применено».
 * Писатель пишет главу заново, ручная правка идёт мимо замечаний — «устарело».
 */
const APPLYING_AGENTS = new Set(['reviser', 'editor']);

function feedbackOutcome(promoted: Chapter['pendingRun']): StyleFeedbackOutcome {
  const applied = (promoted?.stages || []).some(stage => APPLYING_AGENTS.has(stage.agentId));
  return applied ? 'applied' : 'orphaned';
}

interface ContentUpdateInput {
  content: string;
  /** Один timestamp на всю запись: по нему же сверяется провенанс прогона. */
  stamp: number;
  saveSnapshot?: boolean;
  snapshotDesc?: string;
  /** `undefined` — саммари не меняется (очистка — пустая строка). */
  summary?: string;
  /** `undefined` — идеи продолжения не меняются. */
  continuationSuggestions?: string[];
  suggestedTitle?: string;
  snapshotSource?: VersionSnapshot['source'];
}

/** Новая версия главы после записи текста. */
export function applyContentUpdate(chapter: Chapter, update: ContentUpdateInput): Chapter {
  // Объём — по тексту без маркеров: `**слово**` и `> цитата` не добавляют слов,
  // иначе счётчик главы в индексе книг расходился бы со счётчиками в редакторе.
  const wordCount = countWords(stripEditorMarkup(update.content));

  // Название незапланированной главы: если текущее — заглушка («Глава 4»),
  // берём осмысленное из мета-блока модели, плана или первой фразы. Живое
  // авторское название не перезаписывается никогда.
  const autoTitle = update.suggestedTitle
    ? pickChapterTitle({
        suggested: update.suggestedTitle,
        plan: chapter.plan,
        prose: update.content,
        number: chapter.number,
      })
    : '';
  const title =
    autoTitle && !chapter.titleLocked && isDefaultChapterTitle(chapter.title, chapter.number)
      ? autoTitle
      : normalizeChapterTitle(chapter.title, chapter.title);

  const meta: Partial<Chapter> = {
    ...(update.summary !== undefined
      ? { summary: update.summary, summaryStale: undefined }
      : {}),
    ...(update.continuationSuggestions !== undefined
      ? { continuationSuggestions: update.continuationSuggestions }
      : {}),
  };

  // Идентичная запись — не правка текста: версия, провенанс прогона и журнал
  // остаются на месте. Иначе повторное сохранение того же текста сбрасывало бы
  // `pendingRun` и «Мир» спрашивал бы заново о том же.
  if (chapter.content === update.content) {
    return { ...chapter, title, wordCount, ...meta };
  }

  if (isMarkupOnlyChange(chapter.content, update.content)) {
    return {
      ...chapter,
      title,
      content: update.content,
      wordCount,
      ...meta,
    };
  }

  // Промоушен провенанса: текст порождён прогоном только если прогон стартовал
  // из той версии текста, которую сейчас заменяем. Иначе это ручная правка —
  // `run` не трогаем, `pendingRun` сбрасываем.
  const promoted =
    chapter.pendingRun && chapter.pendingRun.textUpdatedAt === chapter.contentUpdatedAt
      ? chapter.pendingRun
      : undefined;

  // Журнал версий: патчи и обрезку ведёт `utils/chapterHistory.ts`, здесь только
  // решение, надо ли снимать срез. По умолчанию источник — агент: ручную сессию
  // редактор помечает явно (`manual`), откат — `revert`.
  let history = chapter.contentHistory || [];
  if (update.saveSnapshot && chapter.content.trim().length > 0 && chapter.content !== update.content) {
    history = pushSnapshot({
      history,
      content: chapter.content,
      wordCount: chapter.wordCount,
      description:
        update.snapshotDesc || `Срез перед изменением (${countWords(chapter.content)} слов)`,
      source: update.snapshotSource ?? 'ai',
      id: generateId(),
      // В памяти может быть только «хвост» журнала: по счётчику `pushSnapshot`
      // поймёт, что патч считать не от чего, и сохранит полный срез.
      historyCount: chapter.historyCount,
    });
  }

  // Согласование замечаний автора с новым текстом: замечание, чья цитата ушла,
  // меняет группу («применено» / «устарело»), но не исчезает — провенанс и
  // бэкап остаются полными. Разметка сюда не доходит: ветка выше вернулась.
  const styleFeedback = chapter.styleFeedback
    ? reconcileStyleFeedback(
        chapter.styleFeedback,
        update.content,
        feedbackOutcome(promoted),
        update.stamp
      )
    : undefined;

  return {
    ...chapter,
    // Старое длинное название подрезается при любом сохранении текста —
    // пачкой существующие книги не переписываем.
    title,
    content: update.content,
    wordCount,
    contentHistory: history,
    // Счётчик срезов только растёт: в книге может лежать лишь «хвост» цепочки, и
    // уменьшать полное число из памяти нельзя — журнал «потерял» бы старые версии.
    historyCount: Math.max(chapter.historyCount ?? 0, history.length),
    contentUpdatedAt: update.stamp,
    pendingRun: undefined,
    // Текст стал текстом прогона: связываем его с новой версией.
    ...(promoted ? { run: { ...promoted, textUpdatedAt: update.stamp } } : {}),
    ...(styleFeedback ? { styleFeedback } : {}),
    ...meta,
  };
}
